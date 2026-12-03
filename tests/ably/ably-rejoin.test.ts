/**
 * Leave a channel and join the same name again straight away (a page unmount followed by a remount, a "leave room"
 * followed by "join room"). The Ably channel object is shared and may still be detaching when the rejoin attaches it.
 * Live sandbox; a sandbox app per suite, no keys needed.
 */
import { setup, tearDown } from './setup/sandbox';
import Echo from '../../src/echo';
import { MockAuthServer } from './setup/mock-auth-server';

jest.setTimeout(30000);

let channelCounter = 0;
const uniqueChannel = (label: string) => `${label}-${Date.now()}-${++channelCounter}`;

const within = <T>(promise: Promise<T>, what: string, ms = 10000) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what}: not within ${ms} ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitFor = (condition: () => boolean, what: string, ms = 10000) =>
    within(
        new Promise<void>((resolve) => {
            const poll = setInterval(() => {
                if (condition()) {
                    clearInterval(poll);
                    resolve();
                }
            }, 20);
        }),
        what,
        ms
    );

const closeConnection = (echo: Echo) =>
    new Promise<void>((resolve) => {
        const ably = echo.connector.ably;
        if (ably.connection.state === 'closed') {
            resolve();
            return;
        }
        ably.connection.once('closed', () => resolve());
        echo.disconnect();
    });

type Visibility = 'public' | 'private' | 'presence';

/** What a joined channel reported, collected from the moment it is joined. */
const watch = (channel: any) => {
    const seen = { subscribed: 0, errors: [] as unknown[], received: [] as unknown[] };
    channel.subscribed(() => seen.subscribed++).error((e: unknown) => seen.errors.push(e));
    channel.listen('.later', (data: unknown) => seen.received.push(data));
    return seen;
};

const describeError = (e: unknown) => JSON.stringify(e, Object.getOwnPropertyNames(e as object));

