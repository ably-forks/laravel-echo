import {
    describe,
    test,
    expect,
    beforeEach,
    afterEach,
    beforeAll,
    afterAll,
} from "vite-plus/test";
/**
 * Leave a channel and join the same name again straight away (a page unmount followed by a remount, a "leave room"
 * followed by "join room"). The Ably channel object is shared and may still be detaching when the rejoin attaches it.
 * Live sandbox; a sandbox app per suite, no keys needed.
 */
import { setup, tearDown } from "./setup/sandbox";
import Echo from "../../src/echo";
import { MockAuthServer } from "./setup/mock-auth-server";
import { closeConnection } from "./setup/utils";

let channelCounter = 0;
const uniqueChannel = (label: string) =>
    `${label}-${Date.now()}-${++channelCounter}`;

const within = <T>(promise: Promise<T>, what: string, ms = 10_000) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error(`${what}: not within ${ms} ms`)),
            ms,
        );
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("leave, then join the same channel again (live)", () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let echo: Echo<"ably">;

    beforeAll(async () => {
        testApp = await setup();
        mockAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    beforeEach(() => {
        echo = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: mockAuthServer.getSignedToken,
        });
    });

    afterEach(() => closeConnection(echo));

    const join = {
        public: (name: string) => echo.channel(name),
        private: (name: string) => echo.private(name),
        presence: (name: string) => echo.join(name),
    };

    test.each(["public", "private", "presence"] as const)(
        "%s: the rejoin after an immediate leave fires subscribed once, reports no error and receives a later message once",
        async (visibility) => {
            const name = uniqueChannel(`rejoin-${visibility}`);
            const first = join[visibility](name);
            await within(
                new Promise((resolve) => first.subscribed(resolve)),
                `${visibility}:${name} first attach`,
            );

            echo.leaveChannel(name, visibility);
            const second = join[visibility](name); // no wait: the Ably channel may still be detaching

            const subscribed: unknown[] = [];
            const errors: unknown[] = [];
            second
                .subscribed(() => subscribed.push(1))
                .error((e: unknown) => errors.push(e));
            const received: unknown[] = [];
            second.listen(".later", (data: unknown) => received.push(data));

            await within(
                new Promise<void>((resolve, reject) => {
                    const poll = setInterval(() => {
                        if (subscribed.length > 0) {
                            clearInterval(poll);
                            resolve();
                        } else if (errors.length > 0) {
                            clearInterval(poll);
                            reject(
                                new Error(
                                    `rejoin reported an error: ${JSON.stringify(errors[0], Object.getOwnPropertyNames(errors[0] as object))}`,
                                ),
                            );
                        }
                    }, 20);
                }),
                `${visibility}:${name} rejoin attach`,
            );

            await mockAuthServer.broadcast(
                `${visibility}:${name}`,
                "later",
                "hello",
            );
            await within(
                new Promise<void>((resolve) => {
                    const poll = setInterval(() => {
                        if (received.length > 0) {
                            clearInterval(poll);
                            resolve();
                        }
                    }, 20);
                }),
                `${visibility}:${name} message after the rejoin`,
            );
            await sleep(300); // a duplicate delivery or a late second subscribed would show up here
            expect(subscribed).toHaveLength(1);
            expect(errors).toEqual([]);
            expect(received).toEqual(["hello"]);
        },
    );
});
