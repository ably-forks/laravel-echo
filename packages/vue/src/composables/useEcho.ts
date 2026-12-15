import {
    type BroadcastDriver,
    type ConnectionStatus,
} from "@ably/laravel-echo";
import {
    inject,
    onMounted,
    onUnmounted,
    ref,
    ssrContextKey,
    watch,
    type Ref,
} from "vue";
import { channelRegistryId, echo } from "../config";
import type {
    BroadcastNotification,
    Channel,
    ChannelData,
    ChannelReturnType,
    Connection,
    Dependency,
    EventName,
    InferEventPayload,
    ModelEvents,
    ModelPayload,
} from "../types";
import { serverRenderChannelError, toArray } from "../util";

const channels: Record<string, ChannelData<BroadcastDriver>> = {};

/**
 * fork: during server-side rendering the composables create no Echo instance and subscribe
 * to nothing; channel() throws there. Every client, with or without `window` (the browser, custom renderers,
 * workers), behaves exactly as upstream's. The server renderer provides the SSR context to the app; call this in
 * setup, where inject() works.
 */
const isServerRendering = (): boolean => inject(ssrContextKey, null) !== null;

const resolveChannelSubscription = <T extends BroadcastDriver>(
    channel: Channel,
): Connection<T> => {
    if (channels[channel.id]) {
        channels[channel.id].count += 1;

        return channels[channel.id].connection;
    }

    const channelSubscription = subscribeToChannel<T>(channel);

    channels[channel.id] = {
        count: 1,
        connection: channelSubscription,
    };

    return channelSubscription;
};

const subscribeToChannel = <T extends BroadcastDriver>(
    channel: Channel,
): Connection<T> => {
    const instance = echo<T>();

    if (channel.visibility === "presence") {
        return instance.join(channel.name);
    }

    if (channel.visibility === "private") {
        return instance.private(channel.name);
    }

    return instance.channel(channel.name);
};

const leaveChannel = (
    channel: Channel,
    leaveAll: boolean = false,
    connection?: unknown,
): void => {
    if (!channels[channel.id]) {
        return;
    }

    // fork: the entry belongs to another hook's subscription when this hook already left and a
    // sibling subscribed the channel again; releasing it would leave the channel under the sibling
    if (connection && channels[channel.id].connection !== connection) {
        return;
    }

    channels[channel.id].count -= 1;

    if (channels[channel.id].count > 0) {
        return;
    }

    delete channels[channel.id];

    if (leaveAll) {
        echo().leave(channel.name);
    } else {
        // fork: the core builds the connector's full name (Ably: "private:x"; others: "private-x")
        echo().leaveChannel(channel.name, channel.visibility);
    }
};

// Overload for automatic type inference from event name
export function useEcho<
    TEvent extends EventName = EventName,
    TDriver extends BroadcastDriver = BroadcastDriver,
    TVisibility extends Channel["visibility"] = "private",
>(
    channelName: string,
    event: TEvent,
    callback: (payload: InferEventPayload<TEvent>) => void,
    dependencies?: Dependency[],
    visibility?: TVisibility,
): {
    leaveChannel: (leaveAll?: boolean) => void;
    leave: () => void;
    stopListening: () => void;
    listen: () => void;
    channel: () => ChannelReturnType<TDriver, TVisibility>;
};

// Overload for multiple events with automatic type inference
export function useEcho<
    TEvent extends EventName = EventName,
    TDriver extends BroadcastDriver = BroadcastDriver,
    TVisibility extends Channel["visibility"] = "private",
>(
    channelName: string,
    event: TEvent[],
    callback: (payload: InferEventPayload<TEvent>) => void,
    dependencies?: Dependency[],
    visibility?: TVisibility,
): {
    leaveChannel: (leaveAll?: boolean) => void;
    leave: () => void;
    stopListening: () => void;
    listen: () => void;
    channel: () => ChannelReturnType<TDriver, TVisibility>;
};

// Overload for explicit payload type (backward compatibility)
export function useEcho<
    TPayload,
    TDriver extends BroadcastDriver = BroadcastDriver,
    TVisibility extends Channel["visibility"] = "private",
