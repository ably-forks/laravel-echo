import { describe, test, expect, beforeAll, afterAll } from "vite-plus/test";
/**
 * Asserts the real Ably-Agent header (not device internals or the private httpRequester): it must carry
 * laravel-echo/<version> and the ably-pubsub-device declaration that drives MAU billing. Also guards that LIB_VERSION is set.
 */
import { readFileSync } from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import Echo from "../../src/echo";
import { AblyConnector } from "../../src/connector/ably-connector";

const pkg = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

describe("Ably-Agent header", () => {
    let server: http.Server;
    let port: number;
    const seen: Array<{
        url: string | undefined;
        headers: http.IncomingHttpHeaders;
    }> = [];

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            seen.push({ url: req.url, headers: req.headers });
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify([Date.now()]));
        });
        await new Promise<void>((resolve) =>
            server.listen(0, "127.0.0.1", resolve),
        );
        port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
        await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    test("options.agents carries laravel-echo, and the wire header carries laravel-echo/<ver> and ably-pubsub-device", async () => {
        const echo = new Echo({
            broadcaster: "ably",
            endpoint: "localhost",
            port,
            tls: false,
            autoConnect: false,
            requestTokenFn: async () => ({ token: "x" }),
        });
        // ClientOptions are not on the public PubSubClient type; the SDK keeps them on the instance
        expect(
            (
                echo.connector.ably as unknown as {
                    options: { agents?: Record<string, string> };
                }
            ).options.agents,
        ).toMatchObject({ "laravel-echo": AblyConnector.LIB_VERSION });
        await echo.connector.ably.time();
        const agent = String(seen[seen.length - 1].headers["ably-agent"]);
        expect(agent).toContain(`laravel-echo/${AblyConnector.LIB_VERSION}`);
        expect(agent).toMatch(/(^| )ably-pubsub-device( |$)/);
        echo.disconnect();
    });

    test("guard: LIB_VERSION equals package.json version", () => {
        expect(AblyConnector.LIB_VERSION).toBe(pkg.version);
    });
});
