/**
 * A client the app created (options.client) with no Echo-created client in the page: Echo registers no pre-attach
 * authorize for it, yet a join of a name that was just left waits for the detach Echo started, and nothing else
 * about its attach changes. Own file: the channel prototype is patched once per module instance, so no test here
 * may create an Echo-created client first.
 */
import { AblyChannel } from '../../src/channel';
import { FakeEmitter } from './fake-ably';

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
    _attach(_force?: boolean, _reason?: unknown, cb?: (err?: unknown) => void) {
        this.attachCount++;
        this.change('attaching');
        setTimeout(() => {
            this.change('attached');
            cb?.(null);
        }, 5);
    }
}

/** A client as an app passes it: no AblyAuth, no authorizer, channels of the library's own class. */
const makeSuppliedClient = () => {
    const channels: Record<string, FakeRealtimeChannel> = {};
    const client: any = {
        channels: {
            get: (n: string) => (channels[n] = channels[n] || Object.assign(new FakeRealtimeChannel(n), { client })),
        },
    };
    return client;
};

describe('a client passed as options.client', () => {
    test('a plain join attaches at once, without any authorization', async () => {
        const client = makeSuppliedClient();
        const channel = new AblyChannel(client, 'public:plain', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:plain');
        const subscribed = jest.fn();
        channel.subscribed(subscribed);
        await wait(30);
        expect(ch.attachCount).toBe(1);
        expect(ch.state).toBe('attached');
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect((ch as any).authorizing).toBeFalsy();
    });

    test('a join of a name that was just left waits for the pending detach, reports no error and subscribes once', async () => {
        const client = makeSuppliedClient();
        const first = new AblyChannel(client, 'public:again', {});
        const ch: FakeRealtimeChannel = client.channels.get('public:again');
        await wait(30);
        expect(ch.attachCount).toBe(1);

        first.unsubscribe();
        const second = new AblyChannel(client, 'public:again', {});
        const subscribed = jest.fn();
        const errors = jest.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is pending

        ch.detachCalls.shift()?.();
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled();
    });
});