>(
    channelName: string,
    event?: string | string[],
    callback?: (payload: TPayload) => void,
    dependencies?: Dependency[],
    visibility?: TVisibility,
): {
    leaveChannel: (leaveAll?: boolean) => void;
    leave: () => void;
    stopListening: () => void;
    listen: () => void;
    channel: () => ChannelReturnType<TDriver, TVisibility>;
};

// Implementation
export function useEcho<
    TPayload,
    TDriver extends BroadcastDriver = BroadcastDriver,
    TVisibility extends Channel["visibility"] = "private",
>(
    channelName: string,
    event: string | string[] = [],
    callback: (payload: TPayload) => void = () => {},
    dependencies: Dependency[] = [],
    visibility: TVisibility = "private" as TVisibility,
) {
    const eventCallback = ref(callback);
    const listening = ref(false);

    watch(
        () => callback,
        (newCallback) => {
            eventCallback.value = newCallback;
        },
    );

    const channel: Channel = {
        name: channelName,
        // fork: upstream's id for non-Ably drivers, per visibility for Ably
        id: channelRegistryId(channelName, visibility),
        visibility,
    };

    // fork: no subscription during SSR
    const subscription: Connection<TDriver> | null = isServerRendering()
        ? null
        : resolveChannelSubscription<TDriver>(channel);
    const events = Array.isArray(event) ? event : [event];

    const setupSubscription = () => {
        listen();
    };

    const listen = () => {
        if (listening.value || !subscription) {
            return;
        }

        events.forEach((e) => {
            subscription.listen(e, eventCallback.value);
        });

        listening.value = true;
    };

    const stopListening = () => {
        if (!listening.value || !subscription) {
            return;
        }

        events.forEach((e) => {
            subscription.stopListening(e, eventCallback.value);
        });

        listening.value = false;
    };

    const tearDown = (leaveAll: boolean = false) => {
        stopListening();

        if (subscription) {
            leaveChannel(channel, leaveAll, subscription);
        }
    };

    onMounted(() => {
        setupSubscription();
    });

    onUnmounted(() => {
        tearDown();
    });

    if (dependencies.length > 0) {
        watch(
            () => dependencies,
            () => {
                tearDown();
                setupSubscription();
            },
            { deep: true },
        );
    }

    return {
        /**
         * Leave the channel
         */
        leaveChannel: tearDown,
        /**
         * Leave the channel and also its associated private and presence channels
         */
        leave: () => tearDown(true),
        /**
         * Stop listening for event(s) without leaving the channel
         */
        stopListening,
        /**
         * Listen for event(s)
         */
        listen,
        /**
         * Channel instance
         */
        channel: () => {
            if (!subscription) {
                throw serverRenderChannelError(channelName);
            }

            return subscription as ChannelReturnType<TDriver, TVisibility>;
        },
    };
}

export const useEchoNotification = <
    TPayload,
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    channelName: string,
    callback: (payload: BroadcastNotification<TPayload>) => void = () => {},
    event: string | string[] = [],
    dependencies: Dependency[] = [],
) => {
    const result = useEcho<BroadcastNotification<TPayload>, TDriver, "private">(
        channelName,
        [],
        callback,
        dependencies,
        "private",
    );

    const events = toArray(event)
        .map((e) => {
            if (e.includes(".")) {
                return [e, e.replace(/\./g, "\\")];
            }

            return [e, e.replace(/\\/g, ".")];
        })
        .flat();

    const listening = ref(false);
    // fork: result.channel() throws during SSR, so the notification paths below never call it on the server
    const serverRendering = isServerRendering();

    const cb = (notification: BroadcastNotification<TPayload>) => {
        if (!listening.value) {
            return;
        }

        if (events.length === 0 || events.includes(notification.type)) {
            callback(notification);
        }
    };

    const listen = () => {
        if (listening.value || serverRendering) {
            return;
        }

        result.channel().notification(cb);

        listening.value = true;
    };

    const stopListening = () => {
        if (!listening.value) {
            return;
        }

        result.channel().stopListeningForNotification(cb);
        listening.value = false;
    };

    onMounted(() => {
        listen();
    });

    onUnmounted(() => {
        stopListening();
    });

    return {
        ...result,
        /**
         * Stop listening for notification events
         */
        stopListening,
        /**
         * Listen for notification events
         */
        listen,
    };
};