describe('leave, then join the same channel again (live)', () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let echo: Echo;

    beforeAll(async () => {
        testApp = await setup();
        mockAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    beforeEach(() => {
        echo = new Echo({
            broadcaster: 'ably',
            useTls: true,
            endpoint: 'nonprod:sandbox',
            requestTokenFn: mockAuthServer.getSignedToken,
        });
    });

    afterEach(() => closeConnection(echo));

    const join = (visibility: Visibility, name: string): any =>
        visibility === 'public' ? echo.channel(name) : visibility === 'private' ? echo.private(name) : echo.join(name);

    const attached = (visibility: Visibility, name: string) =>
        echo.connector.ably.channels.get(`${visibility}:${name}`).state === 'attached';

    /** The rejoin ends attached with one subscribed and no error, and a later broadcast arrives once. */
    const expectHealthyRejoin = async (
        visibility: Visibility,
        name: string,
        seen: ReturnType<typeof watch>,
        message: string
    ) => {
        const what = `${visibility}:${name}`;
        await within(
            new Promise<void>((resolve, reject) => {
                const poll = setInterval(() => {
                    if (seen.subscribed > 0) {
                        clearInterval(poll);
                        resolve();
                    } else if (seen.errors.length > 0) {
                        clearInterval(poll);
                        reject(new Error(`rejoin reported an error: ${describeError(seen.errors[0])}`));
                    }
                }, 20);
            }),
            `${what} rejoin attach`
        );
        await mockAuthServer.broadcast(what, 'later', message);
        await waitFor(() => seen.received.length > 0, `${what} message after the rejoin`);
        await sleep(300); // a duplicate delivery or a late second subscribed would show up here
        expect(seen.subscribed).toBe(1);
        expect(seen.errors).toEqual([]);
        expect(seen.received).toEqual([message]);
        expect(attached(visibility, name)).toBe(true);
    };

    const firstJoin = async (visibility: Visibility, name: string) => {
        const first = join(visibility, name);
        await within(new Promise((resolve) => first.subscribed(resolve)), `${visibility}:${name} first attach`);
        return first;
    };

    test.each(['public', 'private', 'presence'] as const)(
        '%s: the rejoin after an immediate leave fires subscribed once, reports no error and receives a later message once',
        async (visibility) => {
            const name = uniqueChannel(`rejoin-${visibility}`);
            await firstJoin(visibility, name);

            echo.leaveChannel(`${visibility}:${name}`);
            const seen = watch(join(visibility, name)); // no wait: the Ably channel may still be detaching

            await expectHealthyRejoin(visibility, name, seen, 'hello');
        }
    );

    test('leaving every channel of a name with leave() and joining them again at once works', async () => {
        const name = uniqueChannel('rejoin-all');
        const visibilities: Visibility[] = ['public', 'private', 'presence'];
        await Promise.all(visibilities.map((v) => firstJoin(v, name)));

        echo.leave(name);
        const rejoined = visibilities.map((v) => ({ v, seen: watch(join(v, name)) }));

        for (const { v, seen } of rejoined) {
            await expectHealthyRejoin(v, name, seen, `hello ${v}`);
        }
    });

    test('leaveAllChannels() followed at once by joining the same channels works', async () => {
        const name = uniqueChannel('rejoin-leave-all');
        const visibilities: Visibility[] = ['public', 'private', 'presence'];
        await Promise.all(visibilities.map((v) => firstJoin(v, name)));

        echo.leaveAllChannels();
        const rejoined = visibilities.map((v) => ({ v, seen: watch(join(v, name)) }));

        for (const { v, seen } of rejoined) {
            await expectHealthyRejoin(v, name, seen, `hello ${v}`);
        }
    });

    test.each(['public', 'private', 'presence'] as const)(
        '%s: two leave and rejoin cycles in a row work',
        async (visibility) => {
            const name = uniqueChannel(`rejoin-twice-${visibility}`);
            await firstJoin(visibility, name);

            echo.leaveChannel(`${visibility}:${name}`);
            join(visibility, name);
            echo.leaveChannel(`${visibility}:${name}`); // left again while the first detach may still be in flight
            const seen = watch(join(visibility, name));

            await expectHealthyRejoin(visibility, name, seen, 'hello again');
        }
    );

    test.each(['public', 'private', 'presence'] as const)(
        '%s: a leave while the join is still in progress, then a rejoin, works',
        async (visibility) => {
            const name = uniqueChannel(`rejoin-inflight-${visibility}`);
            // the first join is not awaited: public has its attach in flight, private and presence are still in the
            // pre-attach authorize
            join(visibility, name);
            echo.leaveChannel(`${visibility}:${name}`);
            const seen = watch(join(visibility, name));

            await expectHealthyRejoin(visibility, name, seen, 'hello inflight');
        }
    );

    test('presence: an observer sees the member leave and join once each, and both members are listed', async () => {
        const name = uniqueChannel('rejoin-observer');
        const observerAuth = new MockAuthServer(testApp.keys[0].keyStr);
        observerAuth.clientId = 'observer@github.com';
        observerAuth.userInfo = { id: 'observer@github.com', name: 'observer' };
        const observer = new Echo({
            broadcaster: 'ably',
            useTls: true,
            endpoint: 'nonprod:sandbox',
            requestTokenFn: observerAuth.getSignedToken,
        });
        try {
            const watching: any = observer.join(name);
            const joined: any[] = [];
            const left: any[] = [];
            watching.joining((member: any) => joined.push(member)).leaving((member: any) => left.push(member));
            await within(new Promise((resolve) => watching.subscribed(resolve)), 'observer attach');

            await firstJoin('presence', name);
            await waitFor(() => joined.some((m) => m.id === 'sacOO7@github.com'), 'observer sees the first join');
            joined.length = 0;

            echo.leaveChannel(`presence:${name}`);
            const second = join('presence', name);
            const seen = watch(second);
            await within(
                new Promise<void>((resolve) => second.subscribed(() => resolve())),
                'presence rejoin attach'
            );
            await waitFor(() => left.length > 0 && joined.length > 0, 'observer sees the leave and the rejoin');
            await sleep(300);
            expect(left.map((m) => m.id)).toEqual(['sacOO7@github.com']);
            expect(joined.map((m) => m.id)).toEqual(['sacOO7@github.com']);
            expect(seen.errors).toEqual([]);

            // the member list as the observer sees it
            const list = (await observer.connector.ably.channels.get(`presence:${name}`).presence.get()).map(
                (m: any) => m.data.id
            );
            expect(list.sort()).toEqual(['observer@github.com', 'sacOO7@github.com']);
        } finally {
            await closeConnection(observer);
        }
    });
});
