export const toArray = <T>(item: T | T[]): T[] =>
    Array.isArray(item) ? item : [item];

/**
 * fork: Echo only connects in the browser, so there is no channel to return while the app is server-rendered.
 * The message starts with a stable prefix so callers and tests can recognise it.
 */
export const serverRenderChannelError = (channelName: string): Error =>
    new Error(
        `channel() is not available during server-side rendering (channel "${channelName}"). ` +
            "Echo only connects in the browser, so call channel() in onMount, $effect or an event handler.",
    );
