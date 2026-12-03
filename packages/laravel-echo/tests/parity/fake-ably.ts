import { vi } from "vite-plus/test";
import type { Mock } from "vite-plus/test";
/**
 * A minimal fake of the ably RealtimeChannel / RealtimePresence surface that Echo uses (the same in ably 2.30
 * and @ably/pubsub-device 3.0.0, so these tests run unchanged on master and on the pubsub-device branch).
 *
 * It models the parts of v3 behaviour that matter for callback <-> promise parity:
 * - every operation returns a Promise (publish, attach, detach, subscribe, presence.enter/leave/update/get/subscribe);
 * - `subscribe()` / `presence.subscribe()` implicitly call `attach()` and reject when it rejects
 *   (v3 dist node.js `_subscribeImpl` ~L5387-5398 and presence ~L5970, `attachOnSubscribe` defaults to true);
 * - the EventEmitter catches and logs listener exceptions per listener (pubsub-core `callListener`, build/index.js:178-183),
 *   so one throwing ably listener never stops other ably listeners.
 */

export class FakeEmitter {
    any: Function[] = [];
    events: Record<string, Function[]> = {};
    listenerErrors: any[] = [];

    on(...args: any[]) {
        if (args.length === 1) {
            this.any.push(args[0]);
            return;
        }
        const [event, listener] = args;
        const names = Array.isArray(event) ? event : [event];
        names.forEach((n) =>
            (this.events[n] = this.events[n] || []).push(listener),
        );
    }

    once(event: string, listener: Function) {
        const wrapper = (...a: any[]) => {
            this.off(event, wrapper);
            listener(...a);
        };
        this.on(event, wrapper);
    }

    off(...args: any[]) {
        if (args.length === 0) {
            this.any = [];
            this.events = {};
            return;
        }
        if (args.length === 1 && typeof args[0] === "function") {
            this.any = this.any.filter((l) => l !== args[0]);
            Object.keys(this.events).forEach(
                (k) =>
                    (this.events[k] = this.events[k].filter(
                        (l) => l !== args[0],
                    )),
            );
            return;
        }
        const [event, listener] = args;
        if (!listener) delete this.events[event];
        else
            this.events[event] = (this.events[event] || []).filter(
                (l) => l !== listener,
            );
    }

    emit(event: string, ...args: any[]) {
        const listeners = [...this.any, ...(this.events[event] || [])];
        listeners.forEach((l) => {
            try {
                l(...args);
            } catch (e) {
                // like ably's onListenerError: log and continue
                this.listenerErrors.push(e);
            }
        });
    }
}

/** The error ably-js reports when a detach's acknowledgement arrives after the channel was asked to attach again. */
const DETACHED_REASON = {
    code: 90001,
    statusCode: 404,
    message: "Channel detached",
};

export type AblyLikeOptions = {
    /** The detach is answered when the test calls the function pushed to `detachCalls`, not on a timer. */
    manualDetach?: boolean;
    /** Delay of the server's answers, in ms. */
    answerDelay?: number;
};

/**
 * The detach and attach state changes of an ably-js RealtimeChannel, which the fake channels below share:
 * - detach() moves to `detaching` and is answered later: `detached` with no reason, or with the 90001 "Channel
 *   detached" reason when attach() was called while it was still detaching (ably-js turns the acknowledgement of a
 *   detach into that error when the channel was asked to attach in the meantime);
 * - an attach is allowed from any state: it moves to `attaching` and then `attached` when the server answers. A detach
 *   answer arriving while attaching moves the channel to `suspended` with the 90001 reason.
 * Every change is emitted as {previous, current, reason}, as ably does.
 */
export class AblyLikeLifecycle {
    state = "initialized";
    attachCount = 0;
    detachCalls: Array<() => void> = [];
    private attachRequestedWhileDetaching = false;
    private detachAnswer?: () => void;
    constructor(
        private readonly emit: (
            previous: string,
            current: string,
            reason?: unknown,
        ) => void,
        private readonly options: AblyLikeOptions = {},
    ) {}

    change(current: string, reason?: unknown) {
        const previous = this.state;
        this.state = current;
        this.emit(previous, current, reason);
    }

