# Laravel Echo React Helpers for Ably (`@ably/laravel-echo-react`)

React hooks for [`@ably/laravel-echo`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md), Ably's fork of Laravel Echo. This package is Ably's port of upstream Laravel Echo's React package (2.x), with the same hooks, and uses Echo's native Ably connector by default. On the server, use [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x.

> **Moving from `@ably/laravel-echo` 1.x?** See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200).

## Installation

Install this package together with `@ably/laravel-echo`, which is a peer dependency:

```bash
npm install @ably/laravel-echo @ably/laravel-echo-react
```

(`pnpm add @ably/laravel-echo @ably/laravel-echo-react` and `yarn add @ably/laravel-echo @ably/laravel-echo-react` work too.)

It needs React 16.8 to 19, and Node.js 22 or later to install and build.

## `configureEcho`

You must call this function somewhere in your app _before_ you use `useEcho` in a component to configure your Echo instance. With Ably, you don't need to pass anything:

```ts
import { configureEcho } from "@ably/laravel-echo-react";

configureEcho({});
```

Without a `broadcaster`, the package uses `@ably/laravel-echo`'s native Ably connector, which gets its tokens from `/broadcasting/auth`. You can pass any [`@ably/laravel-echo` option](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200), such as `authEndpoint` or an Ably client option. `configureEcho({ broadcaster: "ably" })` works the same.

