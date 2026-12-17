# Laravel Echo Svelte Helpers for Ably (`@ably/laravel-echo-svelte`)

Svelte 5 runes for [`@ably/laravel-echo`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md), Ably's fork of Laravel Echo. This package is Ably's port of upstream Laravel Echo's Svelte package (2.x), with the same runes, and uses Echo's native Ably connector by default. On the server, use [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x.

## Installation

Install this package together with `@ably/laravel-echo`, which is a peer dependency:

```bash
npm install @ably/laravel-echo @ably/laravel-echo-svelte
```

(`pnpm add @ably/laravel-echo @ably/laravel-echo-svelte` and `yarn add @ably/laravel-echo @ably/laravel-echo-svelte` work too.)

It needs Svelte 5.55.7 or later, and Node.js 22 or later to install and build.

## `configureEcho`

You must call this function somewhere in your app _before_ you use `useEcho` in a component to configure your Echo instance. With Ably, you don't need to pass anything:

```ts
import { configureEcho } from "@ably/laravel-echo-svelte";

configureEcho({});
```

Without a `broadcaster`, the package uses `@ably/laravel-echo`'s native Ably connector, which gets its tokens from `/broadcasting/auth`. You can pass any [`@ably/laravel-echo` option](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200), such as `authEndpoint` or an Ably client option. `configureEcho({ broadcaster: "ably" })` works the same.

For the other broadcasters, the package will fill in appropriate defaults for the rest of the config [based on the Echo documentation](https://laravel.com/docs/broadcasting#client-side-installation). You can always override these values by simply passing in your own. Unlike upstream, this package does not include `pusher-js`: for `reverb` and `pusher`, install it and pass it as `Pusher` (or set `window.Pusher`):

```ts
import Pusher from "pusher-js";
import { configureEcho } from "@ably/laravel-echo-svelte";

configureEcho({
    broadcaster: "reverb",
    Pusher,
});
```

In the above example, the configuration would also fill in the following keys if they aren't present:

```ts
{
    key: import.meta.env.VITE_REVERB_APP_KEY,
    wsHost: import.meta.env.VITE_REVERB_HOST,
    wsPort: import.meta.env.VITE_REVERB_PORT,
    wssPort: import.meta.env.VITE_REVERB_PORT,
    forceTLS: (import.meta.env.VITE_REVERB_SCHEME ?? 'https') === 'https',
    enabledTransports: ['ws', 'wss'],
}
```

For `socket.io`, pass the `io` function of `socket.io-client` as `client`, or set `window.io`, as upstream.

You may also pass a custom connector class instead of a built-in driver name. No defaults are merged in for custom connectors, so pass everything the connector needs:

```ts
import { configureEcho } from "@ably/laravel-echo-svelte";
import { WaveConnector } from "laravel-wave";

configureEcho({
    broadcaster: WaveConnector,
});
```

## Runes

| Rune                                                                                           | Use it to                                                                          |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `useEcho(channel, event, callback, dependencies?, visibility?)`                                | Listen for events on a private channel (or the given visibility).                  |
| `useEchoPublic(channel, event, callback, dependencies?)`                                       | Listen for events on a public channel.                                             |
| `useEchoPresence(channel, event, callback, dependencies?)`                                     | Listen for events on a presence channel.                                           |
| `useEchoNotification(channel, callback, event?, dependencies?)`                                | Listen for Laravel notifications on a private channel.                             |
| `useEchoModel(model, id, events, callback, dependencies?)`                                     | Listen for model broadcast events.                                                 |
| `useChannel(channel, visibility?)`, `usePublicChannel(channel)`, `usePresenceChannel(channel)` | Get a channel without listening for events.                                        |
| `useConnectionStatus()`                                                                        | Get a function that returns the connection status, updated on every change.        |
| `useSocketId()`                                                                                | Get a function that returns the socket ID, `undefined` until the connection is up. |

`echo()` returns the Echo instance and `echoIsConfigured()` tells whether `configureEcho()` was called. The channel name, the events and the other inputs may also be functions, for reactive inputs (see [Reactive inputs](#useecho) below).

## Channel names on Ably

The runes take the channel name your app uses, as with any broadcaster: `useEcho("orders.1", …)` listens on the private channel `orders.1`. The Ably connector names it `private:orders.1` on Ably (`public:` and `presence:` for the other visibilities); use that name in [Ably's dev console](https://ably.com/docs/tools). When a rune leaves a channel (`leaveChannel()`, or when the last component that uses it is destroyed), it leaves only the channel of its own visibility; `leave()` also leaves the private and presence channels of that name.

## Connection Status

You can get the current WebSocket connection status using the `useConnectionStatus` function or the `echo().connectionStatus()` utility function.

### `useConnectionStatus` (Reactive)

The `useConnectionStatus` function provides **reactive** connection status that automatically updates when the connection state changes. Use this in Svelte components that need to display live connection status:

```svelte
<script>
import { useConnectionStatus } from "@ably/laravel-echo-svelte";

const status = useConnectionStatus(); // Automatically updates when status changes

function getStatusColor(status) {
    switch (status) {
        case "connected":
            return "green";
        case "connecting":
            return "yellow";
        case "reconnecting":
            return "orange";
        case "failed":
            return "red";
        default:
            return "gray";
    }
}
</script>

<div style="color: {getStatusColor(status())}">
    Connection: {status()}
</div>
```

### Status Values

- `"connected"` - Successfully connected to the WebSocket server
- `"disconnected"` - Not connected and not attempting to reconnect
- `"connecting"` - Initial connection attempt in progress
- `"reconnecting"` - Attempting to reconnect after a disconnection
- `"failed"` - Connection failed and won't retry

With Ably, the status comes from Ably's connection state, mapped as in [`@ably/laravel-echo`'s connection status table](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#connection-status). For example, Ably's `suspended` state is reported as `"disconnected"`, although Ably keeps retrying.

`useConnectionStatus` and `useSocketId` subscribe through `echo().onConnectionChange()`, so they keep working after `echo().connect()`. As upstream, they stay on the Echo instance they started with if you call `configureEcho()` again.

**Logout.** Like upstream, there is nothing to call: log out by navigating to a page that doesn't mount the channel runes, as the Laravel starter kits do (they redirect to `/`). The runes leave their channels when their component is destroyed, and a full page load then starts fresh as the new identity (without a reload, a channel the old token already covers can attach under the old identity until the token renews). Don't call `echo().leaveAllChannels()`, `echo().disconnect()` or `echo().connect()` while components that use the runes are mounted: the runes keep their channels bound to the old connection, so navigate away first (or do a full page load), or call `echo().connect()` only when none is mounted. See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

### `useSocketId`

`useSocketId` returns a function that returns the socket ID that Echo sends as the `X-Socket-Id` header. It is `undefined` until the connection is up, and updates when it changes:

```svelte
<script>
import { useSocketId } from "@ably/laravel-echo-svelte";

const socketId = useSocketId();
</script>

<span>{socketId() ?? "not connected"}</span>
```

## `useEcho`

Connect to private channel:

```ts
import { useEcho } from "@ably/laravel-echo-svelte";

const { leaveChannel, leave, stopListening, listen } = useEcho(
    `orders.${orderId}`,
    "OrderShipmentStatusUpdated",
    (e) => {
        console.log(e.order);
    },
);

// Stop listening without leaving channel
stopListening();

// Start listening again
listen();

// Leave channel
leaveChannel();

// Leave a channel and also its associated private and presence channels
leave();
```

Multiple events:

```ts
useEcho(
    `orders.${orderId}`,
    ["OrderShipmentStatusUpdated", "OrderShipped"],
    (e) => {
        console.log(e.order);
    },
);
```

Reactive inputs:

```ts
let orderId = $state(1);
let event = $state("OrderShipmentStatusUpdated");

useEcho(
    () => `orders.${orderId}`,
    () => event,
    (e) => {
        console.log(e.order);
    },
    [() => orderId, () => event],
);
```

Specify shape of payload data:

```ts
type OrderData = {
    order: {
        id: number;
        user: {
            id: number;
            name: string;
        };
        created_at: string;
    };
};

useEcho<OrderData>(`orders.${orderId}`, "OrderShipmentStatusUpdated", (e) => {
    console.log(e.order.id);
    console.log(e.order.user.id);
});
```

Connect to public channel:

```ts
useEchoPublic("posts", "PostPublished", (e) => {
    console.log(e.post);
});
```

Connect to presence channel:

```ts
useEchoPresence("posts", "PostPublished", (e) => {
    console.log(e.post);
});
```

Listening for model events:

```ts
useEchoModel("App.Models.User", userId, ["UserCreated", "UserUpdated"], (e) => {
    console.log(e.model);
});
```

## Script tag (IIFE)

This build is for pages without a bundler only; with a bundler, import the package. Load the scripts in this order: the `@ably/laravel-echo` IIFE first (it provides the global `Echo`), then a script that sets the global `Svelte` to the `svelte` module, then this package's IIFE (it provides the global `EchoSvelte`):

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<!-- your script that sets window.Svelte -->
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo-svelte@2/dist/echo-svelte.iife.js"></script>
<script>
    EchoSvelte.configureEcho({});
</script>
```

The file is also exported as `@ably/laravel-echo-svelte/iife`. It does not include `@ably/laravel-echo`, which it reads from the global `Echo`. It does include the Svelte runtime internals that the compiled runes import (about 20 kB minified), because the global `Svelte` does not expose them. That bundled runtime is separate from the one that compiles your components, so the runes (`useEcho`, `useConnectionStatus` and the others) are expected to throw `effect_orphan` when called from a component that your page compiles. Use the ESM build in such apps; `configureEcho()`, `echo()` and `echoIsConfigured()` work from the IIFE.

## Laravel starter kits (Inertia)

This applies to the Laravel Svelte starter kit (Inertia 3), which server-renders pages by default.

1. **Install the Ably packages and add `configureEcho` by hand.** `php artisan install:broadcasting` only recognises React and Vue. For a Svelte kit it installs `laravel-echo` and `pusher-js` and copies a Pusher-style `resources/js/echo.js` that nothing imports. Ignore or delete both. Install `@ably/laravel-echo` and `@ably/laravel-echo-svelte`, and add `configureEcho` to `resources/js/app.ts` after the imports yourself.
2. **Call `configureEcho` once.** `configureEcho({})` is enough with Ably (`configureEcho({ broadcaster: "ably" })` works too). `app.ts` is also the server-render entry (Inertia 3 generates it), so the call runs on the server as well. It only stores the config, but the runes are not safe on the server, so guard the call with `typeof window !== "undefined"`: see [Server-side rendering](#server-side-rendering).
3. **Put always-on runes in `layouts/AppLayout.svelte`**: the connection status, the socket ID and any presence you want on every page. Layouts persist across Inertia visits, but `AuthLayout` pages (login, register) are not covered. Runes in a page leave their channels when the page is destroyed.
4. **Server rendering needs two rules, and logout needs nothing extra.** For server rendering, guard `configureEcho` and render components that use the runes after mount, as described in [Server-side rendering](#server-side-rendering). For logout, see [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload): the kits redirect to `/`, which has no app layout, so the runes unmount and leave.

## Server-side rendering

Like upstream, the runes are not built for server-side rendering. In an Inertia app with SSR on (the starter-kit default):

1. Guard `configureEcho` so it runs only in the browser.
2. Render components that use the runes after mount, for example inside Inertia's `WhenMounted` (Inertia 3.8 or later; run `npm install @inertiajs/svelte@^3.8.0` if your project pins an older version).

If an SSR render throws, Inertia 3 falls back to client-side rendering (set `ssr.throw_on_error` in `config/inertia.php` to throw instead). With Inertia 3 (`inertiajs/inertia-laravel` 3.x), you can also turn SSR off for some routes (`Inertia::withoutSsr([...])`, or `$withoutSsr` on `HandleInertiaRequests`) or for the whole app (`ssr.enabled` in `config/inertia.php`).

In the app entry (`resources/js/app.ts`):

```ts
import { configureEcho } from "@ably/laravel-echo-svelte";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
}
```

Put the rune in a child component and render that component inside `WhenMounted`:

```svelte
<!-- LiveOrders.svelte -->
<script lang="ts">
    import { useEcho } from "@ably/laravel-echo-svelte";

    useEcho("orders.1", "OrderShipped", (e) => {
        /* ... */
    });
</script>
<span>Live</span>
```

Then, in the page or layout:

```svelte
<!-- Orders.svelte -->
<script lang="ts">
    import { WhenMounted } from "@inertiajs/svelte";
    import LiveOrders from "./LiveOrders.svelte";
</script>
<WhenMounted>
    {#snippet fallback()}<span></span>{/snippet}
    <LiveOrders />
</WhenMounted>
```

## Not included

- The Laravel Boost skills of upstream's React and Vue packages are not shipped with the Ably packages.
