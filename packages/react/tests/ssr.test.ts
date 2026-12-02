// @vitest-environment node
/**
 * fork: the React counterpart of the Vue and Svelte server-render guards: server-side rendering with react-dom/server, in Node without
 * a DOM, as Inertia's SSR does in the Laravel starter kits. The hooks must not create an Echo instance (so no Ably
 * connection) nor subscribe, whether or not Echo is configured. tests/ssr-hydration.test.ts covers the client side.
 */
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vite-plus/test";

const { echoInstances } = vi.hoisted(() => ({
    echoInstances: [] as any[],
}));

vi.mock("@ably/laravel-echo", () => {
    const channel = () => ({
        listen: vi.fn(),
        stopListening: vi.fn(),
        notification: vi.fn(),
        stopListeningForNotification: vi.fn(),
    });

    const Echo = vi.fn(function (options: Record<string, unknown>) {
        const instance = {
            options,
            private: vi.fn(() => channel()),
            channel: vi.fn(() => channel()),
            join: vi.fn(() => channel()),
            leave: vi.fn(),
            leaveChannel: vi.fn(),
            leaveAllChannels: vi.fn(),
            connectionStatus: vi.fn(() => "connected"),
            socketId: vi.fn(() => "socket"),
            onConnectionChange: vi.fn(() => () => {}),
        };

        echoInstances.push(instance);

        return instance;
    });

    return { default: Echo };
});

const getModule = async () => import("../src/index");

/**
 * Renders every hook on the server; the markup records what they returned.
 */
const renderOnServer = (module: Awaited<ReturnType<typeof getModule>>) => {
    const App = () => {
        const status = module.useConnectionStatus();
        const socketId = module.useSocketId();
        const orders = module.useEcho("orders", "OrderShipped", () => {});
        const publicOrders = module.useEchoPublic("orders", "E", () => {});
        const room = module.useEchoPresence("room", "E", () => {});
        const notifications = module.useEchoNotification("App.User.1");
        const model = module.useEchoModel("App.Models.User", 1, [
            "UserUpdated",
        ]);
        const channel = module.useChannel("chat");
        const presence = module.usePresenceChannel("lobby");
        const publicChannel = module.usePublicChannel("news");

        const channels = [
            orders,
            publicOrders,
            room,
            notifications,
            model,
            channel,
            presence,
            publicChannel,
        ].map((hook) => hook.channel());

        return createElement(
            "div",
            null,
            `${status}|${socketId ?? "none"}|${channels.every((c) => c === null)}`,
        );
    };

    return renderToString(createElement(App));
};

describe("server-side rendering", () => {
    beforeEach(() => {
        vi.resetModules();
        echoInstances.length = 0;
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.doUnmock("react");
    });

    it("runs without a window global", () => {
        expect(typeof window).toBe("undefined");
    });

    it("renders without configureEcho() and without throwing", async () => {
        const module = await getModule();

        expect(module.echoIsConfigured()).toBe(false);
        expect(renderOnServer(module)).toBe(
            "<div>disconnected|none|true</div>",
        );
        expect(echoInstances).toHaveLength(0);
    });

    it("creates no Echo instance and subscribes to nothing when Echo is configured", async () => {
        const module = await getModule();
        const Echo = (await import("@ably/laravel-echo")).default;

        module.configureEcho({});

        expect(renderOnServer(module)).toBe(
            "<div>disconnected|none|true</div>",
        );
        // no instance means no connector, so no Ably connection is opened during the server render
        expect(Echo).not.toHaveBeenCalled();
        expect(echoInstances).toHaveLength(0);
    });

    it("also skips Echo on React 16.8/17, which have no useSyncExternalStore, by the missing window", async () => {
        vi.doMock("react", async (importOriginal) => ({
            ...(await importOriginal<typeof import("react")>()),
            useSyncExternalStore: undefined,
        }));

        const module = await getModule();
        const Echo = (await import("@ably/laravel-echo")).default;

        module.configureEcho({});

        expect(renderOnServer(module)).toBe(
            "<div>disconnected|none|true</div>",
        );
        expect(Echo).not.toHaveBeenCalled();
    });
});
