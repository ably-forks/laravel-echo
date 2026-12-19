# Laravel Echo Svelte Helpers for Ably (`@ably/laravel-echo-svelte`)

Svelte 5 runes for [`@ably/laravel-echo`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md), Ably's fork of Laravel Echo. They are the same runes as upstream Laravel Echo's Svelte package (2.x). Upstream means the official `laravel/echo` packages. They use Echo's Ably connector by default. On the server, use [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x.

> **Moving from `@ably/laravel-echo` 1.x?** See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200).

## Before you start

- A Laravel app with [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x installed and broadcasting set up on the server: see the [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md).
- A queue worker (`php artisan queue:work`) for events that implement `ShouldBroadcast`, because Laravel queues those events.

## Installation

Install this package together with `@ably/laravel-echo`. `@ably/laravel-echo` is a peer dependency: this package expects your app to provide it, so you install both.

```bash
npm install @ably/laravel-echo @ably/laravel-echo-svelte
```

With pnpm, run `pnpm add @ably/laravel-echo @ably/laravel-echo-svelte`. With yarn, run `yarn add @ably/laravel-echo @ably/laravel-echo-svelte`.

This package needs:

- Svelte 5.55.7 or later
- Node.js 22 or later, to install and build this package

## `configureEcho`

Call `configureEcho` once, in your app entry file, before any component uses `useEcho`. In an Inertia starter kit the entry file is `resources/js/app.ts` (see [Laravel starter kits](#laravel-starter-kits-inertia)). In a Blade app, use `resources/js/app.js`. With Ably, you don't need to pass anything:

```ts
// resources/js/app.ts
import { configureEcho } from "@ably/laravel-echo-svelte";

configureEcho({});
```

Without a `broadcaster`, Echo uses its Ably connector. The connector gets an Ably token from your Laravel app at `/broadcasting/auth`. A token is a short-lived credential that lets the browser connect to Ably. You can pass any [`@ably/laravel-echo` option](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200), such as `authEndpoint` or an Ably client option. `configureEcho({ broadcaster: "ably" })` works the same.

To send a Sanctum API token or other headers with the token request, see [API token authentication](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#api-token-authentication) in the [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md).

## Laravel starter kits (Inertia)

This section is for the Laravel Svelte starter kit with Inertia 3. Server-side rendering is on by default there, so the runes need two guards: see steps 2 and 4.

1. **Install the Ably packages.** Install `@ably/laravel-echo` and `@ably/laravel-echo-svelte`, and add `configureEcho` by hand in step 2.
    - `php artisan install:broadcasting` only recognises React and Vue.
    - For a Svelte kit it installs `laravel-echo` and `pusher-js` and copies a Pusher-style `resources/js/echo.js` that nothing imports. Ignore or delete both.
2. **Call `configureEcho` once, in `resources/js/app.ts`, after the imports.** `configureEcho({})` is enough with Ably (`configureEcho({ broadcaster: "ably" })` works too). That file is also the server-render entry (Inertia 3 generates it), so the call runs on the server as well. It only stores the config, but the runes are not safe on the server, so guard the call with `typeof window !== "undefined"`: see [Server-side rendering](#server-side-rendering).
3. **Put always-on runes in `layouts/AppLayout.svelte`.** These are the runes you want active on every page: the connection status, the socket ID and any presence. Layouts persist across Inertia visits, but `AuthLayout` pages (login, register) are not covered. Runes in a page leave their channels when the page is destroyed.
4. **Guard server rendering.** Guard `configureEcho` and render components that use the runes after mount: see [Server-side rendering](#server-side-rendering).
5. **Logout needs nothing extra.** The kits redirect to the Welcome page, which destroys the components that use the runes, so the runes leave their channels. See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

Demo: the [Svelte app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/svelte) in [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app).

## Server-side rendering

Server-side rendering (SSR) renders your pages to HTML on the server before the browser takes over. It is on by default in the starter kits. The runes need the browser, as in upstream, so SSR needs two guards: guard `configureEcho`, and render components that use the runes after mount.

### Guard `configureEcho`

Run `configureEcho` only in the browser. In the app entry (`resources/js/app.ts`):

```ts
// resources/js/app.ts
import { configureEcho } from "@ably/laravel-echo-svelte";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
}
```

### Render components after mount

Render components that use the runes inside Inertia's `WhenMounted`. It needs Inertia 3.8 or later. If your project pins an older version, run `npm install @inertiajs/svelte@^3.8.0`.

Svelte runs a component's `<script>` on the server, and `useEcho` subscribes during component init, so it must be inside `WhenMounted`. Put the rune in a child component and render that component inside `WhenMounted`:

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

### If SSR fails or you want it off

If an SSR render throws, Inertia 3 falls back to client-side rendering (set `ssr.throw_on_error` in `config/inertia.php` to throw instead). With Inertia 3 (`inertiajs/inertia-laravel` 3.x), you can also turn SSR off for some routes (`Inertia::withoutSsr([...])`, or `$withoutSsr` on `HandleInertiaRequests`) or for the whole app (`ssr.enabled` in `config/inertia.php`).

Demo: the [Svelte app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/svelte#server-side-rendering) shows this setup, and its [end-to-end test](https://github.com/ably-labs/laravel-broadcast-app/blob/main/e2e/specs/ssr.spec.ts) checks the server-rendered pages.

## API at a glance

| Rune                                                                                           | Use it to                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `useEcho(channel, event, callback, dependencies?, visibility?)`                                | Listen for events on a private channel, or on the `visibility` you pass (`"private"`, `"public"` or `"presence"`). |
| `useEchoPublic(channel, event, callback, dependencies?)`                                       | Listen for events on a public channel.                                                                             |
| `useEchoPresence(channel, event, callback, dependencies?)`                                     | Listen for events on a presence channel.                                                                           |
| `useEchoNotification(channel, callback, event?, dependencies?)`                                | Listen for Laravel notifications on a private channel.                                                             |
| `useEchoModel(model, id, events, callback, dependencies?)`                                     | Listen for model broadcast events.                                                                                 |
| `useChannel(channel, visibility?)`, `usePublicChannel(channel)`, `usePresenceChannel(channel)` | Get a channel without listening for events.                                                                        |
| `useConnectionStatus()`                                                                        | Get a function that returns the connection status, updated on every change.                                        |
| `useSocketId()`                                                                                | Get a function that returns the socket ID, `undefined` until the connection is up.                                 |

- `echo()` returns the Echo instance.
- `echoIsConfigured()` returns whether `configureEcho()` was called.
- The channel name, the events and the other inputs can also be functions, for reactive inputs: see [Reactive inputs](#reactive-inputs).

## Channel names on Ably

The runes take the channel name your app uses, as upstream does. `useEcho("orders.1", …)` listens on the private channel `orders.1`. On Ably, the connector names that channel `private:orders.1`. Public channels get a `public:` prefix and presence channels a `presence:` prefix. Use the prefixed name in [Ably's dev console](https://ably.com/docs/tools).

### Leaving channels

`leaveChannel()` leaves only the channel of the rune's own visibility. So does the last component that uses the rune when it is destroyed. `leave()` also leaves the private and presence channels of that name.

## Connection status

Read the connection status with the `useConnectionStatus` rune, or with `echo().connectionStatus()` outside components.

### `useConnectionStatus`

`useConnectionStatus` returns a function that returns the status and updates it on every change. Use it in Svelte components that show the live status:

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

### Status values

- `"connected"`: connected to Ably.
- `"disconnected"`: not connected and not attempting to reconnect.
- `"connecting"`: initial connection attempt in progress.
- `"reconnecting"`: attempting to reconnect after a disconnection.
- `"failed"`: connection failed and won't retry.

On Ably the status maps from Ably's connection state (see the [connection status table](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#connection-status)). For example, Ably's `suspended` state shows as `"disconnected"` even though Ably keeps retrying.

`useConnectionStatus` and `useSocketId` subscribe through `echo().onConnectionChange()`, so they keep working after `echo().connect()`. As upstream, they stay on the Echo instance they started with if you call `configureEcho()` again.

Under server-side rendering, `useConnectionStatus` and `useSocketId` call `echo()` when the rune runs, so they need the browser. Render the component inside `WhenMounted`: see [Server-side rendering](#server-side-rendering).

Demo: [connection bar](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/svelte/resources/js/components/chat/ConnectionBar.svelte).

### Logout

As in upstream, there is nothing to call. Log out with a page visit that unmounts the components that use private and presence channels (the starter kits redirect to the Welcome page).

The runes leave their channels when their component is destroyed. A full page load then starts fresh as the new identity. Without a reload, a channel the old token already covers can attach under the old identity until the token renews.

Don't call `echo().leaveAllChannels()`, `echo().disconnect()` or `echo().connect()` while components that use the runes are mounted. The runes keep their channels bound to the old connection. Navigate away first, or do a full page load. Call `echo().connect()` only when none is mounted.

See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

### `useSocketId`

`useSocketId` returns a function that returns the socket ID that Echo sends as the `X-Socket-Id` header. Laravel uses that header to skip the sender when you broadcast with `toOthers()`. It is `undefined` until the connection is up, and updates when it changes. In a component:

```svelte
<script>
    import { useSocketId } from "@ably/laravel-echo-svelte";

    const socketId = useSocketId();
</script>

<span>{socketId() ?? "not connected"}</span>
```

### Socket ID with Inertia

`broadcast(...)->toOthers()` excludes the sender only when the request carries the `X-Socket-Id` header. Echo adds it for a global `axios`, but not for Inertia requests.

With Inertia 3.11 or later, register the socket ID once in the app entry (`resources/js/app.ts`), next to `configureEcho` and inside the `typeof window` guard (see [Server-side rendering](#server-side-rendering)). Every Inertia request then carries the header. This adds to your existing entry file; keep the rest of it:

```ts
// resources/js/app.ts
import { socketId } from "@inertiajs/svelte";
import { configureEcho, echo } from "@ably/laravel-echo-svelte";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
    socketId.resolveUsing(() => echo().socketId());
}
```

Older Inertia sends no `X-Socket-Id`, so upgrade it. The event also needs `InteractsWithSockets`: see [Guest client IDs and the socket ID](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#guest-client-ids-and-the-socket-id). `useSocketId()` stays useful to disable a send button until a socket ID exists.

## `useEcho` reference

Call these inside a component's `<script>`. Fuller examples with Laravel server code follow in [Examples with Ably](#examples-with-ably).

### Listen on a private channel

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

### Listen for several events

```ts
useEcho(
    `orders.${orderId}`,
    ["OrderShipmentStatusUpdated", "OrderShipped"],
    (e) => {
        console.log(e.order);
    },
);
```

### Reactive inputs

In a component's `<script>`, pass functions to make the inputs reactive:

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

### Type the payload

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

### Listen on a public channel

```ts
useEchoPublic("posts", "PostPublished", (e) => {
    console.log(e.post);
});
```

### Listen on a presence channel

```ts
useEchoPresence("posts", "PostPublished", (e) => {
    console.log(e.post);
});
```

### Listen for model events

```ts
useEchoModel("App.Models.User", userId, ["UserCreated", "UserUpdated"], (e) => {
    console.log(e.model);
});
```

## Examples with Ably

The server side (events, `routes/channels.php`, notifications) is the same for every front end: see [Channels and events](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#channels-and-events).

- The names (`orders.{orderId}`, `chat.{roomId}`, `InvoicePaid`) follow the Laravel documentation.
- `orderId`, `roomId`, `userId` and `postId` stand for values from your component.
- The [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) demo has a full working example of each one, with different names.

### Private channel events

`useEcho` listens on a private channel.

- Authorize the user in `routes/channels.php` (see [Public and private channels](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#public-and-private-channels)).
- Events that implement `ShouldBroadcast` are queued, so run `php artisan queue:work`. Or implement `ShouldBroadcastNow`, which broadcasts during the request.
- `"OrderShipped"` matches `App\Events\OrderShipped`.
- If the event defines `broadcastAs()`, use a leading dot, as in `".order.shipped"`.

```ts
import { useEcho } from "@ably/laravel-echo-svelte";

useEcho(`orders.${orderId}`, "OrderShipped", (e) => {
    console.log(e.order);
});

// An event that defines broadcastAs(): note the leading dot
useEcho(`orders.${orderId}`, ".order.shipped", (e) => {
    console.log(e.order);
});
```

Demo: [private room](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/svelte/resources/js/components/chat/PrivateRoom.svelte).

### Presence: who is online

Presence shows who is connected to a channel. `usePresenceChannel` and `useEchoPresence` return the channel, not the members. Build the member list with `here()`, `joining()` and `leaving()` on the channel (see [Presence channels](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#presence-channels)). With Ably:

- `here()` runs again after every change, so it alone gives the current list.
- Members are per connection: a user with two tabs is present twice, so de-duplicate by `id`.
- `joining()` also fires when a member updates their data.
- `joining()` and `leaving()` also fire for your own other tabs and connections. Skip `member.id === user.id` if you don't want that.

See [presence members](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#unchanged-from-11) in UPDATING.md.

```svelte
<script lang="ts">
    import { usePresenceChannel } from "@ably/laravel-echo-svelte";

    type Member = { id: number; name: string };

    let { roomId }: { roomId: number } = $props();
    let members = $state<Member[]>([]);

    // The channel is ready at init, and its name is read once: wrap the
    // component in {#key roomId} if roomId can change
    const { channel } = usePresenceChannel<"ably">(`chat.${roomId}`);

    channel().here((all: Member[], err: unknown) => {
        if (!err) {
            members = [...new Map(all.map((m) => [m.id, m])).values()];
        }
    });
</script>

<ul>
    {#each members as m (m.id)}
        <li>{m.name}</li>
    {/each}
</ul>
```

Demo: the online members list is in the [private room component](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/svelte/resources/js/components/chat/PrivateRoom.svelte).

### Whisper: typing indicator

`listenForWhisper()` and `whisper()` send a message from one browser to the other clients on a private or presence channel, with no server code. Use the channel that `useChannel` returns.

Requirements:

- Whispers are Ably messages that the browser publishes, so the user's token needs the `publish` capability. A capability is what a token allows on a channel.
- [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) grants full capability by default.
- If a channel callback in `routes/channels.php` narrows it with `ably-capability`, keep `publish`, and also `presence` on presence channels.

Limit: send at most one whisper a second. See [Whisper: client events](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#whisper-client-events).

Remove the whisper listener when the component is destroyed. The rune leaves the channel only after the last component that uses it has gone.

```svelte
<script lang="ts">
    import { onDestroy } from "svelte";
    import { useChannel } from "@ably/laravel-echo-svelte";

    type User = { id: number; name: string };

    let { roomId, user }: { roomId: number; user: User } = $props();
    let typing = $state<string | null>(null);
    let timer: ReturnType<typeof setTimeout>;

    const { channel } = useChannel<"ably">(`chat.${roomId}`);

    const onTyping = (e: User) => {
        if (e.id === user.id) return; // your own other tabs
        typing = e.name;
        clearTimeout(timer);
        timer = setTimeout(() => (typing = null), 1500);
    };

    // channel() is ready at init
    channel().listenForWhisper("typing", onTyping);

    onDestroy(() => {
        clearTimeout(timer);
        channel().stopListeningForWhisper("typing", onTyping);
    });
</script>

<input oninput={() => channel().whisper("typing", user)} />
{#if typing}<p>{typing} is typing…</p>{/if}
```

Demo: the typing indicator is in the [private room component](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/svelte/resources/js/components/chat/PrivateRoom.svelte).

### Notifications: toast on invoice paid

`useEchoNotification` listens for Laravel notifications on the private channel `App.Models.User.{id}`. The payload is your `toBroadcast()` data plus `id` and `type`. Broadcast notifications are queued, so run a queue worker. See [Notifications](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#notifications) for the server side.

```ts
import { useEchoNotification } from "@ably/laravel-echo-svelte";

useEchoNotification<{ invoice_id: number }>(
    `App.Models.User.${userId}`,
    (notification) => {
        if (notification.type === "App\\Notifications\\InvoicePaid") {
            showToast(`Invoice ${notification.invoice_id} was paid`);
        }
    },
);
```

Callback updates: the callback can be a function, or an object `{ current }` whose `current` is read on each notification, so you can swap the function later.

Demo: [invite listener](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/svelte/resources/js/components/chat/InviteListener.svelte).

### Model events: live record updates

`useEchoModel` takes the model name with its dots and the model ID, and listens on the private channel `App.Models.Post.<id>`. It adds the leading dot to each event name for you. Authorize the channel in `routes/channels.php`. See [Model broadcasting](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#model-broadcasting).

```ts
import { useEchoModel } from "@ably/laravel-echo-svelte";

useEchoModel("App.Models.Post", postId, ["PostUpdated"], (e) => {
    console.log(e.model);
});
```

Demo: none. The demo apps have no model events.

### Guests

[laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives a visitor who is not signed in a guest client ID, an anonymous identity. Guests can listen on public channels. Private and presence channels return 403 until the user signs in (see [Guest client IDs and the socket ID](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#guest-client-ids-and-the-socket-id)).

## Script tag (no bundler)

<a id="script-tag-iife"></a>

Use this build only on pages without a bundler. With a bundler, import the package.

> **Limitation:** the runes (`useEcho`, `useConnectionStatus` and the others) are expected to throw `effect_orphan` when called from a component that your page compiles. The IIFE bundles the Svelte runtime internals that the compiled runes import (about 20 kB minified), because the global `Svelte` does not expose them. That bundled runtime is separate from the one that compiles your components. Use the ESM build in such apps. `configureEcho()`, `echo()` and `echoIsConfigured()` work from the IIFE.

Load the scripts in this order:

1. The `@ably/laravel-echo` IIFE (it provides the global `Echo`).
2. A script that sets the global `Svelte` to the `svelte` module.
3. This package's IIFE (it provides the global `EchoSvelte`).

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<!-- your script that sets window.Svelte -->
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo-svelte@2/dist/echo-svelte.iife.js"></script>
<script>
    EchoSvelte.configureEcho({});
</script>
```

The file is also exported as `@ably/laravel-echo-svelte/iife`. It does not include `@ably/laravel-echo`, which it reads from the global `Echo`.

## Troubleshooting

For these problems, see [Troubleshooting](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#troubleshooting) in the [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md):

- an HTTP 403 on a channel
- a Pusher-protocol response
- Ably error 40169 or 40102

## What is not included

- The Laravel Boost skills (guidelines for AI coding assistants) in `resources/boost` of upstream's React and Vue packages are not shipped with the Ably packages.

## Further documentation

- [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md)
- [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200): moving from 1.x
- [CHANGELOG-ABLY.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CHANGELOG-ABLY.md)
- [CONTRIBUTING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CONTRIBUTING.md)
- Demo: the [Svelte app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/svelte) in [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) (Laravel 13)
