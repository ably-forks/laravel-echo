/**
 * Leaving a channel and joining the same name again straight away: both use the same Ably channel object, and the
 * first one's DETACH may still be in flight. The patched _attach waits for it, and the end of that detach (the
 * server's DETACHED answer carries a reason) is not reported as an error to the rejoin.
 * Own file: attach.ts patches the RealtimeChannel prototype once per module instance.
 */
import { AblyAuth } from '../../src/channel/ably/auth';
import { AblyChannel } from '../../src/channel';
import { FakeEmitter, makeJwt, trackUnhandledRejections } from './fake-ably';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** RealtimeChannel stand-in: attach is answered asynchronously, detach is answered when the test says so. */
class FakeRealtimeChannel {
    name: string;
    state = 'initialized';
    attachCount = 0;
    stateEmitter = new FakeEmitter();
    detachCalls: Array<() => void> = [];
    constructor(name: string) {
        this.name = name;
    }
    on(...a: any[]) {
        this.stateEmitter.on(...a);
    }
    off(...a: any[]) {
        this.stateEmitter.off(...a);
    }
    unsubscribe() {
        // no listeners to remove in this fake
    }
    subscribe() {
        return this.attach();
    }
    attach() {
        if (this.state === 'attached') return Promise.resolve(null);
        return new Promise((resolve, reject) =>
            this._attach(false, null, (e?: unknown, r?: unknown) =>
                e ? reject(e) : resolve(r),
            ),
        );
    }
    detach() {
        this.change('detaching');
        return new Promise<void>((resolve) =>
            this.detachCalls.push(() => {
                // the server's DETACHED answer arrives with a reason, as ably reports it
                this.change('detached', { message: 'Channel detached' });
                resolve();
            }),
        );
    }
    change(current: string, reason?: unknown) {
        const previous = this.state;
        this.state = current;
        this.stateEmitter.emit(current, { previous, current, reason });
    }
    /** the library's internal attach, which Echo wraps */
    /** set to make the next internal attaches fail, as ably reports a refused attach */
    failAttachWith: unknown = null;
    _attach(_force?: boolean, _reason?: unknown, cb?: (err?: unknown) => void) {
        if (this.failAttachWith) {
            cb?.(this.failAttachWith);
            return;
        }
        this.attachCount++;
        this.change('attaching');
        setTimeout(() => {
            this.change('attached');
            cb?.(null);
        }, 5);
    }
}

const makeClient = (ownedByEcho = true) => {
    const channels: Record<string, FakeRealtimeChannel> = {};
    const client: any = {
        channels: {
            get: (n: string) =>
                (channels[n] =
                    channels[n] ||
                    Object.assign(new FakeRealtimeChannel(n), { client })),
        },
        getTimestamp: jest.fn(() => Promise.resolve(Date.now())),
        getTimestampUsingOffset: () => Date.now(),
        auth: {
            tokenDetails: null,
            authorize: jest.fn((_, o) => Promise.resolve(o.token)),
            clientId: 'user1',
        },
        connection: { on: jest.fn(), off: jest.fn() },
        connect: jest.fn(),
    };
    const connector: any = { ably: client, channels: {} };
    const auth = new AblyAuth(connector, {
        authEndpoint: 'http://localhost/broadcasting/auth',
        auth: { headers: {} },
        requestTokenFn: async () => ({ token: makeJwt({}) }),
    } as any); // partial options: the AblyAuth paths under test read only these
    if (ownedByEcho) {
        auth.enableAuthorizeBeforeChannelAttach();
    }
    return client;
};

