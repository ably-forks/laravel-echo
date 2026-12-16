// @vitest-environment node
/**
 * Server rendering (fork): the runes ship compiled for the client, so during svelte/server's render() they
 * must neither create Echo (no Ably connection), nor subscribe, nor run $effect (effect_orphan), nor touch window.
 */
import { render } from "svelte/server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { compileFixture } from "./ssr-fixture";

vi.mock("@ably/laravel-echo", () => ({
    default: vi.fn(function () {
        throw new Error("Echo must not be created during server rendering");
    }),
}));

describe("server rendering", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();
    });

    it("renders every rune without configureEcho()", async () => {
        expect(typeof window).toBe("undefined");

        const { default: Fixture } = await compileFixture("server");
        const { body } = render(Fixture);

        expect(body).toContain(`<p id="status">disconnected</p>`);
        expect(body).toContain(`<p id="socket">no-socket</p>`);
        expect(body).toContain(`<p id="channel">channel-hook</p>`);

        const Echo = (await import("@ably/laravel-echo")).default;

        expect(Echo).not.toHaveBeenCalled();
        expect("window" in globalThis).toBe(false);
    });

    it("makes the returned controls no-ops during server rendering", async () => {
        const { configureEcho } = await import("../src");

        configureEcho({ broadcaster: "ably" });

        const { default: Fixture } = await compileFixture("server");
        let body = "";

        // listen(), stopListening(), leaveChannel() and leave() of useEcho, useEchoNotification and useChannel
        expect(() => {
            body = render(Fixture, { props: { manual: true } }).body;
        }).not.toThrow();

        expect(body).toContain(`<p id="manual">controls called</p>`);
        expect(body).toContain(`<p id="status">disconnected</p>`);

        const Echo = (await import("@ably/laravel-echo")).default;

        expect(Echo).not.toHaveBeenCalled();
        expect("window" in globalThis).toBe(false);
    });

    it("throws a clear error when channel() is called during server rendering", async () => {
        const { configureEcho } = await import("../src");

        configureEcho({ broadcaster: "ably" });

        const { default: Fixture } = await compileFixture("server");

        let error: unknown;

        try {
            // the markup is produced when `body` is read
            void render(Fixture, { props: { readChannel: true } }).body;
        } catch (caught) {
            error = caught;
        }

        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toMatch(
            /^channel\(\) is not available during server-side rendering \(channel "orders"\)\. .*onMount, \$effect or an event handler\./,
        );

        const Echo = (await import("@ably/laravel-echo")).default;

        expect(Echo).not.toHaveBeenCalled();
    });

    it("does not create Echo when configureEcho() ran on the server", async () => {
        const { configureEcho, echoIsConfigured } = await import("../src");

        configureEcho({ broadcaster: "ably" });
        expect(echoIsConfigured()).toBe(true);

        const { default: Fixture } = await compileFixture("server");
        const { body } = render(Fixture);

        expect(body).toContain(`<p id="status">disconnected</p>`);
        expect(body).toContain(`<p id="socket">no-socket</p>`);
        expect(body).toContain(`<p id="channel">channel-hook</p>`);

        const Echo = (await import("@ably/laravel-echo")).default;

        expect(Echo).not.toHaveBeenCalled();
        expect("window" in globalThis).toBe(false);
    });
});
