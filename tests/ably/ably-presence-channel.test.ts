import { setup, tearDown } from './setup/sandbox';
import Echo from '../../src/echo';
import { MockAuthServer } from './setup/mock-auth-server';
import { AblyPresenceChannel } from '../../src/channel';
import safeAssert, { closeConnection, presenceMember } from './setup/utils';

jest.setTimeout(20000);

let channelCounter = 0;
// Unique per test and per run: a previous test's connection may still be a member of a shared channel for a moment.
const uniqueChannel = (label: string) => `${label}-${Date.now()}-${++channelCounter}`;

// The second member of the joining/here/leaving tests: another user, in another browser.
const OTHER = { id: 'other@github.com', name: 'other' };

describe('AblyPresenceChannel', () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let otherAuthServer: MockAuthServer;
    let echo: Echo;
    let others: Echo[] = [];

    beforeAll(async () => {
        testApp = await setup();
        const apiKey: string = testApp.keys[0].keyStr;
        mockAuthServer = new MockAuthServer(apiKey);
        otherAuthServer = new MockAuthServer(apiKey);
        otherAuthServer.clientId = OTHER.id;
        otherAuthServer.userInfo = { ...OTHER };
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    beforeEach(() => {
        others = [];
        echo = new Echo({
            broadcaster: 'ably',
            useTls: true,
            endpoint: 'nonprod:sandbox',
            requestTokenFn: mockAuthServer.getSignedToken,
        });
    });

    afterEach(async () => {
        await Promise.all([echo, ...others].map(closeConnection));
    });

    /**
     * joining(), here() and leaving() report other members, as upstream's Pusher connector does for its own joins and
     * leaves too. A client's own enter is not a reliable event here: when it lands during the initial presence sync,
     * Ably folds it into the sync as `present` and joining() never fires (F-530). So these tests wait until this client
     * is attached and its own membership has synced, then join the channel from a second client as another member.
     */
    const joinAsOther = async (channelName: string, presenceChannel: AblyPresenceChannel, subscribed: Promise<unknown>) => {
        await subscribed;
        await presenceMember(presenceChannel.channel, mockAuthServer.userInfo.id);
        const other = new Echo({
            broadcaster: 'ably',
            useTls: true,
            endpoint: 'nonprod:sandbox',
            requestTokenFn: otherAuthServer.getSignedToken,
        });
        others.push(other);
        return other.join(channelName) as AblyPresenceChannel;
    };

    test('channel subscription', (done) => {
        const presenceChannel = echo.join(uniqueChannel('subscription')) as AblyPresenceChannel;
        presenceChannel.subscribed(() => {
            presenceChannel.unregisterSubscribed();
            done();
        });
    });

    test('channel member list change', (done) => {
        const channelName = uniqueChannel('list');
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) => presenceChannel.subscribed(resolve));
        presenceChannel.here((members, err) => {
            // the list once OTHER has joined (here() may also fire for this client's own enter)
            if (!err && !members.some((m) => m.id === OTHER.id)) {
                return;
            }
            const other = members.find((m) => m.id === OTHER.id);
            safeAssert(
                () => {
                    expect(err).toBeFalsy();
                    expect(members).toHaveLength(2);
                    expect(other?.id).toBe('other@github.com');
                    expect(other?.name).toBe('other');
                    expect(other).toStrictEqual({ id: 'other@github.com', name: 'other' });
                    expect(members).toContainEqual({ id: 'sacOO7@github.com', name: 'sacOO7' });
                },
                done,
                true
            );
        });
        joinAsOther(channelName, presenceChannel, subscribed).catch(done);
    });

    test('member joined', (done) => {
        const channelName = uniqueChannel('joined');
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) => presenceChannel.subscribed(resolve));
        presenceChannel.joining((memberData, memberMetaData) => {
            if (memberMetaData.clientId === mockAuthServer.userInfo.id) {
                return; // this client's own enter, if it is reported
            }
            safeAssert(
                () => {
                    expect(memberData).toStrictEqual({ id: 'other@github.com', name: 'other' });
                    expect(memberMetaData.clientId).toBe('other@github.com');
                },
                done,
                true
            );
        });
        joinAsOther(channelName, presenceChannel, subscribed).catch(done);
    });

    test('member left', (done) => {
        const channelName = uniqueChannel('left');
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) => presenceChannel.subscribed(resolve));
        presenceChannel.leaving((memberData, memberMetaData) => {
            if (memberMetaData.clientId === mockAuthServer.userInfo.id) {
                return; // only OTHER leaves in this test
            }
            safeAssert(
                () => {
                    expect(memberData).toStrictEqual({ name: 'other leaving the channel' });
                    expect(memberMetaData.clientId).toBe('other@github.com');
                },
                done,
                true
            );
        });
        const otherChannel = joinAsOther(channelName, presenceChannel, subscribed);
        otherChannel.catch(done);
        // OTHER leaves (once) when this client has seen it join
        let left = false;
        presenceChannel.joining((_memberData, memberMetaData) => {
            if (memberMetaData.clientId === OTHER.id && !left) {
                left = true;
                otherChannel.then((channel) => channel.leave({ name: 'other leaving the channel' })).catch(done);
            }
        });
    });
});
