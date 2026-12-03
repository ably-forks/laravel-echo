/**
 * fork: the React counterpart of the Vue and Svelte server-render guards: the client side of server-side rendering, in the browser
 * (jsdom). The hooks detect the server render by React itself (useSyncExternalStore's server snapshot), not by a
 * missing `window`: renderToString creates no Echo instance here although `window` exists. Hydration then matches
 * the server markup (no hydration error), subscribes exactly once and reports the real status and socket ID after
 * mount. A plain client render keeps upstream's behaviour. tests/ssr.test.ts renders in Node without a DOM.
 */
import { act, createElement } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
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
            socketId: vi.fn(() => "socket-1"),
            onConnectionChange: vi.fn(() => () => {}),
        };

        echoInstances.push(instance);

        return instance;
    });

    return { default: Echo };
});

const getModule = async () => import("../src/index");

const makeApp = (module: Awaited<ReturnType<typeof getModule>>) => () => {
    const status = module.useConnectionStatus();
    const socketId = module.useSocketId();

    module.useEcho("orders", "OrderShipped", () => {});
    module.useEchoNotification("App.User.1");

    return createElement("div", null, `${status}|${socketId ?? "none"}`);
};

describe("hydrating server-rendered markup", () => {
    beforeEach(() => {
        vi.resetModules();
        echoInstances.length = 0;
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.restoreAllMocks();
        vi.doUnmock("react");
    });

    it("renders no Echo on the server, hydrates without a mismatch and subscribes exactly once", async () => {
        const module = await getModule();
        const App = makeApp(module);

        module.configureEcho({});

        expect(typeof window).toBe("object");

        const html = renderToString(createElement(App));

        expect(html).toBe("<div>disconnected|none</div>");
        expect(echoInstances).toHaveLength(0);

        const container = document.createElement("div");
        container.innerHTML = html;
        document.body.appendChild(container);

        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        const recoverableErrors: unknown[] = [];

        await act(async () => {
            hydrateRoot(container, createElement(App), {
                onRecoverableError: (error) => recoverableErrors.push(error),
            });
        });

        // the first client render matched the server markup: no hydration mismatch
        expect(recoverableErrors).toEqual([]);
        expect(consoleError).not.toHaveBeenCalled();

        expect(echoInstances).toHaveLength(1);

        const [instance] = echoInstances;

        expect(instance.private).toHaveBeenCalledTimes(2);
        expect(instance.private).toHaveBeenCalledWith("orders");
        expect(instance.private).toHaveBeenCalledWith("App.User.1");
        expect(
            instance.private.mock.results[0].value.listen,
        ).toHaveBeenCalledTimes(1);
        expect(
            instance.private.mock.results[1].value.notification,
        ).toHaveBeenCalledTimes(1);
        // after mount, the real status and socket ID replace the server's neutral values
        expect(container.innerHTML).toBe("<div>connected|socket-1</div>");

        container.remove();
    });

    it("keeps upstream's behaviour in a plain client render: Echo is read during the first render", async () => {
        const module = await getModule();
        const App = makeApp(module);

        module.configureEcho({});

        const container = document.createElement("div");
        document.body.appendChild(container);

        let firstRender: string | null = null;
        const Probe = () => {
            const status = module.useConnectionStatus();
            const socketId = module.useSocketId();

            firstRender ??= `${status}|${socketId ?? "none"}`;

            return null;
        };

        await act(async () => {
            createRoot(container).render(
                createElement(
                    "div",
                    null,
                    createElement(App),
                    createElement(Probe),
                ),
            );
        });

        // the initial state comes from Echo in the first render, as upstream's useState initialisers do
        expect(firstRender).toBe("connected|socket-1");
        expect(echoInstances).toHaveLength(1);
        // useSocketId reads the socket ID once per hook in render, and not again on mount (upstream)
        expect(echoInstances[0].socketId).toHaveBeenCalledTimes(2);

        container.remove();
    });

    it("on React 16.8/17 (no useSyncExternalStore) only a missing window marks the server, so a DOM renderToString reads Echo", async () => {
        vi.doMock("react", async (importOriginal) => ({
            ...(await importOriginal<typeof import("react")>()),
            useSyncExternalStore: undefined,
        }));

        const module = await getModule();

        module.configureEcho({});

        // the fallback takes the window branch: with a window, the render counts as a client render
        expect(renderToString(createElement(makeApp(module)))).toBe(
            "<div>connected|socket-1</div>",
        );
        expect(echoInstances).toHaveLength(1);
    });
});