    detach(): Promise<void> {
        this.attachRequestedWhileDetaching = false;
        this.change("detaching");
        return new Promise<void>((resolve) => {
            const answer = () => {
                this.detachAnswer = undefined;
                if (this.state === "detaching") {
                    this.change(
                        "detached",
                        this.attachRequestedWhileDetaching
                            ? DETACHED_REASON
                            : undefined,
                    );
                } else if (this.state === "attaching") {
                    this.change("suspended", DETACHED_REASON);
                }
                resolve();
            };
            this.detachAnswer = answer;
            if (this.options.manualDetach) {
                this.detachCalls.push(answer);
            } else {
                setTimeout(answer, this.options.answerDelay ?? 5);
            }
        });
    }

    /** The public attach(): noted while detaching, then the library's internal attach. */
    noteAttachRequest() {
        if (this.state === "detaching") {
            this.attachRequestedWhileDetaching = true;
        }
    }

    /** The server's ATTACHED answer comes some ms after the ATTACH is sent. */
    attach(done?: (error?: unknown) => void) {
        if (this.state === "attached") {
            done?.(null);
            return;
        }
        this.attachCount++;
        this.change("attaching");
        setTimeout(() => {
            this.change("attached");
            done?.(null);
        }, this.options.answerDelay ?? 5);
    }
}

export const makeFakeChannel = (
    name: string,
    options: { asyncDetach?: boolean } = {},
) => {
    const stateEmitter = new FakeEmitter();
    const messages = new FakeEmitter();
    const presenceEmitter = new FakeEmitter();
    // With asyncDetach, detach and attach behave like ably-js (see AblyLikeLifecycle); `channel.state` follows it.
    const lifecycle = options.asyncDetach
        ? new AblyLikeLifecycle((previous, current, reason) => {
              channel.state = current;
              stateEmitter.emit(current, {
                  previous,
                  current,
                  reason,
                  resumed: false,
              });
          })
        : undefined;
    const channel: any = {
        name,
        state: "initialized",
        stateEmitter,
        messages,
        on: (...a: any[]) => stateEmitter.on(...a),
        once: (...a: any[]) => (stateEmitter as any).once(...a),
        off: (...a: any[]) => stateEmitter.off(...a),
        attach: vi.fn(() => {
            if (!lifecycle) return Promise.resolve(null);
            lifecycle.noteAttachRequest();
            return new Promise((resolve) => lifecycle.attach(resolve));
        }),
        detach: vi.fn(() =>
            lifecycle ? lifecycle.detach() : Promise.resolve(),
        ),
        publish: vi.fn(() => Promise.resolve()),
        unsubscribe: vi.fn((...a) => messages.off(...a)),
        subscribe: vi.fn((...args: any[]) => {
            if (args.length === 1) messages.on(args[0]);
            else messages.on(args[0], args[1]);
            return channel.attach(); // attachOnSubscribe (default true)
        }),
        presence: {
            emitter: presenceEmitter,
            enter: vi.fn(() => Promise.resolve()),
            leave: vi.fn(() => Promise.resolve()),
            update: vi.fn(() => Promise.resolve()),
            get: vi.fn(() => Promise.resolve([])),
            unsubscribe: vi.fn(),
            subscribe: vi.fn((...args: any[]) => {
                if (args.length === 1) presenceEmitter.on(args[0]);
                else presenceEmitter.on(args[0], args[1]);
                return channel.attach();
            }),
        },
        /** Simulate a channel state change as ably emits it. */
        transition(current: string, reason?: any) {
            const previous = channel.state;
            channel.state = current;
            stateEmitter.emit(current, {
                previous,
                current,
                reason,
                resumed: false,
            });
        },
    };
    return channel;
};

/**
 * A RealtimeChannel stand-in for the attach patch (it has the library's internal `_attach`), with ably-like detach and
 * attach. `attach()` goes through `_attach`, which Echo wraps; the server's answers are timed (see AblyLikeLifecycle).
 */
