import { AblyPresenceChannel } from '../../src/channel';
import { beginIdentitySwitch } from '../../src/channel/ably/utils';
import { ECHO_OPTIONS, stubAuth, ablyError, makeFakeAblyClient, settle } from './fake-ably';

const SWITCH = 40102;

describe("several implicit attaches of one presence channel reject with the switch's 40102", () => {
    const setup = () => {
        const client = makeFakeAblyClient('user1');
        const fake = client.channels.get('presence:room');
        const rejectors: Array<(e: unknown) => void> = [];
        fake.attach.mockImplementation(() => new Promise((_, reject) => rejectors.push(reject)));
        const echoChannel = new AblyPresenceChannel(client, 'presence:room', ECHO_OPTIONS, stubAuth);
        const errorListener = jest.fn();
        echoChannel.error(errorListener);
        echoChannel.here(() => undefined);
        beginIdentitySwitch(client);
        return { fake, errorListener, rejectors };
    };

    test('the same error object from the constructor subscribe() and from here() is not reported', async () => {
        const { fake, errorListener, rejectors } = setup();
        expect(rejectors.length).toBeGreaterThanOrEqual(2);
        const err = ablyError('mismatched clientId', SWITCH);
        rejectors.forEach((reject) => reject(err));
        await settle();
        expect(fake.state).toBe('initialized');
        expect(errorListener).not.toHaveBeenCalled();
    });

    test('a different 40102 object after the first is still delivered once', async () => {
        const { errorListener, rejectors } = setup();
        expect(rejectors.length).toBeGreaterThanOrEqual(2);
        const [first, ...others] = rejectors;
        first(ablyError('mismatched clientId', SWITCH));
        await settle();
        const second = ablyError('mismatched clientId', SWITCH);
        others.forEach((reject) => reject(second));
        await settle();
        expect(errorListener).toHaveBeenCalledTimes(1);
    });
});
