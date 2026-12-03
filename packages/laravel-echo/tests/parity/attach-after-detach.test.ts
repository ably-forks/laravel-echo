import { vi, describe, test, expect } from "vite-plus/test";
/**
 * Leaving a channel and joining the same name again straight away: both use the same Ably channel object, and the
 * first one's DETACH may still be in flight. The patched _attach waits for it, and the end of that detach (the
 * server's DETACHED answer carries a reason) is not reported as an error to the rejoin.
 * Own file: attach.ts patches the RealtimeChannel prototype once per module instance.
 */
import { AblyAuth } from "../../src/channel/ably/auth";
import { AblyChannel } from "../../src/channel";
import type { AblyOptions } from "../../src/connector/ably-connector";
import {
    FakeRealtimeChannel,
    makeJwt,
    trackUnhandledRejections,
} from "./fake-ably";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const makeClient = (ownedByEcho = true) => {
    const channels: Record<string, FakeRealtimeChannel> = {};
    const client: any = {
        channels: {
            get: (n: string) =>
                (channels[n] =
                    channels[n] ||
                    Object.assign(
                        new FakeRealtimeChannel(n, { manualDetach: true }),
                        { client },
                    )),
        },
        getTimestamp: vi.fn(() => Promise.resolve(Date.now())),
        getTimestampUsingOffset: () => Date.now(),
        auth: {
            tokenDetails: null,
            authorize: vi.fn((_, o) => Promise.resolve(o.token)),
            clientId: "user1",
        },
        connection: { on: vi.fn(), off: vi.fn() },
        connect: vi.fn(),
    };
    const connector: any = { ably: client, channels: {} };
    const auth = new AblyAuth(connector, {
        authEndpoint: "http://localhost/broadcasting/auth",
        auth: { headers: {} },
        requestTokenFn: async () => ({ token: makeJwt({}) }),
    } as unknown as AblyOptions); // partial options: the AblyAuth paths under test read only these
    if (ownedByEcho) {
        auth.enableAuthorizeBeforeChannelAttach();
    }
    return client;
};

describe("a join of the same name while the leave's detach is in flight", () => {
    test("the attach waits for the detach, the rejoin reports no error and subscribed fires once", async () => {
        const client = makeClient();
        const first = new AblyChannel(client, "public:x", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:x");
        await wait(20);
        expect(ch.state).toBe("attached");
        expect(ch.attachCount).toBe(1);

        first.unsubscribe(); // detach() starts, and its answer is still to come
        expect(ch.state).toBe("detaching");

        const second = new AblyChannel(client, "public:x", {});
        const subscribed = vi.fn();
        const errors = vi.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is still pending
        expect(subscribed).not.toHaveBeenCalled();

        ch.detachCalls.shift()!(); // the server answers the DETACH
        await wait(30);

        expect(ch.attachCount).toBe(2);
        expect(ch.state).toBe("attached");
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled(); // the DETACHED reason is not an error of the rejoin
        expect((ch as any).pendingDetach).toBeUndefined();
        expect((ch as any).authorizing).toBe(false);
    });

    test("leaving again while the attach waits cancels it", async () => {
        const client = makeClient();
        const first = new AblyChannel(client, "public:y", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:y");
        await wait(20);

        first.unsubscribe();
        const second = new AblyChannel(client, "public:y", {});
        const errors = vi.fn();
        second.error(errors);
        await wait(10);
        second.unsubscribe(); // left again before the first detach finished

        ch.detachCalls.shift()!();
        await wait(30);
        ch.detachCalls.shift()?.();
        await wait(10);

        expect(ch.attachCount).toBe(1); // never attached again
        expect(ch.state).not.toBe("attached");
        expect((ch as any).authorizing).toBe(false);
    });

    test("a join after the detach finished attaches at once", async () => {
        const client = makeClient();
        const first = new AblyChannel(client, "public:z", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:z");
        await wait(20);
        first.unsubscribe();
        ch.detachCalls.shift()!();
        await wait(10);
        expect((ch as any).pendingDetach).toBeUndefined();

        const second = new AblyChannel(client, "public:z", {});
        const subscribed = vi.fn();
        second.subscribed(subscribed);
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
    });
    test("a client that Echo did not create (options.client) waits for the detach too", async () => {
        makeClient(); // patches the shared channel prototype, as an Echo-created client does
        const client = makeClient(false); // no pre-attach authorize registered for this one
        const first = new AblyChannel(client, "public:own", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:own");
        await wait(20);
        expect(ch.attachCount).toBe(1);

        first.unsubscribe();
        const second = new AblyChannel(client, "public:own", {});
        const subscribed = vi.fn();
        const errors = vi.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is still pending

        ch.detachCalls.shift()!();
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled();
    });
    test("a leave while a client Echo did not create waits: a fire-and-forget attach() raises no unhandled rejection", async () => {
        const t = trackUnhandledRejections();
        try {
            makeClient();
            const client = makeClient(false);
            const first = new AblyChannel(client, "public:ff", {});
            const ch: FakeRealtimeChannel = client.channels.get("public:ff");
            await wait(20);
            first.unsubscribe();
            const second = new AblyChannel(client, "public:ff", {});
            second.error(() => undefined);
            void ch.attach(); // what ably's own presence.enter() does: no handler, queued behind the pending detach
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
    test("a failing attach on a client Echo did not create: an awaiting caller handles it and no second report is raised", async () => {
        const t = trackUnhandledRejections();
        try {
            makeClient();
            const client = makeClient(false);
            const first = new AblyChannel(client, "public:fail", {});
            const ch: any = client.channels.get("public:fail");
            await wait(20);
            first.unsubscribe();
            const second = new AblyChannel(client, "public:fail", {});
            second.error(() => undefined);
            const caught = vi.fn();
            const awaited = ch.attach().catch(caught); // queued behind the detach and awaited
            ch.failAttachWith = new Error("attach refused");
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

    test("a failing attach on a client Echo did not create that nobody handles still raises its unhandled rejection", async () => {
        const t = trackUnhandledRejections();
        try {
            makeClient();
            const client = makeClient(false);
            const first = new AblyChannel(client, "public:fail2", {});
            const ch: any = client.channels.get("public:fail2");
            await wait(20);
            first.unsubscribe();
            const second = new AblyChannel(client, "public:fail2", {});
            second.error(() => undefined);
            void ch.attach(); // fire and forget, queued behind the detach
            ch.failAttachWith = new Error("attach refused");
            ch.detachCalls.shift()();
            await wait(30);
            await new Promise((resolve) => setImmediate(resolve));
            expect(t.rejections).toHaveLength(1);
        } finally {
            t.stop();
        }
    });
});
