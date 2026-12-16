import {
    vi,
    describe,
    test,
    expect,
    beforeAll,
    afterAll,
} from "vite-plus/test";
import { setup, tearDown } from "./setup/sandbox";
import Echo from "../../src/echo";
import { MockAuthServer } from "./setup/mock-auth-server";
import {
    AblyChannel,
    AblyPresenceChannel,
    AblyPrivateChannel,
} from "../../src/channel";
import { createClient } from "@ably/pubsub-device";
import waitForExpect from "wait-for-expect";

vi.setConfig({ testTimeout: 45000, hookTimeout: 45000 });

/** Welcome page as a guest, then "Log in" (no reload) and open a NEW private and presence channel. */
describe("guest -> login in the same page, new private + presence channels", () => {
    let testApp: NonNullable<Awaited<ReturnType<typeof setup>>>;
    let mock: MockAuthServer;

    beforeAll(async () => {
        testApp = (await setup())!;
        mock = new MockAuthServer(testApp.keys[0].keyStr);
    });
    afterAll(async () => tearDown(testApp));

    test("guest logs in without a reload: recovers as the user, presence shows only the user, error() is never called", async () => {
        mock.clientId = null; // guest, laravel-broadcaster 2.x guest id
        mock.resetSession();
        mock.userInfo = { id: "user1", name: "User One" };
        const echo = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: mock.getSignedToken,
        });
        const observer = createClient({
            key: testApp.keys[0].keyStr,
            endpoint: "nonprod:sandbox",
        });
        try {
            await waitForExpect(() =>
                expect(echo.connector.ably.connection.state).toBe("connected"),
            );
            const guestId = echo.connector.ably.auth.clientId!;
            expect(guestId).toMatch(/^guest:/);
            const welcome = echo.channel("welcome") as AblyChannel; // public channel on the Welcome page
            await new Promise((r) => welcome.subscribed(r));

            const states: string[] = [];
            echo.connector.ably.connection.on((c) =>
                states.push(c.current === c.previous ? "update" : c.current),
            );
            const errors: any[] = [];
            welcome.error((e: unknown) => errors.push(["welcome", e]));

            // "Log in" (Inertia visit): the next auth request is the user's; the app subscribes to new channels
            mock.clientId = "user1";
            const t0 = Date.now();
            const priv = echo.private("orders") as AblyPrivateChannel;
            const pres = echo.join("room") as AblyPresenceChannel;
            priv.error((e: unknown) => errors.push(["private", e]));
            pres.error((e: unknown) => errors.push(["presence", e]));
            const hereCalls: any[] = [];
            pres.here((m: any[], err: unknown) => hereCalls.push({ m, err }));
            await Promise.all([
                new Promise((r) => priv.subscribed(r)),
                new Promise((r) => pres.subscribed(r)),
            ]);
            await waitForExpect(() => {
                expect(echo.connector.ably.connection.state).toBe("connected");
                expect(priv.channel.state).toBe("attached");
                expect(pres.channel.state).toBe("attached");
                expect(welcome.channel.state).toBe("attached");
            });
            const ms = Date.now() - t0;
            // oxlint-disable-next-line no-console -- reports the measured recovery time of the switch
            console.log(
                `guest -> user login recovery (new private and presence channels attached): ${ms} ms, states: ${states.join(",")}`,
            );
            expect(ms).toBeLessThan(10000); // generous: the switch usually takes 1-3 s
            expect(echo.connector.ably.auth.clientId).toBe("user1");
            expect(echo.connector.ably.auth.clientId).not.toBe(guestId);

            // presence members, server side view (observer with API key), and Echo's own view
            await waitForExpect(async () => {
                const members = await observer.channels
                    .get("presence:room")
                    .presence.get();
                expect(members.map((m: any) => m.clientId)).toContain("user1");
                expect(
                    members.some((m: any) =>
                        String(m.clientId).startsWith("guest:"),
                    ),
                ).toBe(false);
            });
            const members = await observer.channels
                .get("presence:room")
                .presence.get();
            expect(members).toHaveLength(1); // only the user, not the guest
            // Echo's presence sync may lag the observer's view by a moment
            await waitForExpect(async () => {
                const echoMembers = await pres.channel.presence.get();
                expect(echoMembers.map((m) => m.clientId)).toStrictEqual([
                    "user1",
                ]);
            });
            // Echo's own view: here() only ever listed the user
            await waitForExpect(() =>
                expect(hereCalls.length).toBeGreaterThan(0),
            );
            for (const { m, err } of hereCalls) {
                expect(err).toBeFalsy();
                expect(m.map((x: { id: string }) => x.id)).toStrictEqual([
                    "user1",
                ]);
            }

            // the 40102 of the switch is hidden from every error() callback
            expect(errors).toStrictEqual([]);
        } finally {
            observer.close();
            echo.disconnect();
        }
    });
});
