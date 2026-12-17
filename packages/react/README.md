# Laravel Echo React Helpers for Ably (`@ably/laravel-echo-react`)

React hooks for [`@ably/laravel-echo`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md), Ably's fork of Laravel Echo. They are the same hooks as upstream Laravel Echo's React package (2.x). Upstream means the official `laravel/echo` packages. They use Echo's Ably connector by default. On the server, use [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x.

> **Moving from `@ably/laravel-echo` 1.x?** See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200).

## Before you start

- A Laravel app with [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x installed and broadcasting set up on the server: see the [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md).
- A queue worker (`php artisan queue:work`) for events that implement `ShouldBroadcast`, because Laravel queues those events.

## Installation

Install this package together with `@ably/laravel-echo`. `@ably/laravel-echo` is a peer dependency: this package expects your app to provide it, so you install both.

```bash
npm install @ably/laravel-echo @ably/laravel-echo-react
```

With pnpm, run `pnpm add @ably/laravel-echo @ably/laravel-echo-react`. With yarn, run `yarn add @ably/laravel-echo @ably/laravel-echo-react`.

This package needs:

- React 16.8 to 19
- Node.js 22 or later, to install and build this package

## `configureEcho`

Call `configureEcho` once, in your app entry file, before any component uses `useEcho`. In an Inertia starter kit the entry file is `resources/js/app.tsx` (see [Laravel starter kits](#laravel-starter-kits-inertia)). In a Blade app, use `resources/js/app.js`. With Ably, you don't need to pass anything:

```ts
// resources/js/app.tsx
import { configureEcho } from "@ably/laravel-echo-react";

configureEcho({});
```

Without a `broadcaster`, Echo uses its Ably connector. The connector gets an Ably token from your Laravel app at `/broadcasting/auth`. A token is a short-lived credential that lets the browser connect to Ably. You can pass any [`@ably/laravel-echo` option](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200), such as `authEndpoint` or an Ably client option. `configureEcho({ broadcaster: "ably" })` works the same.

To send a Sanctum API token or other headers with the token request, see [API token authentication](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#api-token-authentication) in the [`@ably/laravel-echo` README](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md).

## Laravel starter kits (Inertia)

This section is for the Laravel React starter kit with Inertia 3. Server-side rendering is on by default there, so the hooks need two guards: see steps 2 and 4.

1. **Install the Ably packages.**
    - `php artisan install:broadcasting` installs `laravel-echo`, `pusher-js` and `@laravel/echo-react`, and writes `import { configureEcho } from "@laravel/echo-react"`.
    - Install `@ably/laravel-echo` and `@ably/laravel-echo-react` instead, and import from `@ably/laravel-echo-react`.
    - To keep the generated import, alias the adapter in `package.json`: `"@laravel/echo-react": "npm:@ably/laravel-echo-react@^2"`, and install `@ably/laravel-echo` as well. This resolves to a single copy of `@ably/laravel-echo` (checked with npm, pnpm and yarn 1).
    - Don't alias only `laravel-echo`: the upstream adapters bundle their own Echo.
2. **Call `configureEcho` once, in `resources/js/app.tsx`, after the imports.** `install:broadcasting` puts it there. `configureEcho({ broadcaster: "ably" })`, as the installer writes it, works too. That file is also the server-render entry, so the call runs on the server as well. It only stores the config, but the hooks are not safe on the server, so guard the call with `typeof window !== "undefined"`: see [Server-side rendering](#server-side-rendering).
3. **Put always-on hooks in `layouts/app-layout.tsx`.** These are the hooks you want active on every page: the connection status, the socket ID and any presence. Layouts persist across Inertia visits, but `AuthLayout` pages (login, register) are not covered. Hooks in a page leave their channels when the page unmounts.
4. **Guard server rendering.** Guard `configureEcho` and render components that use the hooks after mount: see [Server-side rendering](#server-side-rendering).
5. **Logout needs nothing extra.** The kits redirect to the Welcome page, which unmounts the components that use the hooks, so the hooks leave their channels. See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

Demo: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react) in [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app).

## Server-side rendering

Server-side rendering (SSR) renders your pages to HTML on the server before the browser takes over. It is on by default in the starter kits. The hooks need the browser, as in upstream, so SSR needs two guards: guard `configureEcho`, and render components that use the hooks after mount.

### Guard `configureEcho`

Run `configureEcho` only in the browser. In the app entry (`resources/js/app.tsx`):

```ts
// resources/js/app.tsx
import { configureEcho } from "@ably/laravel-echo-react";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
}
```

### Render components after mount

Render components that use the hooks inside Inertia's `WhenMounted`. It needs Inertia 3.8 or later, which needs React 19. If your project pins an older version, run `npm install @inertiajs/react@^3.8.0`. On React 18, use a mount guard of your own: see [React 18: your own mount guard](#react-18-your-own-mount-guard).

Put status widgets in `WhenMounted`. A `useEcho` call in a page component needs no `WhenMounted`: React hooks subscribe in effects, which do not run during server rendering. `useConnectionStatus` and `useSocketId` call `echo()` while rendering, so they need it.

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

### React 18: your own mount guard

Use this for projects that cannot use `WhenMounted`. Wrap the components that use the hooks in `<ClientOnly>`:

```tsx
import { useEffect, useState, type ReactNode } from "react";

function ClientOnly({ children }: { children: ReactNode }) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => setMounted(true), []);

    return mounted ? <>{children}</> : null;
}
```

### If SSR fails or you want it off

If an SSR render throws, Inertia 3 falls back to client-side rendering (set `ssr.throw_on_error` in `config/inertia.php` to throw instead). With Inertia 3 (`inertiajs/inertia-laravel` 3.x), you can also turn SSR off for some routes (`Inertia::withoutSsr([...])`, or `$withoutSsr` on `HandleInertiaRequests`) or for the whole app (`ssr.enabled` in `config/inertia.php`).

Demo: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react#server-side-rendering) shows this setup, and its [end-to-end test](https://github.com/ably-labs/laravel-broadcast-app/blob/main/e2e/specs/ssr.spec.ts) checks the server-rendered pages.

## API at a glance

| Hook                                                                                           | Use it to                                                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `useEcho(channel, event, callback, dependencies?, visibility?)`                                | Listen for events on a private channel, or on the `visibility` you pass (`"private"`, `"public"` or `"presence"`). |
| `useEchoPublic(channel, event, callback, dependencies?)`                                       | Listen for events on a public channel.                                                                             |
| `useEchoPresence(channel, event, callback, dependencies?)`                                     | Listen for events on a presence channel.                                                                           |
| `useEchoNotification(channel, callback, event?, dependencies?)`                                | Listen for Laravel notifications on a private channel.                                                             |
| `useEchoModel(model, id, events, callback, dependencies?)`                                     | Listen for model broadcast events.                                                                                 |
| `useChannel(channel, visibility?)`, `usePublicChannel(channel)`, `usePresenceChannel(channel)` | Get a channel without listening for events.                                                                        |
| `useConnectionStatus()`                                                                        | Get the connection status, updated on every change.                                                                |
| `useSocketId()`                                                                                | Get the socket ID, `undefined` until the connection is up.                                                         |

- `echo()` returns the Echo instance.
- `echoIsConfigured()` returns whether `configureEcho()` was called.

## Channel names on Ably

The hooks take the channel name your app uses, as upstream does. `useEcho("orders.1", …)` listens on the private channel `orders.1`. On Ably, the connector names that channel `private:orders.1`. Public channels get a `public:` prefix and presence channels a `presence:` prefix. Use the prefixed name in [Ably's dev console](https://ably.com/docs/tools).

### Leaving channels

`leaveChannel()` leaves only the channel of the hook's own visibility. So does the last component that uses the hook when it unmounts. `leave()` also leaves the private and presence channels of that name.

## Connection status

Read the connection status with the `useConnectionStatus` hook, or with `echo().connectionStatus()` outside components.

### `useConnectionStatus`

`useConnectionStatus` returns the status and updates it on every change. Use it in React components that show the live status:

```tsx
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

### Status values

- `"connected"`: connected to Ably.
- `"disconnected"`: not connected and not attempting to reconnect.
- `"connecting"`: initial connection attempt in progress.
- `"reconnecting"`: attempting to reconnect after a disconnection.
- `"failed"`: connection failed and won't retry.

On Ably the status maps from Ably's connection state (see the [connection status table](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#connection-status)). For example, Ably's `suspended` state shows as `"disconnected"` even though Ably keeps retrying.

`useConnectionStatus` and `useSocketId` subscribe through `echo().onConnectionChange()`, so they keep working after `echo().connect()`. As upstream, they stay on the Echo instance they started with if you call `configureEcho()` again.

Under server-side rendering, `useConnectionStatus` and `useSocketId` call `echo()` when the hook runs, so they need the browser. Render the component inside `WhenMounted`: see [Server-side rendering](#server-side-rendering).

Demo: [connection bar](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/connection-bar.tsx).

### Logout

As in upstream, there is nothing to call. Log out with a page visit that unmounts the components that use private and presence channels (the starter kits redirect to the Welcome page).

The hooks leave their channels when their component unmounts. A full page load then starts fresh as the new identity. Without a reload, a channel the old token already covers can attach under the old identity until the token renews.

Don't call `echo().leaveAllChannels()`, `echo().disconnect()` or `echo().connect()` while components that use the hooks are mounted. The hooks keep their channels bound to the old connection. Navigate away first, or do a full page load. Call `echo().connect()` only when none is mounted.

See [Logout without a page reload](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload).

### `useSocketId`

`useSocketId` returns the socket ID that Echo sends as the `X-Socket-Id` header. Laravel uses that header to skip the sender when you broadcast with `toOthers()`. It is `undefined` until the connection is up, and updates when it changes. In a component:

```tsx
import { useSocketId } from "@ably/laravel-echo-react";

function SocketId() {
    const socketId = useSocketId();

    return <span>{socketId ?? "not connected"}</span>;
}
```

### Socket ID with Inertia

`broadcast(...)->toOthers()` excludes the sender only when the request carries the `X-Socket-Id` header. Echo adds it for a global `axios`, but not for Inertia requests.

With Inertia 3.11 or later, register the socket ID once in the app entry (`resources/js/app.tsx`), next to `configureEcho` and inside the `typeof window` guard (see [Server-side rendering](#server-side-rendering)). Every Inertia request then carries the header. This adds to your existing entry file; keep the rest of it:

```ts
// resources/js/app.tsx
import { socketId } from "@inertiajs/react";
import { configureEcho, echo } from "@ably/laravel-echo-react";

if (typeof window !== "undefined") {
    configureEcho({ broadcaster: "ably" });
    socketId.resolveUsing(() => echo().socketId());
}
```

Older Inertia sends no `X-Socket-Id`, so upgrade it. The event also needs `InteractsWithSockets`: see [Guest client IDs and the socket ID](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#guest-client-ids-and-the-socket-id). `useSocketId()` stays useful to disable a send button until a socket ID exists.

## `useEcho` reference

Call these inside a function component. Fuller examples with Laravel server code follow in [Examples with Ably](#examples-with-ably).

### Listen on a private channel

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

### Type the payload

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

Presence shows who is connected to a channel. `usePresenceChannel` and `useEchoPresence` return the channel, not the members. Build the member list with `here()`, `joining()` and `leaving()` on the channel (see [Presence channels](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#presence-channels)). With Ably:

- `here()` runs again after every change, so it alone gives the current list.
- Members are per connection: a user with two tabs is present twice, so de-duplicate by `id`.
- `joining()` also fires when a member updates their data.
- `joining()` and `leaving()` also fire for your own other tabs and connections. Skip `member.id === user.id` if you don't want that.

See [presence members](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#unchanged-from-11) in UPDATING.md.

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

`listenForWhisper()` and `whisper()` send a message from one browser to the other clients on a private or presence channel, with no server code. Use the channel that `useChannel` returns.

Requirements:

- Whispers are Ably messages that the browser publishes, so the user's token needs the `publish` capability. A capability is what a token allows on a channel.
- [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) grants full capability by default.
- If a channel callback in `routes/channels.php` narrows it with `ably-capability`, keep `publish`, and also `presence` on presence channels.

Limit: send at most one whisper a second. See [Whisper: client events](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#whisper-client-events).

Remove the whisper listener when the component unmounts. The hook leaves the channel only after the last component that uses it has gone.

```tsx
import { useEffect, useState } from "react";
import { useChannel } from "@ably/laravel-echo-react";

type User = { id: number; name: string };

function Typing({ roomId, user }: { roomId: number; user: User }) {
    const { channel } = useChannel<"ably">(`chat.${roomId}`);
    const [typing, setTyping] = useState<string | null>(null);

    useEffect(() => {
        // channel() can be null until the hook's own effect has run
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

### Notifications: toast on invoice paid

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

Callback updates: `dependencies` defaults to `[]`, so the hook keeps the callback of the first render. Pass the values that the callback uses, for example `[userId]`, so it uses the new ones.

Demo: [invite listener](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/react/resources/js/components/chat/invite-listener.tsx).

### Model events: live record updates

`useEchoModel` takes the model name with its dots and the model ID, and listens on the private channel `App.Models.Post.<id>`. It adds the leading dot to each event name for you. Authorize the channel in `routes/channels.php`. See [Model broadcasting](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#model-broadcasting).

```ts
import { useEchoModel } from "@ably/laravel-echo-react";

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

Load the scripts in this order:

1. The `@ably/laravel-echo` IIFE (it provides the global `Echo`).
2. React (the global `React`).
3. This package's IIFE (it provides the global `EchoReact`).

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo-react@2/dist/echo-react.iife.js"></script>
<script>
    EchoReact.configureEcho({});
</script>
```

The file is also exported as `@ably/laravel-echo-react/iife`. It does not include `@ably/laravel-echo`, which it reads from the global `Echo`.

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
- Demo: the [React app](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react) in [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) (Laravel 13)
