// @vitest-environment node
/**
 * A client without `window` and outside the DOM (a custom renderer, as NativeScript-Vue uses) subscribes
 * through the composables as upstream's do.
 */
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vite-plus/test";
import { createRenderer, defineComponent, h } from "vue";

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

describe("custom renderer without a window", () => {
    beforeEach(() => {
        vi.resetModules();
        echoInstances.length = 0;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it("subscribes as upstream", async () => {
        const module = await getModule();

        module.configureEcho({});

        // a minimal custom renderer, as non-DOM Vue runtimes (NativeScript-Vue and the like) provide
        type Node = { children: Node[]; text?: string };
        const { createApp } = createRenderer<Node, Node>({
            createElement: () => ({ children: [] }),
            createText: (text) => ({ children: [], text }),
            createComment: (text) => ({ children: [], text }),
            setText: (node, text) => {
                node.text = text;
            },
            setElementText: (node, text) => {
                node.text = text;
            },
            insert: (child, parent) => {
                parent.children.push(child);
            },
            remove: () => {},
            parentNode: () => null,
            nextSibling: () => null,
            patchProp: () => {},
        });

        let status!: { value: string };
        let socketId!: { value: string | undefined };

        const App = defineComponent({
            setup() {
                status = module.useConnectionStatus();
                socketId = module.useSocketId();
                module.useEcho("orders", "OrderShipped", () => {});
                module.useChannel("chat");
                module.useEchoNotification("App.User.1");

                return () => h("div");
            },
        });

        createApp(App).mount({ children: [] });

        expect(typeof window).toBe("undefined");
        expect(echoInstances).toHaveLength(1);

        const [instance] = echoInstances;

        expect(instance.private).toHaveBeenCalledWith("orders");
        expect(instance.private).toHaveBeenCalledWith("chat");
        expect(instance.private).toHaveBeenCalledWith("App.User.1");
        expect(
            instance.private.mock.results[0].value.listen,
        ).toHaveBeenCalledWith("OrderShipped", expect.any(Function));
        expect(
            instance.private.mock.results[2].value.notification,
        ).toHaveBeenCalledTimes(1);
        expect(instance.onConnectionChange).toHaveBeenCalledTimes(2);
        expect(status.value).toBe("connected");
        expect(socketId.value).toBe("socket");
    });
});
