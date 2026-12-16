import {
    vi,
    describe,
    test,
    expect,
    beforeEach,
    afterEach,
    beforeAll,
    afterAll,
} from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
/**
 * MAU (monthly active users) behaviour of Echo, against a real MAU-enforced sandbox app (`setup({ mau: true })`): the
 * server requires an identified client, so a connection with a null or '*' clientId is refused with 40169.
 * The mock auth server behaves like laravel-broadcaster 2.0: guests always get a guest client id, so guest, login, user
 * switch and logout never hit 40169. Only a custom auth endpoint that signs a token without a clientId
 * (`getSignedTokenWithoutGuestId`) is still refused, and Echo then logs the hint once.
 *
 * Skip behaviour: the other sandbox suites have no skip mechanism (an unreachable sandbox fails their beforeAll).
 * Locally, beforeAll remembers the reason and each test returns early with a console.warn instead; in CI
 * (`process.env.CI`) an unreachable sandbox fails the suite.
 */
import { setup, tearDown } from "./setup/sandbox";
import Echo from "../../src/echo";
import { MockAuthServer } from "./setup/mock-auth-server";
import { AblyChannel, AblyPrivateChannel } from "../../src/channel";
import { AblyConnector } from "../../src/connector";
import { trackUnhandledRejections } from "../parity/fake-ably";
import waitForExpect from "wait-for-expect";

vi.setConfig({ testTimeout: 45000, hookTimeout: 45000 });

/**
 * Diagnostics for the once-only hint check (see dumpHintDiagnostics). Every AblyConnector and Ably client created in
 * this file gets a sequence number, and each client's `failed` events, connect() and authorize() calls are recorded.
 * Nothing is printed unless a hint check fails.
 */
