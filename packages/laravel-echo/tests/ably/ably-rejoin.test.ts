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
import { closeConnection, presenceMember } from "./setup/utils";
import type { AblyPresenceChannel } from "../../src/channel";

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

// The second member of the presence tests: another user, in another browser.
const OTHER = { id: "other@github.com", name: "other" };

/** Resolves once `condition` holds; rejects at once when `failed` returns a reason. */
const until = (
    condition: () => boolean,
    what: string,
    failed: () => string | undefined = () => undefined,
) =>
    within(
        new Promise<void>((resolve, reject) => {
            const poll = setInterval(() => {
                const reason = failed();
                if (reason) {
                    clearInterval(poll);
                    reject(new Error(`${what}: ${reason}`));
                } else if (condition()) {
                    clearInterval(poll);
                    resolve();
                }
            }, 20);
        }),
        what,
    );

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("leave, then join the same channel again (live)", () => {
    let testApp: any;
    let mockAuthServer: MockAuthServer;
    let echo: Echo<"ably">;
    let otherAuthServer: MockAuthServer;
    let observers: Echo<"ably">[] = [];

    beforeAll(async () => {
        testApp = await setup();
        mockAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
        otherAuthServer = new MockAuthServer(testApp.keys[0].keyStr);
        otherAuthServer.clientId = OTHER.id;
        otherAuthServer.userInfo = { ...OTHER };
    });

    afterAll(async () => {
        return await tearDown(testApp);
    });

    beforeEach(() => {
        observers = [];
        echo = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: mockAuthServer.getSignedToken,
        });
    });

    afterEach(async () => {
        await Promise.all([echo, ...observers].map(closeConnection));
    });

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

    /** What a channel reports after it is joined: subscribed calls, errors and the messages of ".later". */
    const track = (channel: any) => {
        const seen = {
            subscribed: [] as unknown[],
            errors: [] as unknown[],
            received: [] as unknown[],
        };
        channel
            .subscribed(() => seen.subscribed.push(1))
            .error((e: unknown) => seen.errors.push(e));
        channel.listen(".later", (data: unknown) => seen.received.push(data));
        return seen;
    };

    const describeFirstError = (errors: unknown[]) =>
        `reported an error: ${JSON.stringify(errors[0], Object.getOwnPropertyNames(errors[0] as object))}`;

    const waitSubscribed = (label: string, seen: ReturnType<typeof track>) =>
        until(
            () => seen.subscribed.length > 0,
            `${label} attach`,
            () =>
                seen.errors.length > 0
                    ? describeFirstError(seen.errors)
                    : undefined,
        );

    /** A broadcast to the channel arrives exactly once, and nothing else was reported meanwhile. */
    const expectLaterMessage = async (
        label: string,
        fullName: string,
        seen: ReturnType<typeof track>,
    ) => {
        await mockAuthServer.broadcast(fullName, "later", "hello");
        await until(() => seen.received.length > 0, `${label} message`);
        await sleep(300); // a duplicate delivery or a late second subscribed would show up here
        expect(seen.subscribed).toHaveLength(1);
        expect(seen.errors).toEqual([]);
        expect(seen.received).toEqual(["hello"]);
    };

    const visibilities = ["public", "private", "presence"] as const;

    test("leaveAllChannels() followed at once by joining all three channels of the name again", async () => {
        const name = uniqueChannel("rejoin-all");
        const firsts = visibilities.map((v) => join[v](name));
        await within(
            Promise.all(
                firsts.map(
                    (c) => new Promise((resolve) => c.subscribed(resolve)),
                ),
            ),
            `${name} first attach`,
        );

        echo.leaveAllChannels();
        const seen = visibilities.map((v) => track(join[v](name)));

        await Promise.all(
            seen.map((s, i) => waitSubscribed(visibilities[i], s)),
        );
        for (const [i, v] of visibilities.entries()) {
            const channel: any =
                echo.connector.channels[`${v}:${name}`].channel;
            expect(channel.state).toBe("attached");
            await expectLaterMessage(v, `${v}:${name}`, seen[i]);
        }
    });

    test("presence: another member sees the first client leave and join again once each", async () => {
        const name = uniqueChannel("rejoin-observed");
        const first = echo.join(name) as AblyPresenceChannel;
        await within(
            new Promise((resolve) => first.subscribed(resolve)),
            "first attach",
        );
        await presenceMember(first.channel, mockAuthServer.userInfo.id);

        const observer = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: otherAuthServer.getSignedToken,
        });
        observers.push(observer);
        const observed = observer.join(name) as AblyPresenceChannel;
        const events: string[] = [];
        observed
            .joining((_: unknown, meta: { clientId: string }) =>
                events.push(`join ${meta.clientId}`),
            )
            .leaving((_: unknown, meta: { clientId: string }) =>
                events.push(`leave ${meta.clientId}`),
            );
        await within(
            new Promise((resolve) => observed.subscribed(resolve)),
            "observer attach",
        );
        await presenceMember(observed.channel, mockAuthServer.userInfo.id);

        echo.leaveChannel(name, "presence");
        const second = echo.join(name) as AblyPresenceChannel;
        const seen = track(second);
        await waitSubscribed("rejoin", seen);
        await until(
            () => events.includes(`join ${mockAuthServer.userInfo.id}`),
            "the observer to see the first client join again",
        );
        await expectLaterMessage("rejoin", `presence:${name}`, seen);

        const own = mockAuthServer.userInfo.id;
        expect(events.filter((e) => e.endsWith(own))).toEqual([
            `leave ${own}`,
            `join ${own}`,
        ]);
        const members = await second.channel.presence.get();
        expect(members.map((m) => m.clientId).sort()).toEqual(
            [own, OTHER.id].sort(),
        );
    });

    test.each(visibilities)(
        "%s: leave, join, leave, join again straight away: the last join attaches once, with no error",
        async (visibility) => {
            const name = uniqueChannel(`rejoin-twice-${visibility}`);
            const first = join[visibility](name);
            await within(
                new Promise((resolve) => first.subscribed(resolve)),
                `${visibility}:${name} first attach`,
            );

            echo.leaveChannel(name, visibility);
            join[visibility](name);
            echo.leaveChannel(name, visibility);
            const last = join[visibility](name);
            const seen = track(last);

            await waitSubscribed(`${visibility}:${name} last join`, seen);
            const channel: any = last.channel;
            expect(channel.state).toBe("attached");
            await expectLaterMessage(visibility, `${visibility}:${name}`, seen);
            expect(channel.pendingDetach).toBeUndefined();
            expect(channel.authorizing).toBe(false);
        },
    );

    test.each(visibilities)(
        "%s: leave while the join is still in progress, then join again: attached once, no error",
        async (visibility) => {
            const name = uniqueChannel(`rejoin-early-${visibility}`);
            join[visibility](name); // the attach (public) or the authorization (private, presence) is still running
            echo.leaveChannel(name, visibility);
            const second = join[visibility](name);
            const seen = track(second);

            await waitSubscribed(`${visibility}:${name} rejoin`, seen);
            expect((second.channel as any).state).toBe("attached");
            await expectLaterMessage(visibility, `${visibility}:${name}`, seen);
        },
    );

    test("leaving a presence channel makes another member's leaving() fire for the leaver", async () => {
        const name = uniqueChannel("leave-observed");
        const first = echo.join(name) as AblyPresenceChannel;
        await within(
            new Promise((resolve) => first.subscribed(resolve)),
            "first attach",
        );
        await presenceMember(first.channel, mockAuthServer.userInfo.id);

        const observer = new Echo({
            broadcaster: "ably",
            useTls: true,
            endpoint: "nonprod:sandbox",
            requestTokenFn: otherAuthServer.getSignedToken,
        });
        observers.push(observer);
        const observed = observer.join(name) as AblyPresenceChannel;
        const left: Array<{ data: unknown; clientId: string }> = [];
        observed.leaving((data: unknown, meta: { clientId: string }) =>
            left.push({ data, clientId: meta.clientId }),
        );
        await within(
            new Promise((resolve) => observed.subscribed(resolve)),
            "observer attach",
        );
        await presenceMember(observed.channel, mockAuthServer.userInfo.id);

        echo.leaveChannel(name, "presence");

        await until(
            () => left.length > 0,
            "the observer's leaving() for the first client",
        );
        expect(left).toHaveLength(1);
        expect(left[0].clientId).toBe(mockAuthServer.userInfo.id);
        expect(left[0].data).toStrictEqual(mockAuthServer.userInfo);
    });
});
