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
import { setup, tearDown } from "./setup/sandbox";
import Echo from "../../src/echo";
import { MockAuthServer } from "./setup/mock-auth-server";
import { AblyPresenceChannel } from "../../src/channel";
import safeAssert, {
    closeConnection,
    createAblyLogTail,
    presenceMember,
    recordErrors,
    waitWithDiagnostics,
    watchPresence,
} from "./setup/utils";
import type { PresenceMessage } from "../../src/types/ably";

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 });

let channelCounter = 0;
// Unique per test and per run: a previous test's connection may still be a member of a shared channel for a moment.
const uniqueChannel = (label: string) =>
    `${label}-${Date.now()}-${++channelCounter}`;

// The second member of the joining/here/leaving tests: another user, in another browser.
const OTHER = { id: "other@github.com", name: "other" };

describe("AblyPresenceChannel", () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let otherAuthServer: MockAuthServer;
    let echo: Echo<"ably">;
    let others: Echo<"ably">[] = [];
    // Diagnostics only: the Ably log tail and presence state reported when a presence wait times out.
    let logTail: ReturnType<typeof createAblyLogTail>;

    beforeAll(async () => {
        testApp = await setup();
        const apiKey: string = testApp.keys[0].keyStr;
        mockAuthServer = new MockAuthServer(apiKey);
        otherAuthServer = new MockAuthServer(apiKey);
        otherAuthServer.clientId = OTHER.id;
        otherAuthServer.userInfo = { ...OTHER };
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    beforeEach(() => {
        others = [];
        logTail = createAblyLogTail();
        echo = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: mockAuthServer.getSignedToken,
            ...logTail.clientOptions,
        });
    });

    afterEach(async () => {
        await Promise.all([echo, ...others].map(closeConnection));
    });

    /**
     * joining(), here() and leaving() report other members, as upstream's Pusher connector does for its own joins and
     * leaves too. A client's own enter is not a reliable event here: the server can fold it into the presence sync as
     * `present`, and ably-js then drops the ENTER. So these tests wait until this client is attached and its
     * own membership has synced, then join the channel from a second client as another member, OTHER.
     */
    const joinAsOther = async (
        channelName: string,
        presenceChannel: AblyPresenceChannel,
        subscribed: Promise<unknown>,
    ) => {
        await subscribed;
        await presenceMember(
            presenceChannel.channel,
            mockAuthServer.userInfo.id,
        );
        const other = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: otherAuthServer.getSignedToken,
        });
        others.push(other);
        return other.join(channelName) as AblyPresenceChannel;
    };

    test("channel subscription", ({ task }) => {
        const presenceChannel = echo.join(
            uniqueChannel("subscription"),
        ) as AblyPresenceChannel;
        const watch = watchPresence(presenceChannel);
        const errors = recordErrors(presenceChannel);
        return waitWithDiagnostics(
            new Promise<void>((resolve, reject) => {
                presenceChannel.subscribed(() => {
                    presenceChannel.unregisterSubscribed();
                    safeAssert(
                        () => expect(errors).toEqual([]),
                        { resolve, reject },
                        true,
                    );
                });
            }),
            "the presence channel to be subscribed",
            task,
            echo,
            presenceChannel,
            { ...watch, logTail: logTail.lines },
        );
    });

    test("channel member list change", ({ task }) => {
        const channelName = uniqueChannel("list");
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) =>
            presenceChannel.subscribed(resolve),
        );
        const watch = watchPresence(presenceChannel);
        return waitWithDiagnostics(
            new Promise<void>((resolve, reject) => {
                presenceChannel.here(
                    (
                        members: Array<{ id: string; name: string }>,
                        err: unknown,
                    ) => {
                        // the list once OTHER has joined (here() may also fire for this client's own enter)
                        if (!err && !members.some((m) => m.id === OTHER.id)) {
                            return;
                        }
                        const other = members.find((m) => m.id === OTHER.id);
                        safeAssert(
                            () => {
                                expect(err).toBeFalsy();
                                expect(members).toHaveLength(2);
                                expect(other?.id).toBe("other@github.com");
                                expect(other?.name).toBe("other");
                                expect(other).toStrictEqual({
                                    id: "other@github.com",
                                    name: "other",
                                });
                                expect(members).toContainEqual({
                                    id: "sacOO7@github.com",
                                    name: "sacOO7",
                                });
                            },
                            { resolve, reject },
                            true,
                        );
                    },
                );
                joinAsOther(channelName, presenceChannel, subscribed).catch(
                    reject,
                );
            }),
            "here() with the member list",
            task,
            echo,
            presenceChannel,
            { ...watch, logTail: logTail.lines },
        );
    });

    test("member joined", ({ task }) => {
        const channelName = uniqueChannel("joined");
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) =>
            presenceChannel.subscribed(resolve),
        );
        const watch = watchPresence(presenceChannel);
        return waitWithDiagnostics(
            new Promise<void>((resolve, reject) => {
                presenceChannel.joining(
                    (
                        memberData: unknown,
                        memberMetaData: Omit<PresenceMessage, "data">,
                    ) => {
                        if (
                            memberMetaData.clientId ===
                            mockAuthServer.userInfo.id
                        ) {
                            return; // this client's own enter, if it is reported
                        }
                        safeAssert(
                            () => {
                                expect(memberData).toStrictEqual({
                                    id: "other@github.com",
                                    name: "other",
                                });
                                expect(memberMetaData.clientId).toBe(
                                    "other@github.com",
                                );
                            },
                            { resolve, reject },
                            true,
                        );
                    },
                );
                joinAsOther(channelName, presenceChannel, subscribed).catch(
                    reject,
                );
            }),
            "the joining event",
            task,
            echo,
            presenceChannel,
            { ...watch, logTail: logTail.lines },
        );
    });

    test("member left", ({ task }) => {
        const channelName = uniqueChannel("left");
        const presenceChannel = echo.join(channelName) as AblyPresenceChannel;
        const subscribed = new Promise((resolve) =>
            presenceChannel.subscribed(resolve),
        );
        const watch = watchPresence(presenceChannel);
        return waitWithDiagnostics(
            new Promise<void>((resolve, reject) => {
                presenceChannel.leaving(
                    (
                        memberData: unknown,
                        memberMetaData: Omit<PresenceMessage, "data">,
                    ) => {
                        if (
                            memberMetaData.clientId ===
                            mockAuthServer.userInfo.id
                        ) {
                            return; // only OTHER leaves in this test
                        }
                        safeAssert(
                            () => {
                                expect(memberData).toStrictEqual({
                                    name: "other leaving the channel",
                                });
                                expect(memberMetaData.clientId).toBe(
                                    "other@github.com",
                                );
                            },
                            { resolve, reject },
                            true,
                        );
                    },
                );
                const otherChannel = joinAsOther(
                    channelName,
                    presenceChannel,
                    subscribed,
                );
                otherChannel.catch(reject);
                // OTHER leaves (once) when this client has seen it join
                let left = false;
                presenceChannel.joining(
                    (
                        _memberData: unknown,
                        memberMetaData: Omit<PresenceMessage, "data">,
                    ) => {
                        if (memberMetaData.clientId === OTHER.id && !left) {
                            left = true;
                            void otherChannel.then((channel) =>
                                channel.leave({
                                    name: "other leaving the channel",
                                }),
                            );
                        }
                    },
                );
            }),
            "the leaving event",
            task,
            echo,
            presenceChannel,
            { ...watch, logTail: logTail.lines },
        );
    });
});