export class FakeRealtimeChannel {
    name: string;
    authorizing?: boolean;
    stateEmitter = new FakeEmitter();
    lifecycle: AblyLikeLifecycle;
    presence: any;
    constructor(name: string, options: AblyLikeOptions = {}) {
        this.name = name;
        this.lifecycle = new AblyLikeLifecycle(
            (previous, current, reason) =>
                this.stateEmitter.emit(current, { previous, current, reason }),
            options,
        );
        this.presence = {
            unsubscribe: vi.fn(),
            leave: vi.fn(() => Promise.resolve()),
            enter: vi.fn(() => Promise.resolve()),
        };
    }
    get state() {
        return this.lifecycle.state;
    }
    get attachCount() {
        return this.lifecycle.attachCount;
    }
    get detachCalls() {
        return this.lifecycle.detachCalls;
    }
    on(...a: any[]) {
        this.stateEmitter.on(...a);
    }
    once(...a: any[]) {
        (this.stateEmitter as any).once(...a);
    }
    off(...a: any[]) {
        this.stateEmitter.off(...a);
    }
    subscribe() {
        return this.attach();
    }
    unsubscribe() {}
    attach() {
        if (this.state === "attached") return Promise.resolve(null);
        this.lifecycle.noteAttachRequest();
        return new Promise((resolve, reject) =>
            this._attach(false, null, (e?: unknown, r?: unknown) =>
                e ? reject(e) : resolve(r),
            ),
        );
    }
    detach() {
        return this.lifecycle.detach();
    }
    /** the library's internal attach, which Echo wraps */
    /** set to make the next internal attaches fail, as ably reports a refused attach */
    failAttachWith: unknown = null;
    _attach(_force?: boolean, _reason?: unknown, cb?: (err?: unknown) => void) {
        if (this.failAttachWith) {
            cb?.(this.failAttachWith);
            return;
        }
        this.lifecycle.attach(cb);
    }
}

export const makeFakeAbly = () => {
    const channels: Record<string, any> = {};
    return {
        channels: {
            get: (name: string) =>
                (channels[name] = channels[name] || makeFakeChannel(name)),
            all: channels,
        },
    };
};

/** A stub AblyAuth with just what private/presence channel constructors use. */
export const stubAuth: any = { onChannelFailed: () => () => undefined };

export const ECHO_OPTIONS = { namespace: "App.Events" };

/** Collects unhandled promise rejections raised while a test runs. */
export const trackUnhandledRejections = () => {
    const rejections: any[] = [];
    const handler = (reason: any) => rejections.push(reason);
    process.on("unhandledRejection", handler);
    return {
        rejections,
        stop: () => process.off("unhandledRejection", handler),
    };
};

/** Let pending promise chains settle and Node emit `unhandledRejection` for them. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

export const ablyError = (message = "ably failure", code = 40160) => {
    const e: any = new Error(message);
    e.code = code;
    e.statusCode = 401;
    return e;
};

const b64u = (o: any) =>
    Buffer.from(JSON.stringify(o))
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");

export const makeJwt = (
    capability: Record<string, string[]> = { "private:*": ["*"] },
    clientId = "user1",
) => {
    const now = Math.floor(Date.now() / 1000);
    return (
        b64u({ alg: "HS256", typ: "JWT", kid: "a.b" }) +
        "." +
        b64u({
            iat: now,
            exp: now + 3600,
            "x-ably-clientId": clientId,
            "x-ably-capability": JSON.stringify(capability),
        }) +
        ".sig"
    );
};

/**
 * A fake ably client that also has a connection emitter (with `connect`) and an `auth` (clientId, authorize), for
 * the identity-switch and connection-status tests. `makeFakeAbly` itself is unchanged.
 *
 * The connection starts `initialized`, with no `key` or `id` (set them as a test needs). `connection.transition()`
 * sets `state` and then emits `(current, { previous, current, reason })`, as ably does. `client.connect()` moves
 * to `connecting` synchronously, so a `connecting` emitted from inside a `failed` listener is nested, as with
 * ably-js.
 */
export const makeFakeAblyClient = (clientId?: string | null) => {
    const connection: any = new FakeEmitter();
    connection.state = "initialized";
    connection.key = undefined;
    connection.id = undefined;
    connection.transition = (current: string, reason?: any) => {
        const previous = connection.state;
        connection.state = current;
        connection.emit(current, { previous, current, reason });
    };
    const client: any = makeFakeAbly();
    client.options = {};
    // Echo's onClientIdChanged calls client.connect()
    client.connect = vi.fn(() => connection.transition("connecting"));
    client.connection = connection;
    client.auth = {
        clientId,
        authorize: vi.fn(() => Promise.resolve({})) as Mock<() => Promise<any>>,
    };
    return client;
};
