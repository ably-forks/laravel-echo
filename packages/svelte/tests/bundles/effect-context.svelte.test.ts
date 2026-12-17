/// <reference types="node" />
/**
 * The effect context in the built package: run after `pnpm run build`. A client runtime without `window`
 * subscribes as upstream, and a rune called outside any effect throws `effect_orphan`, as upstream. Checked against
 * dist/index.js (with the real core and the Svelte client runtime it imports) and against the IIFE.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = (file: string) => join(packageDir, "dist", file);

type Built = typeof import("../../src/index");

const loadEsm = async (): Promise<Built> => {
    vi.resetModules();

    return (await import(
        /* @vite-ignore */ pathToFileURL(dist("index.js")).href
    )) as Built;
};

describe("built ESM: effect context", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("subscribes in a client runtime without window, as upstream", async () => {
        expect(typeof window).toBe("undefined");

        const built = await loadEsm();

        built.configureEcho({ broadcaster: "null" });

        let hook!: { channel: () => unknown };
        let status!: () => string;
        let socketId!: () => string | undefined;

        const cleanup = $effect.root(() => {
            hook = built.useEcho("orders", ".OrderShipped", () => {});
            status = built.useConnectionStatus();
            socketId = built.useSocketId();
        });

        expect(hook.channel()).not.toBeNull();
        expect(status()).toBe("connected");
        expect(socketId()).toBe("fake-socket-id");

        cleanup();
    });

    it("throws effect_orphan outside any effect, as upstream", async () => {
        vi.stubGlobal("window", {});

        const built = await loadEsm();

        built.configureEcho({ broadcaster: "null" });

        expect(() => built.useConnectionStatus()).toThrow(/effect_orphan/);
    });
});

describe("IIFE: effect context", () => {
    const requireFromPackage = createRequire(join(packageDir, "package.json"));

    const load = () => {
        const noop = () => undefined;
        const sandbox: Record<string, unknown> = {
            console: { log: noop, warn: noop, error: noop, info: noop },
            setTimeout,
            clearTimeout,
            setInterval,
            clearInterval,
            queueMicrotask,
            navigator: { userAgent: "vitest" },
            location: { protocol: "https:", href: "https://app.test/" },
            TextEncoder,
            TextDecoder,
            URL,
            crypto: globalThis.crypto,
            AbortController,
            atob,
            btoa,
            addEventListener: noop,
            removeEventListener: noop,
            document: { cookie: "", querySelector: () => null },
        };

        sandbox.window = sandbox;
        sandbox.self = sandbox;
        sandbox.globalThis = sandbox;

        const ctx = vm.createContext(sandbox);

        vm.runInContext(
            readFileSync(
                requireFromPackage.resolve("@ably/laravel-echo/iife"),
                "utf8",
            ),
            ctx,
        );
        vm.runInContext(readFileSync(dist("echo-svelte.iife.js"), "utf8"), ctx);
        vm.runInContext(
            `EchoSvelte.configureEcho({ broadcaster: "null", withoutInterceptors: true })`,
            ctx,
        );

        return ctx;
    };

    it("throws effect_orphan outside any effect, as upstream", () => {
        const ctx = load();

        expect(() =>
            vm.runInContext("EchoSvelte.useConnectionStatus()", ctx),
        ).toThrow(/effect_orphan/);
    });
});
