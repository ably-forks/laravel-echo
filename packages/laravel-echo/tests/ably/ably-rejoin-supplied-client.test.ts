import { describe, test, expect, beforeAll, afterAll } from "vite-plus/test";
/**
 * Leave a public channel and join the same name again straight away, on a client the app created and passed as
 * `options.client`. Echo registers no pre-attach authorize for such a client, and no Echo-created client exists in
 * this file, so the rejoin must still wait for the detach that Echo started when it left the channel. Own file: the
 * channel prototype is patched once per module instance, so an Echo-created client here would hide the case.
 */
import * as Ably from "@ably/pubsub-device";
import Echo from "../../src/echo";
import { setup, tearDown } from "./setup/sandbox";
import { MockAuthServer } from "./setup/mock-auth-server";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("options.client: leave, then join the same public channel again (live)", () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;

    beforeAll(async () => {
        testApp = await setup();
        mockAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    test("the rejoin fires subscribed once, reports no error and receives a later message once", async () => {
        const client = Ably.createClient({
            key: testApp.keys[0].keyStr,
            endpoint: "nonprod:sandbox",
        });
        const echo = new Echo({ broadcaster: "ably", client });
        const name = `supplied-${Date.now()}`;
        try {
            const first = echo.channel(name);
            await new Promise((resolve) => first.subscribed(resolve));

            echo.leaveChannel(name, "public");
            const second = echo.channel(name); // no wait: the Ably channel may still be detaching

            const subscribed: unknown[] = [];
            const errors: unknown[] = [];
            const received: unknown[] = [];
            second
                .subscribed(() => subscribed.push(1))
                .error((e: unknown) => errors.push(e))
                .listen(".later", (data: unknown) => received.push(data));

            const deadline = Date.now() + 10_000;
            while (subscribed.length === 0 && Date.now() < deadline) {
                await sleep(20);
            }
            expect(errors).toEqual([]);
            expect(subscribed).toHaveLength(1);

            await mockAuthServer.broadcast(`public:${name}`, "later", "hello");
            const until = Date.now() + 10_000;
            while (received.length === 0 && Date.now() < until) {
                await sleep(20);
            }
            await sleep(300); // a duplicate delivery or a late second subscribed would show up here
            expect(subscribed).toHaveLength(1);
            expect(errors).toEqual([]);
            expect(received).toEqual(["hello"]);
        } finally {
            client.close();
        }
    });
});