type Diag = { events: any[]; connectors: any[]; t0: number };
const diag: Diag = { events: [], connectors: [], t0: Date.now() };
let connectorSeq = 0;
let clientSeq = 0;
const shortStack = () =>
    String(new Error().stack)
        .split("\n")
        .slice(3, 8)
        .map((l) =>
            l
                .trim()
                .replace(/\(?(?:\/[^/ ]+)*\/(?:src|tests|node_modules)\//, "("),
        )
        .join(" | ");
const note = (event: any) =>
    diag.events.push({
        t: Date.now() - diag.t0,
        test: expect.getState().currentTestName,
        ...event,
    });
const originalConnect = AblyConnector.prototype.connect;
const patchConnector = () => {
    AblyConnector.prototype.connect = function (this: any) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const connector = this;
        originalConnect.call(connector);
        // connect() runs from the base constructor, before the subclass field initializers: the seq is set after
        connector.__seq ??= ++connectorSeq;
        const client: any = connector.ably;
        if (!client || client.__seq) return;
        client.__seq = ++clientSeq;
        diag.connectors.push({
            connectorSeq: connector.__seq,
            clientSeq: client.__seq,
            created: shortStack(),
        });
        for (const [obj, name] of [
            [client, "connect"],
            [client.auth, "authorize"],
        ] as any[]) {
            const original = obj[name].bind(obj);
            obj[name] = (...args: any[]) => {
                note({
                    connectorSeq: connector.__seq,
                    clientSeq: client.__seq,
                    call: name,
                    state: client.connection.state,
                    stack: shortStack(),
                });
                return original(...args);
            };
        }
        client.connection.on("failed", (change: any) =>
            note({
                connectorSeq: connector.__seq,
                clientSeq: client.__seq,
                failed: change?.reason?.code,
                connectionId: client.connection.id,
                hintsLogged: [...(connector.mauHintsLogged ?? [])],
            }),
        );
    };
};
const unpatchConnector = () => {
    AblyConnector.prototype.connect = originalConnect;
};
/** Call before an assertion that exactly one hint was logged: prints one JSON block only when it was not. */
const dumpHintDiagnostics = (hints: any[][]) => {
    if (hints.length === 1) return;
    // oxlint-disable-next-line no-console -- the diagnostic block is the point of this helper
    console.log(
        `MAU_HINT_DIAGNOSTICS ${JSON.stringify({
            test: expect.getState().currentTestName,
            hintCount: hints.length,
            hintCalls: hints.map((c) => String(c[0]).slice(0, 80)),
            connectors: diag.connectors,
            events: diag.events,
        })}`,
    );
};

describe("MAU account (real MAU-enforced sandbox app)", () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let echo: Echo<"ably"> | undefined;
    let errorSpy: MockInstance;
    let skipReason: string | undefined;
    let ready = false; // beforeAll completed: the per-test hooks only run then, so a setup failure is the only error

    const skipped = () => {
        if (skipReason) {
            // oxlint-disable-next-line no-console -- tells the reader why the suite did nothing locally
            console.warn(
                `MAU suite skipped: sandbox unreachable: ${skipReason}`,
            );
        }
        return !!skipReason;
    };
    const connectEcho = (
        requestTokenFn: MockAuthServer["getSignedToken"] = mockAuthServer.getSignedToken,
    ) =>
        new Echo({
            broadcaster: "ably",
            endpoint: "nonprod:sandbox",
            requestTokenFn,
            echoMessages: true,
        });
    /** A custom auth endpoint (not laravel-broadcaster v2): a request without a user gets a token with no clientId. */
    const connectEchoWithCustomEndpoint = () =>
        connectEcho(mockAuthServer.getSignedTokenWithoutGuestId);
    const MAU_NO_CLIENT_ID_CODE = 40169;
    const hintCalls = () =>
        errorSpy.mock.calls.filter((call) =>
            String(call[0]).includes(String(MAU_NO_CLIENT_ID_CODE)),
        );
    const expectNoClientIdRejection = (code: number | undefined) => {
        expect(code).toBe(MAU_NO_CLIENT_ID_CODE);
        expect(String(hintCalls()[0]?.[0])).toContain(String(code));
    };
    const connected = (e: Echo<"ably">) =>
        waitForExpect(() =>
            expect(e.connector.ably.connection.state).toBe("connected"),
        );

    beforeAll(async () => {
        patchConnector();
        try {
            testApp = await setup({ mau: true });
        } catch (err: any) {
            const code = err?.code ?? err?.cause?.code;
            const unreachable =
                code === 50000 ||
                code === 50003 ||
                /ENOTFOUND|ECONNREFUSED|EAI_AGAIN|fetch failed|ETIMEDOUT/i.test(
                    String(err?.message),
                );
            if (!unreachable || process.env.CI) {
                throw err; // in CI an unreachable sandbox fails the suite, as it does for the other sandbox suites
            }
            skipReason = String(err?.message ?? err);
            return;
        }
        mockAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
        ready = true;
    });

    afterAll(async () => {
        unpatchConnector();
        if (testApp) {
            await tearDown(testApp);
        }
    });

    beforeEach(() => {
        if (!ready) {
            return;
        }
        diag.events = [];
        diag.connectors = [];
        diag.t0 = Date.now();
        mockAuthServer.clientId = null;
        mockAuthServer.resetSession(); // each test is a new browser session
        errorSpy = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
    });

    afterEach(async () => {
        if (!ready) {
            return;
        }
        errorSpy.mockRestore();
        const client = echo?.connector.ably;
        echo?.disconnect();
        echo = undefined;
        // the next test resets the mock auth server: its client must not still be connected or reconnecting then, or
        // its own failure (and hint) would land in the next test's console spy
        if (client) {
            await waitForExpect(
                () =>
                    expect(["closed", "failed"]).toContain(
                        client.connection.state,
                    ),
                15000,
                50,
            );
        }
    });

    test("a custom auth endpoint without a clientId is rejected with 40169 and Echo logs the hint once", async () => {
        if (skipped()) return;
        echo = connectEchoWithCustomEndpoint();
        const ably = echo.connector.ably;
        await waitForExpect(() => expect(ably.connection.state).toBe("failed"));
        const code = ably.connection.errorReason?.code;
        expect(code).toBe(MAU_NO_CLIENT_ID_CODE);
        expect(errorSpy).toHaveBeenCalledTimes(1);
        const message = String(errorSpy.mock.calls[0][0]);
        expect(message).toContain(String(code));
        expect(message).toContain("laravel-broadcaster v2");
        expect(message).toContain("always issues guest client ids");
    });

    test("a guest gets a guest id and connects without 40169; guest id to user login recovers without error()", async () => {
        if (skipped()) return;
        echo = connectEcho();
        await connected(echo);
        const guestId = echo.connector.ably.auth.clientId;
        expect(guestId).toMatch(/^guest:/);
        expect(guestId).toBe(mockAuthServer.guestId);
        expect(hintCalls()).toHaveLength(0);

        const publicChannel = echo.channel("mau") as AblyChannel;
        await new Promise((resolve) => publicChannel.subscribed(resolve));
        const publicError = vi.fn();
        publicChannel.error(publicError);

        mockAuthServer.clientId = "user1";
        const privateChannel = echo.private("mau") as AblyPrivateChannel;
        const privateError = vi.fn();
        privateChannel.error(privateError);
        const reattached = Promise.all([
            new Promise((resolve) => publicChannel.subscribed(resolve)),
            new Promise((resolve) => privateChannel.subscribed(resolve)),
        ]);
        await reattached;
        await connected(echo);
        await waitForExpect(() => {
            expect(echo?.connector.ably.auth.clientId).toBe("user1");
            expect(publicChannel.channel.state).toBe("attached");
            expect(privateChannel.channel.state).toBe("attached");
        });

        const received = new Promise((resolve) =>
            publicChannel.listen(".mau-event", resolve),
        );
        await mockAuthServer.broadcast(
            "public:mau",
            "mau-event",
            JSON.stringify({ ok: true }),
        );
        await received;

        expect(publicError).not.toHaveBeenCalled();
        expect(privateError).not.toHaveBeenCalled();
        expect(hintCalls()).toHaveLength(0);
    });

    test("guest, login and logout through echo.connect(): a fresh guest id after logout; private re-auth gets 403", async () => {
        if (skipped()) return;
        const rejections = trackUnhandledRejections();
        echo = connectEcho();
        await connected(echo);
        const firstGuestId = echo.connector.ably.auth.clientId;
        expect(firstGuestId).toMatch(/^guest:/);

        // login: a reload, modelled as echo.connect() with the user's session
        mockAuthServer.clientId = "user1";
        echo.connect();
        await connected(echo);
        const publicChannel = echo.channel("mau") as AblyChannel;
        await new Promise((resolve) => publicChannel.subscribed(resolve));
        const privateChannel = echo.private("mau") as AblyPrivateChannel;
        await new Promise((resolve) => privateChannel.subscribed(resolve));
        expect(echo.connector.ably.auth.clientId).toBe("user1");

        // logout: the documented in-page path is echo.connect(), which replaces the client
        const oldClient = echo.connector.ably;
        mockAuthServer.clientId = null; // the user's requests cleared the session's guest id
        echo.connect();
        const newClient = echo.connector.ably;
        expect(newClient).not.toBe(oldClient);
        await waitForExpect(() =>
            expect(newClient.connection.state).toBe("connected"),
        );
        expect(newClient.auth.clientId).toMatch(/^guest:/);
        expect(newClient.auth.clientId).toBe(mockAuthServer.guestId);
        expect(newClient.auth.clientId).not.toBe(firstGuestId);

        const guestPublic = echo.channel("mau") as AblyChannel;
        await new Promise((resolve) => guestPublic.subscribed(resolve));
        const received = new Promise((resolve) =>
            guestPublic.listen(".mau-event", resolve),
        );
        await mockAuthServer.broadcast(
            "public:mau",
            "mau-event",
            JSON.stringify({ ok: true }),
        );
        await received;

        const guestPrivate = echo.private("mau") as AblyPrivateChannel;
        const guestErr: any = await new Promise((resolve) =>
            guestPrivate.error(resolve),
        );
        expect(guestErr.statusCode === 403 || guestErr.code === 40300).toBe(
            true,
        );

        expect(hintCalls()).toHaveLength(0);
        await new Promise((resolve) => setTimeout(resolve, 50)); // let Node emit pending unhandledRejection events
        rejections.stop();
        expect(rejections.rejections).toStrictEqual([]);
    });

    test("user switch user1 -> user2 in the page recovers without error() and without 40169", async () => {
        if (skipped()) return;
        mockAuthServer.clientId = "user1";
        echo = connectEcho();
        await connected(echo);
        const publicChannel = echo.channel("mau") as AblyChannel;
        await new Promise((resolve) => publicChannel.subscribed(resolve));
        const errorSpy = vi.fn();
        publicChannel.error(errorSpy);

        mockAuthServer.clientId = "user2"; // another user signs in: the next token request is user2's
        const privateChannel = echo.private("mau-switch") as AblyPrivateChannel;
        privateChannel.error(errorSpy);
        await new Promise((resolve) => privateChannel.subscribed(resolve));
        await connected(echo);
        await waitForExpect(() => {
            expect(echo?.connector.ably.auth.clientId).toBe("user2");
            expect(publicChannel.channel.state).toBe("attached");
            expect(privateChannel.channel.state).toBe("attached");
        });
        expect(errorSpy).not.toHaveBeenCalled();
        expect(hintCalls()).toHaveLength(0);
    });

    test("custom auth endpoint: user to no-clientId logout gets 40169 and the hint once", async () => {
        if (skipped()) return;
        mockAuthServer.clientId = "user1";
        echo = connectEchoWithCustomEndpoint();
        await connected(echo);

        mockAuthServer.clientId = null;
        echo.connect();
        const newClient = echo.connector.ably;
        await waitForExpect(() =>
            expect(newClient.connection.state).toBe("failed"),
        );
        dumpHintDiagnostics(hintCalls());
        expect(hintCalls()).toHaveLength(1);
        expectNoClientIdRejection(newClient.connection.errorReason?.code);
        expect(String(hintCalls()[0][0])).toContain("laravel-broadcaster v2");
    });

    describe("renewed token with another identity", () => {
        beforeEach(() => {
            if (ready) {
                mockAuthServer.tokenExpiry = 6;
                mockAuthServer.renewalMode = "reuse"; // 6 s tokens renew in the 30 s window by design
            }
        });
        afterEach(() => {
            if (ready) {
                mockAuthServer.tokenExpiry = 60;
                mockAuthServer.renewalMode = "reverify";
            }
        });

        test("renewal user to guest id reconnects as the guest, without a rejection", async () => {
            if (skipped()) return;
            mockAuthServer.clientId = "user1";
            echo = connectEcho();
            await connected(echo);
            const publicChannel = echo.channel("mau") as AblyChannel;
            await new Promise((resolve) => publicChannel.subscribed(resolve));
            await waitForExpect(() =>
                expect(echo?.connector.ably.auth.clientId).toBe("user1"),
            );

            mockAuthServer.clientId = null; // another tab logged out; the next renewed token is a fresh guest id
            await waitForExpect(
                () => {
                    expect(echo?.connector.ably.connection.state).toBe(
                        "connected",
                    );
                    expect(echo?.connector.ably.auth.clientId).toBe(
                        mockAuthServer.guestId,
                    );
                },
                40000,
                250,
            );
            await waitForExpect(() =>
                expect(publicChannel.channel.state).toBe("attached"),
            );
            const received = new Promise((resolve) =>
                publicChannel.listen(".mau-event", resolve),
            );
            await new Promise((resolve) => setTimeout(resolve, 200));
            await mockAuthServer.broadcast(
                "public:mau",
                "mau-event",
                JSON.stringify({ ok: true }),
            );
            await received;
            expect(hintCalls()).toHaveLength(0);
        });

        test("custom auth endpoint: renewal user to no clientId is rejected with 40169 and the hint is logged once", async () => {
            if (skipped()) return;
            mockAuthServer.clientId = "user1";
            echo = connectEchoWithCustomEndpoint();
            await connected(echo);
            await waitForExpect(() =>
                expect(echo?.connector.ably.auth.clientId).toBe("user1"),
            );
            const client = echo.connector.ably;

            mockAuthServer.clientId = null; // the custom endpoint signs no clientId: MAU rejects the anonymous reconnect
            await waitForExpect(
                () => expect(client.connection.state).toBe("failed"),
                40000,
                250,
            );
            dumpHintDiagnostics(hintCalls());
            expect(hintCalls()).toHaveLength(1);
            expectNoClientIdRejection(client.connection.errorReason?.code);
            expect(String(hintCalls()[0][0])).toContain(
                "laravel-broadcaster v2",
            );
        });
    });
});