export const useEchoPresence = <
    TPayload,
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    channelName: string,
    event: string | string[] = [],
    callback: (payload: TPayload) => void = () => {},
    dependencies: Dependency[] = [],
) => {
    return useEcho<TPayload, TDriver, "presence">(
        channelName,
        event,
        callback,
        dependencies,
        "presence",
    );
};

export const useEchoPublic = <
    TPayload,
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    channelName: string,
    event: string | string[] = [],
    callback: (payload: TPayload) => void = () => {},
    dependencies: Dependency[] = [],
) => {
    return useEcho<TPayload, TDriver, "public">(
        channelName,
        event,
        callback,
        dependencies,
        "public",
    );
};

export function useChannel<
    TDriver extends BroadcastDriver = BroadcastDriver,
    TVisibility extends Channel["visibility"] = "private",
>(channelName: string, visibility: TVisibility = "private" as TVisibility) {
    const channel: Channel = {
        name: channelName,
        // fork: upstream's id for non-Ably drivers, per visibility for Ably
        id: channelRegistryId(channelName, visibility),
        visibility,
    };

    // fork: no subscription during SSR
    const subscription: Connection<TDriver> | null = isServerRendering()
        ? null
        : resolveChannelSubscription<TDriver>(channel);

    const tearDown = (leaveAll: boolean = false) => {
        if (subscription) {
            leaveChannel(channel, leaveAll, subscription);
        }
    };

    onUnmounted(() => {
        tearDown();
    });

    return {
        /**
         * Leave the channel
         */
        leaveChannel: tearDown,
        /**
         * Leave the channel and also its associated private and presence channels
         */
        leave: () => tearDown(true),
        /**
         * Channel instance
         */
        channel: () => {
            if (!subscription) {
                throw serverRenderChannelError(channelName);
            }

            return subscription as ChannelReturnType<TDriver, TVisibility>;
        },
    };
}

export const usePresenceChannel = <
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    channelName: string,
) => {
    return useChannel<TDriver, "presence">(channelName, "presence");
};

export const usePublicChannel = <
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    channelName: string,
) => {
    return useChannel<TDriver, "public">(channelName, "public");
};

export const useEchoModel = <
    TPayload,
    TModel extends string,
    TDriver extends BroadcastDriver = BroadcastDriver,
>(
    model: TModel,
    identifier: string | number,
    event: ModelEvents<TModel> | ModelEvents<TModel>[] = [],
    callback: (payload: ModelPayload<TPayload>) => void = () => {},
    dependencies: Dependency[] = [],
) => {
    return useEcho<ModelPayload<TPayload>, TDriver, "private">(
        `${model}.${identifier}`,
        toArray(event).map((e) => (e.startsWith(".") ? e : `.${e}`)),
        callback,
        dependencies,
        "private",
    );
};

const useConnectionChange = (
    callback: (status: ConnectionStatus) => void,
    invokeOnMount: boolean = true,
): void => {
    const echoInstance = echo();

    let unsubscribe: (() => void) | undefined;

    onMounted(() => {
        if (invokeOnMount) {
            callback(echoInstance.connectionStatus());
        }

        // fork: Echo's registry survives Echo.connect() replacing the connector; like upstream,
        // it is the instance captured at setup
        unsubscribe = echoInstance.onConnectionChange(callback);
    });

    onUnmounted(() => {
        unsubscribe?.();
    });
};

export const useConnectionStatus = (): Ref<ConnectionStatus> => {
    // fork: during SSR, report "disconnected" without creating the Echo instance
    if (isServerRendering()) {
        return ref<ConnectionStatus>("disconnected");
    }

    const echoInstance = echo();
    const status = ref<ConnectionStatus>(echoInstance.connectionStatus());

    useConnectionChange((newStatus) => {
        status.value = newStatus;
    });

    return status;
};

export const useSocketId = (): Ref<string | undefined> => {
    // fork: there is no connection during SSR
    if (isServerRendering()) {
        return ref<string | undefined>(undefined);
    }

    const echoInstance = echo();
    const socketId = ref<string | undefined>(echoInstance.socketId());

    useConnectionChange(() => {
        socketId.value = echoInstance.socketId();
    }, false);

    return socketId;
};
