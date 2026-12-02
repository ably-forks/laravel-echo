/**
 * E6: bundle the built ESM entry with webpack 5.83.1. Requires `pnpm run build` first (bundles project). webpack runs
 * in-process on local files (no network) and writes to a temporary directory.
 *
 * A minified dist/echo.js named the `@ably/pubsub-device` namespace import and two named class expressions the same
 * (`import * as e`, `class e`). webpack 5.75.0 to 5.83.1 do not scope class-expression names, so they read
 * `e.LIB_VERSION` etc. as uses of the import and fail with "export '…' (imported as 'e') was not found"; 5.84.1 and
 * later pass. The Laravel Mix 6 demo app locks 5.75.0. This test pins 5.83.1, the newest version found with the bug,
 * because 5.75.0 has a critical advisory (GHSA-hc6q-2mpp-qw7j, fixed in 5.76.0); the advisories 5.83.1 still has are
 * ignored in pnpm-workspace.yaml. The ESM/CJS builds are now unminified (vite.config.ts), so this test fails on a minified build
 * and passes on the shipped one. tests/bundles/import-bindings.test.ts checks the same hazard without webpack.
 */
import * as fs from "fs";
import { createRequire } from "module";
import * as os from "os";
import * as path from "path";
import { fileURLToPath } from "url";
import * as vm from "vm";
import { afterAll, describe, expect, test } from "vite-plus/test";

const require = createRequire(import.meta.url);
const webpack = require("webpack");
const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
);
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "echo-webpack-"));

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

const bundle = (): Promise<any> =>
    new Promise((resolve, reject) =>
        webpack(
            {
                mode: "production",
                context: root,
                // by package name, so webpack resolves dist/echo.js through package.json "exports" (import condition),
                // as an app does
                entry: "@ably/laravel-echo",
                output: {
                    path: outDir,
                    filename: "app.js",
                    library: { name: "EchoBundle", type: "var" },
                },
                // no resolve.fallback needed: webpack picks @ably/pubsub-device's browser build ("import" condition),
                // which needs no Node polyfills (the demo app's `http: false, https: false` is not needed either)
                // the failure is at parse time; skipping terser keeps the test fast
                optimization: { minimize: false },
                devtool: false,
                infrastructureLogging: { level: "error" },
            },
            (err: Error | null, stats: any) =>
                err ? reject(err) : resolve(stats),
        ),
    );

describe("webpack 5.83 bundles dist/echo.js (E6)", () => {
    test("it is webpack 5.83.1", () => {
        expect(webpack.version).toBe("5.83.1");
    });

    test("no errors, and the bundle exports the Echo class", async () => {
        const stats = await bundle();
        const { errors } = stats.toJson({ all: false, errors: true });
        expect(errors.map((e: any) => e.message.split("\n")[0])).toEqual([]);

        const noop = () => undefined;
        const sandbox: vm.Context = {
            console: { log: noop, warn: noop, error: noop, info: noop },
            setTimeout,
            clearTimeout,
            setInterval,
            clearInterval,
            navigator: { userAgent: "vitest" },
            location: { protocol: "https:", href: "https://app.test/" },
            TextEncoder,
            TextDecoder,
            URL,
            crypto: globalThis.crypto,
            fetch: globalThis.fetch,
            AbortController,
            atob,
            btoa,
            addEventListener: noop,
            removeEventListener: noop,
            document: { cookie: "", querySelector: () => null },
            WebSocket: function () {
                this.close = noop;
            },
        };
        sandbox.window = sandbox.self = sandbox.globalThis = sandbox;
        const ctx = vm.createContext(sandbox);
        vm.runInContext(
            fs.readFileSync(path.join(outDir, "app.js"), "utf8"),
            ctx,
        );
        expect(vm.runInContext("typeof EchoBundle.default", ctx)).toBe(
            "function",
        );
        const echo = vm.runInContext(
            `new EchoBundle.default({ broadcaster: 'ably', withoutInterceptors: true, autoConnect: false,
                requestTokenFn: async () => ({ token: 'x.e30.y' }) })`,
            ctx,
        );
        expect(echo.connector.ably.connection.state).toBe("initialized");
    }, 60_000);
});
