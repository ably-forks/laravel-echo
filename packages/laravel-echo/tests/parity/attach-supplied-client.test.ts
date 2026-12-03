import { vi, describe, test, expect } from "vite-plus/test";
/**
 * A client the app created (options.client) with no Echo-created client in the page: Echo registers no pre-attach
 * authorize for it, yet a join of a name that was just left waits for the detach Echo started, and nothing else
 * about its attach changes. Own file: the channel prototype is patched once per module instance, so no test here
 * may create an Echo-created client first.
 */
import { AblyChannel } from "../../src/channel";
import { FakeRealtimeChannel } from "./fake-ably";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A client as an app passes it: no AblyAuth, no authorizer, channels of the library's own class. */
const makeSuppliedClient = () => {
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
    };
    return client;
};

describe("a client passed as options.client", () => {
    test("a plain join attaches at once, without any authorization", async () => {
        const client = makeSuppliedClient();
        const channel = new AblyChannel(client, "public:plain", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:plain");
        const subscribed = vi.fn();
        channel.subscribed(subscribed);
        await wait(30);
        expect(ch.attachCount).toBe(1);
        expect(ch.state).toBe("attached");
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect((ch as any).authorizing).toBeFalsy();
    });

    test("a join of a name that was just left waits for the pending detach, reports no error and subscribes once", async () => {
        const client = makeSuppliedClient();
        const first = new AblyChannel(client, "public:again", {});
        const ch: FakeRealtimeChannel = client.channels.get("public:again");
        await wait(30);
        expect(ch.attachCount).toBe(1);

        first.unsubscribe();
        const second = new AblyChannel(client, "public:again", {});
        const subscribed = vi.fn();
        const errors = vi.fn();
        second.subscribed(subscribed).error(errors);
        await wait(20);
        expect(ch.attachCount).toBe(1); // the second attach has not been sent: the detach is pending

        ch.detachCalls.shift()!();
        await wait(30);
        expect(ch.attachCount).toBe(2);
        expect(subscribed).toHaveBeenCalledTimes(1);
        expect(errors).not.toHaveBeenCalled();
    });
});