describe('a join of the same name while the detach of a leave is in flight', () => {
    test('the attach waits for the detach, the rejoin reports no error and subscribed fires once', async () => {
        const client = makeClient();
        const first = new AblyChannel(client, 'public:x', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:x');
        await wait(20);
        expect(ch.state).toBe('attached');
        expect(ch.attachCount).toBe(1);

        first.unsubscribe(); // detach() starts, and its answer is still to come
        expect(ch.state).toBe('detaching');

        const second = new AblyChannel(client, 'public:x', {});
        const subscribed = jest.fn();
        const errors = jest.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is still pending
        expect(subscribed).not.toHaveBeenCalled();

        ch.detachCalls.shift()?.(); // the server answers the DETACH
        await wait(30);

        expect(ch.attachCount).toBe(2);
        expect(ch.state).toBe('attached');
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled(); // the DETACHED reason is not an error of the rejoin
        expect((ch as any).pendingDetach).toBeUndefined();
        expect((ch as any).authorizing).toBe(false);
    });

    test('leaving again while the attach waits cancels it', async () => {
        const client = makeClient();
        const first = new AblyChannel(client, 'public:y', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:y');
        await wait(20);

        first.unsubscribe();
        const second = new AblyChannel(client, 'public:y', {});
        const errors = jest.fn();
        second.error(errors);
        await wait(10);
        second.unsubscribe(); // left again before the first detach finished

        ch.detachCalls.shift()?.();
        await wait(30);
        ch.detachCalls.shift()?.();
        await wait(10);

        expect(ch.attachCount).toBe(1); // never attached again
        expect(ch.state).not.toBe('attached');
        expect((ch as any).authorizing).toBe(false);
    });

    test('a join after the detach finished attaches at once', async () => {
        const client = makeClient();
        const first = new AblyChannel(client, 'public:z', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:z');
        await wait(20);
        first.unsubscribe();
        ch.detachCalls.shift()?.();
        await wait(10);
        expect((ch as any).pendingDetach).toBeUndefined();

        const second = new AblyChannel(client, 'public:z', {});
        const subscribed = jest.fn();
        second.subscribed(subscribed);
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
    });
    test('a client that Echo did not create (options.client) waits for the detach too', async () => {
        makeClient(); // patches the shared channel prototype, as an Echo-created client does
        const client = makeClient(false); // no pre-attach authorize registered for this one
        const first = new AblyChannel(client, 'public:own', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:own');
        await wait(20);
        expect(ch.attachCount).toBe(1);

        first.unsubscribe();
        const second = new AblyChannel(client, 'public:own', {});
        const subscribed = jest.fn();
        const errors = jest.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is still pending

        ch.detachCalls.shift()!();
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled();
    });
    test('a leave while a client Echo did not create waits: a fire-and-forget attach() raises no unhandled rejection', async () => {
        const t = trackUnhandledRejections();
        try {
            makeClient();
            const client = makeClient(false);
            const first = new AblyChannel(client, 'public:ff', {});
            const ch: FakeRealtimeChannel = client.channels.get('public:ff');
            await wait(20);
            first.unsubscribe();
            const second = new AblyChannel(client, 'public:ff', {});
            second.error(jest.fn());
            ch.attach(); // what ably's own presence.enter() does: no handler, queued behind the pending detach
            await wait(10);
            second.unsubscribe(); // left again while waiting: the queued attach is cancelled and rejected
            ch.detachCalls.shift()?.();
            await wait(30);
            ch.detachCalls.shift()?.();
            await wait(10);
            await new Promise((resolve) => setImmediate(resolve));
            expect(t.rejections).toEqual([]);
        } finally {
            t.stop();
        }
    });
    test('a failing attach on a client Echo did not create: an awaiting caller handles it and no second report is raised', async () => {
        const t = trackUnhandledRejections();
        try {
            makeClient();
            const client = makeClient(false);
            const first = new AblyChannel(client, 'public:fail', {});
            const ch: any = client.channels.get('public:fail');
            await wait(20);
            first.unsubscribe();
            const second = new AblyChannel(client, 'public:fail', {});
            second.error(() => undefined);
            const caught = jest.fn();
            const awaited = ch.attach().catch(caught); // queued behind the detach and awaited
            ch.failAttachWith = new Error('attach refused');
            ch.detachCalls.shift()();
            await awaited;
            await wait(30);
            await new Promise((resolve) => setImmediate(resolve));
            expect(caught).toHaveBeenCalledTimes(1);
            expect(t.rejections).toEqual([]);
        } finally {
            t.stop();
        }
    });
});