To send a Sanctum API token or other headers with the token request, see [API token authentication](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#api-token-authentication) in the core README.

## Hooks

| Hook                                                                                           | Use it to                                                         |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `useEcho(channel, event, callback, dependencies?, visibility?)`                                | Listen for events on a private channel (or the given visibility). |
| `useEchoPublic(channel, event, callback, dependencies?)`                                       | Listen for events on a public channel.                            |
| `useEchoPresence(channel, event, callback, dependencies?)`                                     | Listen for events on a presence channel.                          |
| `useEchoNotification(channel, callback, event?, dependencies?)`                                | Listen for Laravel notifications on a private channel.            |
| `useEchoModel(model, id, events, callback, dependencies?)`                                     | Listen for model broadcast events.                                |
| `useChannel(channel, visibility?)`, `usePublicChannel(channel)`, `usePresenceChannel(channel)` | Get a channel without listening for events.                       |
| `useConnectionStatus()`                                                                        | Get the connection status, updated on every change.               |
| `useSocketId()`                                                                                | Get the socket ID, `undefined` until the connection is up.        |

`echo()` returns the Echo instance and `echoIsConfigured()` tells whether `configureEcho()` was called.

## Channel names on Ably

The hooks take the channel name your app uses, as in upstream: `useEcho("orders.1", …)` listens on the private channel `orders.1`. The Ably connector names it `private:orders.1` on Ably (`public:` and `presence:` for the other visibilities); use that name in [Ably's dev console](https://ably.com/docs/tools). When a hook leaves a channel (`leaveChannel()`, or when the last component that uses it unmounts), it leaves only the channel of its own visibility; `leave()` also leaves the private and presence channels of that name.

## Connection Status

You can get the current WebSocket connection status using the `useConnectionStatus` hook or the `echo().connectionStatus()` utility function.

### `useConnectionStatus` Hook (Reactive)

The `useConnectionStatus` hook provides **reactive** connection status that automatically updates when the connection state changes. Use this in React components that need to display live connection status:

```ts
import { useConnectionStatus } from "@ably/laravel-echo-react";

function ConnectionIndicator() {
    const status = useConnectionStatus(); // Automatically updates when status changes

    const getStatusColor = (status: string) => {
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
    };

    return (
        <div style={{ color: getStatusColor(status) }}>
            Connection: {status}
        </div>
    );
}
```

### Status Values

- `"connected"` - Successfully connected to the WebSocket server
- `"disconnected"` - Not connected and not attempting to reconnect
- `"connecting"` - Initial connection attempt in progress
- `"reconnecting"` - Attempting to reconnect after a disconnection
- `"failed"` - Connection failed and won't retry

With Ably, the status comes from Ably's connection state, mapped as in [`@ably/laravel-echo`'s connection status table](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#connection-status). For example, Ably's `suspended` state is reported as `"disconnected"`, although Ably keeps retrying.

`useConnectionStatus` and `useSocketId` subscribe through `echo().onConnectionChange()`, so they keep working after `echo().connect()`. As upstream, they stay on the Echo instance they started with if you call `configureEcho()` again.

Demo: [connection bar](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/connection-bar.tsx). `useConnectionStatus` and `useSocketId` call `echo()` when the hook runs, so they need the browser: under server-side rendering, render the component inside `WhenMounted` (see [Server-side rendering](#server-side-rendering)).

**Logout.** Like upstream, there is nothing to call: log out with a page visit that unmounts the components using private and presence channels (the starter kits redirect to the Welcome page). The hooks leave their channels when their component unmounts, and a full page load then starts fresh as the new identity (without a reload, a channel the old token already covers can attach under the old identity until the token renews). Don't call `echo().leaveAllChannels()`, `echo().disconnect()` or `echo().connect()` while hooks are mounted: the hooks keep their channels bound to the old connection, so navigate away first (or do a full page load), or call `echo().connect()` only when no hooks are mounted. See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

### `useSocketId`

`useSocketId` returns the socket ID that Echo sends as the `X-Socket-Id` header. It is `undefined` until the connection is up, and updates when it changes:

```ts
import { useSocketId } from "@ably/laravel-echo-react";

function SocketId() {
    const socketId = useSocketId();

    return <span>{socketId ?? "not connected"}</span>;
}
```

### Socket ID with Inertia

`broadcast(...)->toOthers()` excludes the sender only when the request carries the `X-Socket-Id` header. Echo adds it for a global `axios`, but not for Inertia requests. With Inertia 3.11 or later, register the socket ID once in the app entry (`resources/js/app.tsx`), next to `configureEcho` and inside the `typeof window` guard (see [Server-side rendering](#server-side-rendering)). Every Inertia request then carries the header:

```ts
import { socketId } from "@inertiajs/react";
import { configureEcho, echo } from "@ably/laravel-echo-react";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
    socketId.resolveUsing(() => echo().socketId());
}
```

Older Inertia sends no `X-Socket-Id`, so upgrade it. The event also needs `InteractsWithSockets`: see [Guest client IDs and the socket ID](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#guest-client-ids-and-the-socket-id). `useSocketId()` stays useful to disable a send button until a socket ID exists.

## `useEcho` Hook

Connect to private channel:

```ts
import { useEcho } from "@ably/laravel-echo-react";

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

## Examples with Ably

The examples use the generic names of the Laravel documentation (`orders.{orderId}`, `chat.{roomId}`, `InvoicePaid`). The server side (events, `routes/channels.php` and notifications) is the same for every front end: see [Channels and events](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#channels-and-events). The [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) demo has a full working example of each one, with different names.

### Private channel events

`useEcho` listens on a private channel, so `routes/channels.php` must authorize the user (see [Public and private channels](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#public-and-private-channels)). Events that implement `ShouldBroadcast` are queued, so run `php artisan queue:work`, or implement `ShouldBroadcastNow`. `"OrderShipped"` matches `App\Events\OrderShipped`; if the event defines `broadcastAs()`, use a leading dot, as in `".order.shipped"`.

```ts
import { useEcho } from "@ably/laravel-echo-react";

useEcho(`orders.${orderId}`, "OrderShipped", (e) => {
    console.log(e.order);
});

// An event that defines broadcastAs(): note the leading dot
useEcho(`orders.${orderId}`, ".order.shipped", (e) => {
    console.log(e.order);
});
```

Demo: [private room](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/private-room.tsx).

### Presence: who is online

`usePresenceChannel` and `useEchoPresence` return the channel, not the members. Build the member list with `here()`, `joining()` and `leaving()` on the channel (see [Presence channels](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#presence-channels)). With Ably:

- `here()` runs again after every change, so it alone gives the current list.
- Members are per connection: a user with two tabs is present twice, so de-duplicate by `id`.
- `joining()` also fires when a member updates their data, and `joining()` and `leaving()` also fire for your own other tabs and connections. Skip `member.id === user.id` if you don't want that. See [presence members](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#unchanged-from-11) in UPDATING.md.

```tsx
import { useEffect, useState } from "react";
import { usePresenceChannel } from "@ably/laravel-echo-react";

type Member = { id: number; name: string };

function OnlineMembers({ roomId }: { roomId: number }) {
    const { channel } = usePresenceChannel<"ably">(`chat.${roomId}`);
    const [members, setMembers] = useState<Member[]>([]);

    useEffect(() => {
        let closed = false;

        // channel() can be null until the hook's own effect has run
        channel()?.here((all: Member[], err: unknown) => {
            if (!closed && !err) {
                setMembers([...new Map(all.map((m) => [m.id, m])).values()]);
            }
        });

        return () => {
            closed = true;
        };
    }, [channel]);

    return (
        <ul>
            {members.map((m) => (
                <li key={m.id}>{m.name}</li>
            ))}
        </ul>
    );
}
```

Demo: [online members](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/online-members.tsx).

### Whisper: typing indicator

`listenForWhisper()` and `whisper()` send a message from one browser to the other clients on a private or presence channel, with no server code. Use the channel that `useChannel` returns. Whispers are Ably messages that the browser publishes, so the user's token needs the `publish` capability. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) grants full capability by default. If a channel callback in `routes/channels.php` narrows it with `ably-capability`, keep `publish`, and also `presence` on presence channels. Send at most one whisper a second. See [Whisper: client events](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#whisper-client-events).

```tsx
import { useEffect, useState } from "react";
import { useChannel } from "@ably/laravel-echo-react";

type User = { id: number; name: string };

function Typing({ roomId, user }: { roomId: number; user: User }) {
    const { channel } = useChannel<"ably">(`chat.${roomId}`);
    const [typing, setTyping] = useState<string | null>(null);

    useEffect(() => {
        const room = channel();
        if (!room) return;

        let timer: ReturnType<typeof setTimeout>;
        const onTyping = (e: User) => {
            if (e.id === user.id) return; // your own other tabs
            setTyping(e.name);
            clearTimeout(timer);
            timer = setTimeout(() => setTyping(null), 1500);
        };

        room.listenForWhisper("typing", onTyping);

        return () => {
            clearTimeout(timer);
            room.stopListeningForWhisper("typing", onTyping);
        };
    }, [channel, user.id]);

    return (
        <>
            <input onInput={() => channel()?.whisper("typing", user)} />
            {typing && <p>{typing} is typing…</p>}
        </>
    );
}
```

Demo: [typing indicator](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/lib/chat.ts).

### Notifications

`useEchoNotification` listens for Laravel notifications on the private channel `App.Models.User.{id}`. The payload is your `toBroadcast()` data plus `id` and `type`. Broadcast notifications are queued, so run a queue worker. See [Notifications](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#notifications) for the server side.

```ts
import { useEchoNotification } from "@ably/laravel-echo-react";

useEchoNotification<{ invoice_id: number }>(
    `App.Models.User.${userId}`,
    (notification) => {
        if (notification.type === "App\\Notifications\\InvoicePaid") {
            showToast(`Invoice ${notification.invoice_id} was paid`);
        }
    },
);
```

`dependencies` defaults to `[]`, so the hook keeps the callback of the first render. Pass the values that the callback uses, for example `[userId]`, so it uses the new ones.

Demo: [invite listener](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/invite-listener.tsx).

### Model events

`useEchoModel` takes the model name with its dots and the model ID, and listens on the private channel `App.Models.Post.<id>`. It adds the leading dot to each event name for you. Authorize the channel in `routes/channels.php`. See [Model broadcasting](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#model-broadcasting).

```ts
import { useEchoModel } from "@ably/laravel-echo-react";

useEchoModel("App.Models.Post", postId, ["PostUpdated"], (e) => {
    console.log(e.model);
});
```

The demo apps have no model events.

### Guests and troubleshooting

[laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives a visitor who is not signed in a guest client ID. Guests can listen on public channels. Private and presence channels return 403 until the user signs in (see [Guest client IDs and the socket ID](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#guest-client-ids-and-the-socket-id)). For a 403, a Pusher-protocol response or error 40169 or 40102, see [Troubleshooting](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#troubleshooting).

## Script tag (IIFE)

Without a bundler, load the scripts in this order: the `@ably/laravel-echo` IIFE first (it provides the global `Echo`), then React (the global `React`), then this package's IIFE (it provides the global `EchoReact`):

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo-react@2/dist/echo-react.iife.js"></script>
<script>
    EchoReact.configureEcho({});
</script>
```

The file is also exported as `@ably/laravel-echo-react/iife`. It does not include `@ably/laravel-echo`, which it reads from the global `Echo`.

## Laravel starter kits (Inertia)

This applies to the Laravel React starter kit (Inertia 3), which server-renders pages by default.

1. **Install the Ably packages, not the Laravel ones.** `php artisan install:broadcasting` installs `laravel-echo`, `pusher-js` and `@laravel/echo-react`, and writes `import { configureEcho } from "@laravel/echo-react"`. Install `@ably/laravel-echo` and `@ably/laravel-echo-react` instead, and import from `@ably/laravel-echo-react`. To keep the generated import, alias the adapter in `package.json`: `"@laravel/echo-react": "npm:@ably/laravel-echo-react@^2"`, and install `@ably/laravel-echo` as well. This resolves to a single copy of `@ably/laravel-echo` (checked with npm, pnpm and yarn 1). Don't alias only `laravel-echo`: the upstream adapters bundle their own Echo.
2. **Call `configureEcho` once, after the imports in `resources/js/app.tsx`**, where `install:broadcasting` puts it. `configureEcho({ broadcaster: "ably" })`, as the installer writes it, works too. That file is also the server-render entry, so the call runs on the server as well. It only stores the config, but the hooks are not safe on the server, so guard the call with `typeof window !== "undefined"`: see [Server-side rendering](#server-side-rendering).
3. **Put always-on hooks in `layouts/app-layout.tsx`**: the connection status, the socket ID and any presence you want on every page. Layouts persist across Inertia visits, but `AuthLayout` pages (login, register) are not covered. Hooks in a page leave their channels when the page unmounts.
4. **Server rendering needs two rules, and logout needs nothing extra.** For server rendering, guard `configureEcho` and render components that use the hooks after mount, as described in [Server-side rendering](#server-side-rendering). For logout, see [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload): the kits redirect to the Welcome page, which unmounts the components that use the hooks, so the hooks leave their channels.

Demo: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react) of the laravel-broadcast-app demo.

## Server-side rendering

Like upstream, the hooks are not built for server-side rendering. In an Inertia app with SSR on (the starter-kit default):

1. Guard `configureEcho` so it runs only in the browser.
2. Render components that use the hooks after mount, for example inside Inertia's `WhenMounted` (Inertia 3.8 or later, which needs React 19; run `npm install @inertiajs/react@^3.8.0` if your project pins an older version). On React 18, use a mount guard of your own instead.

If an SSR render throws, Inertia 3 falls back to client-side rendering (set `ssr.throw_on_error` in `config/inertia.php` to throw instead). With Inertia 3 (`inertiajs/inertia-laravel` 3.x), you can also turn SSR off for some routes (`Inertia::withoutSsr([...])`, or `$withoutSsr` on `HandleInertiaRequests`) or for the whole app (`ssr.enabled` in `config/inertia.php`).

In the app entry (`resources/js/app.tsx`):

```ts
import { configureEcho } from "@ably/laravel-echo-react";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
}
```

Put status widgets in `WhenMounted`; `useEcho` in a page component needs nothing, because it subscribes in an effect:

```tsx
import { WhenMounted } from "@inertiajs/react";
import { useConnectionStatus, useEcho } from "@ably/laravel-echo-react";

function ConnectionBar() {
    const status = useConnectionStatus();

    return <span>{status}</span>;
}

// In the layout:
<WhenMounted fallback={null}>
    <ConnectionBar />
</WhenMounted>;

// Inside a page component, `useEcho` needs nothing (it subscribes in an effect):
useEcho("orders.1", "OrderShipped", (e) => {
    /* ... */
});
```

A mount guard of your own, for projects that cannot use `WhenMounted` (wrap the components that use the hooks in `<ClientOnly>`):

```tsx
import { useEffect, useState, type ReactNode } from "react";

function ClientOnly({ children }: { children: ReactNode }) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => setMounted(true), []);

    return mounted ? <>{children}</> : null;
}
```

Demo: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react#server-side-rendering) shows this setup, and its [end-to-end test](https://github.com/ably-labs/laravel-broadcast-app/blob/main/e2e/specs/ssr.spec.ts) checks the server-rendered pages.

## Not included

- The Laravel Boost skills in `resources/boost` are not shipped with the Ably packages.

## Further documentation

- [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md)
- [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200), [CHANGELOG-ABLY.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CHANGELOG-ABLY.md) and [CONTRIBUTING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CONTRIBUTING.md)
- Demo app: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react) in the Laravel 13 [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) demos
