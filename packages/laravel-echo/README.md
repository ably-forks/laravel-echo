# Laravel Echo for Ably (`@ably/laravel-echo`)

## Introduction

Echo is a JavaScript library. It subscribes your browser to channels and listens for the events your Laravel app broadcasts. With this package, Ably carries those events.

This package is Ably's fork of [Laravel Echo](https://github.com/laravel/echo). It is synced with upstream `laravel/echo` 2.x and keeps its public API, so the [Laravel broadcasting documentation](https://laravel.com/docs/broadcasting#client-side-installation) applies. It adds a native Ably connector, the `ably` broadcaster, built on Ably's [`@ably/pubsub-device`](https://www.npmjs.com/package/@ably/pubsub-device) SDK (Ably's browser SDK).

Which package do you need?

- **Blade or plain JavaScript:** this README is all you need.
- **React, Vue or Svelte:** install one of [`@ably/laravel-echo-react`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md), [`@ably/laravel-echo-vue`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md) or [`@ably/laravel-echo-svelte`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md) together with this package.

This README documents Ably only; Echo keeps upstream's other broadcasters in its code for upstream compatibility. To use Pusher, Reverb or Socket.IO, use upstream [`laravel/echo`](https://github.com/laravel/echo) and the [Laravel broadcasting documentation](https://laravel.com/docs/broadcasting#client-side-installation).

Working examples: the [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) Laravel 13 demo apps, for example [Blade with plain JavaScript](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/blade).

## Requirements

- **Server:** [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.0.0 or later (PHP 8.1 or later, Laravel 8 to 13, the same range as 1.x). With the `ably` broadcaster, Echo 2.x and [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x work only with each other, so upgrade both together.
- **Node.js 22 or later** to install and build your app, not in the browser. Echo and `@ably/pubsub-device` v3 both declare it in `engines`.
- **A bundler that understands ES2022 syntax**, for example Vite, webpack 5 with a current Babel or SWC, or esbuild.

Older stacks and unsupported setups:

- **Upgrading from 1.x?** See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200).
- Apps that stay on [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.x stay on `@ably/laravel-echo` 1.1.x (see [Staying on 1.x](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#staying-on-1x)).
- On PHP 7.2 to 8.0 or Laravel 6 or 7, use [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.0.x with `@ably/laravel-echo` 1.0.x.
- Laravel's built-in `ably` broadcaster is not supported: see [Not supported: Laravel's built-in `ably` broadcaster](#not-supported-laravels-built-in-ably-broadcaster).

## Installation

Run this in your Laravel project root:

```bash
npm install @ably/laravel-echo
```

`pnpm add @ably/laravel-echo` and `yarn add @ably/laravel-echo` work too. Then create the Echo instance: see [Setup](#setup).

`@ably/pubsub-device` is a dependency of this package and is installed with it. You don't need to install `ably` or `@ably/pubsub-device` yourself, and Echo never reads a global `Ably`.

### Without a bundler (script tag)

Without a bundler, load the IIFE build. It includes `@ably/pubsub-device`, so no other Ably script is needed. Put this in your Blade layout (for example `resources/views/layouts/app.blade.php`) before your own scripts:

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<script>
    window.Echo = new Echo({});
</script>
```

The global `Echo` is the Echo class, as in 1.x. Upstream's form `new Echo.default({})` also works, and `Echo.Channel`, `Echo.Connector` and `Echo.EventFormatter` are there too. The file is also exported as `@ably/laravel-echo/iife`.

## Setup

### Server configuration

On the server, [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) reads these keys from `.env`. The key stays on the server: the browser gets short-lived tokens from `/broadcasting/auth`.

```dotenv
BROADCAST_CONNECTION=ably
ABLY_KEY=your-ably-api-key

# Optional custom Ably endpoint: set both to the same value,
# and rebuild the front end after changing it
# ABLY_ENDPOINT=
# VITE_ABLY_ENDPOINT="${ABLY_ENDPOINT}"
```

Add the `ably` connection to `config/broadcasting.php`:

```php
// config/broadcasting.php
'ably' => [
    'driver' => 'ably',
    'key' => env('ABLY_KEY'),
    'endpoint' => env('ABLY_ENDPOINT'),
],
```

An empty `ABLY_KEY` throws error 40103 on every request, because Laravel resolves the `ably` driver when it loads `routes/channels.php` during boot. The package ships no config file, and the `ABLY_*` names are only a convention. The other options (`token_expiry`, `disable_public_channels`, `sync_server_time` and `guest_id_prefix`) are in the [laravel-broadcaster README](https://github.com/ably/laravel-broadcaster#readme).

### Create the Echo instance

Create the Echo instance in your application's JavaScript, in `resources/js/bootstrap.js` (or `resources/js/echo.js`):

```js
// resources/js/bootstrap.js
import Echo from "@ably/laravel-echo";

window.Echo = new Echo({});
```

`broadcaster` defaults to `"ably"`, the native Ably connector, so you can omit it (upstream requires it). `new Echo({ broadcaster: "ably" })` works the same.

Then build your assets, for example with `npm run dev`.

If this file already configures Pusher or Reverb, see [Coming from Pusher or upstream Echo](#coming-from-pusher-or-upstream-echo). These options of `@ably/laravel-echo` stay valid, if you set them:

- `authEndpoint`, `auth.headers`, `csrfToken` and `bearerToken` configure Echo's token request (see [Authorization endpoint](#authorization-endpoint)). They are ignored if you pass `requestTokenFn` or `client`.
- `namespace` sets the event-name prefix (default `App.Events`).
- `withoutInterceptors` turns off the `X-Socket-Id` header on your requests.

### Ably client options

You can skip this section: the defaults work.

Echo connects to Ably's default endpoint. Set `endpoint` only if you use a custom domain, a dedicated cluster or a sandbox (`nonprod:<name>`). Echo reads no environment variable itself; your build passes the value:

```js
window.Echo = new Echo({ endpoint: import.meta.env.VITE_ABLY_ENDPOINT });
```

Vite only exposes variables that start with `VITE_`. An undefined or empty value keeps the default. The server side is configured in [laravel-broadcaster](https://github.com/ably/laravel-broadcaster), see its [README](https://github.com/ably/laravel-broadcaster#readme).

Every option that is not an Echo option is passed to Ably as a [client option](https://ably.com/docs/api/realtime-sdk#client-options), for example:

```js
window.Echo = new Echo({
    // Ably client options
    echoMessages: true, // Echo sets this to false; this line overrides it
    queueMessages: true, // default: true
    disconnectedRetryTimeout: 15000, // retry after 15 s in the disconnected state
    suspendedRetryTimeout: 30000, // retry after 30 s in the suspended state
});
```

Don't use Ably's own auth options (`authUrl`, `authCallback`, `key`, …): Echo already gets its tokens from your Laravel server. The full list of Echo options is in [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200).

### Authorization endpoint

Echo asks your Laravel server for a short-lived Ably token at `/broadcasting/auth` (the "token request"). To use another URL, set `authEndpoint` (Laravel's [Authorizing Channels](https://laravel.com/docs/broadcasting#authorizing-channels) covers the `/broadcasting/auth` route):

```js
window.Echo = new Echo({
    // only needed for another URL; the value shown is the default
    authEndpoint: "/broadcasting/auth", // relative or absolute URL of your Laravel server
});
```

In Laravel 11 and later, `withRouting(channels: ...)` in `bootstrap/app.php` registers `/broadcasting/auth` (`php artisan install:broadcasting` adds it).

#### CSRF

- In Laravel 13 the route needs no CSRF token: `BroadcastManager` removes the `PreventRequestForgery` middleware from it.
- Echo still sends an `X-CSRF-TOKEN` header when it finds a token (`window.Laravel.csrfToken`, the `csrfToken` option or the `csrf-token` meta tag).
- A custom auth route that runs CSRF middleware returns 419 when that token is outdated: see [A 419 on the token request](#a-419-on-the-token-request).

### API token authentication

If you authenticate with an API token (for example a Sanctum API token), point `authEndpoint` at your API route and send the token in `auth.headers`. Session-cookie apps need neither:

```js
window.Echo = new Echo({
    authEndpoint: "/api/broadcasting/auth",
    auth: {
        headers: {
            Authorization: `Bearer ${token}`,
        },
    },
});
```

`bearerToken` is the shorter form of the same header:

```js
window.Echo = new Echo({
    authEndpoint: "/api/broadcasting/auth",
    bearerToken: token,
});
```

<a id="authorizing-channels-with-your-own-request-sanctum"></a>

#### Full control with `requestTokenFn`

If you need full control of the token request, pass `requestTokenFn` instead. Laravel's [Sanctum documentation](https://laravel.com/docs/sanctum#authorizing-private-broadcast-channels) authorizes channels through an API route with a custom `authorizer` (Pusher's hook for the same job). With Ably, pass `requestTokenFn` instead.

```js
// resources/js/bootstrap.js
import axios from "axios";
import Echo from "@ably/laravel-echo";

window.Echo = new Echo({
    requestTokenFn: async (channelName, existingToken) => {
        const res = await axios.post("/api/broadcasting/auth", {
            channel_name: channelName,
            token: existingToken,
        });
        return res.data; // { token, info? }
    },
});
```

- `channelName` is `null` for the connection token, and `existingToken` is `null` until Echo has a token.
- The function must resolve with your server's token response, `{ token, info? }`.
- Don't wrap it in try/catch: Echo handles errors. Each call times out after 30 s.

### TypeScript

The package doesn't declare `window.Echo`. Declare it in `resources/js/echo.d.ts` or in your existing global types file (see also [TypeScript](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#typescript)):

```ts
// resources/js/echo.d.ts
import type Echo from "@ably/laravel-echo";

declare global {
    interface Window {
        Echo: Echo<"ably">;
    }
}
```

### Starter kits (Inertia)

Using a Laravel starter kit with `php artisan install:broadcasting`? Follow the starter-kit steps for [React](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md#laravel-starter-kits-inertia), [Vue](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md#laravel-starter-kits-inertia) or [Svelte](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md#laravel-starter-kits-inertia).

### Login and logout without a page reload

Echo switches to the new user, or to a guest (a visitor who is not signed in), without a page reload.

- **Login:** Echo reconnects as the new user.
- **Logout:** like upstream Echo with Pusher or Reverb, Echo does nothing on logout. The old user keeps the page's channels until the next token renewal (at most `token_expiry`, 8 hours by default). Then Echo reconnects as a guest (same Ably client, fresh connection).
- **Log out cleanly with the React, Vue or Svelte hooks:** use a page visit that unmounts the components using private and presence channels (the starter kits redirect to the Welcome page).
- **Log out cleanly without the hooks:** a full page load needs nothing; otherwise call `window.Echo.connect()` after the logout request completes.

See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload) for the details and the warning about calling `leaveAllChannels()`, `disconnect()` or `connect()` while hooks are mounted, and [login, user switches, other tabs and your own Ably client](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#login-user-switch-and-logout-in-the-same-page).

### Server-side rendering

Echo needs the browser. If your app renders on the server (server-side rendering, SSR, for example Inertia SSR), create Echo only in the browser:

```js
if (typeof window !== "undefined") {
    window.Echo = new Echo({});
}
```

The framework packages have the full guidance, including `WhenMounted` for components that use the hooks: [React](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md), [Vue](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md) and [Svelte](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md).

## Channels and events

The examples use the names from the Laravel documentation (`orders.{orderId}`, `chat.{roomId}`, `InvoicePaid`). The [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) demo has a full working example for each one, with different names.

Ably channel names are prefixed `public:`, `private:` or `presence:`: see [Channel names on Ably](#channel-names-on-ably).

### Queue worker

Events that implement `ShouldBroadcast` are queued, so nothing is broadcast until a queue worker runs: start `php artisan queue:work`, or implement `ShouldBroadcastNow` to broadcast during the request.

### Public and private channels

Public channel: return `[new Channel('orders')]` from `broadcastOn()`.

```js
// resources/js/bootstrap.js (or any script that runs after Echo is created)
// Public channel: anyone can listen, including guests
window.Echo.channel("orders").listen("OrderShipped", (e) => {
    console.log(e.order);
});

// Private channel: the user must be authorized in routes/channels.php
window.Echo.private(`orders.${orderId}`).listen("OrderShipped", (e) => {
    console.log(e.order);
});
```

On the server, the event names the channel and `routes/channels.php` authorizes the user (imports are the Laravel defaults, omitted):

```php
// app/Events/OrderShipped.php
class OrderShipped implements ShouldBroadcast
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(public Order $order) {}

    public function broadcastOn(): array
    {
        return [new PrivateChannel('orders.'.$this->order->id)];
    }
}
```

```php
// routes/channels.php
Broadcast::channel('orders.{orderId}', function (User $user, int $orderId) {
    return $user->id === Order::findOrNew($orderId)->user_id;
});
```

`listen("OrderShipped")` matches `App\Events\OrderShipped` (the `namespace` option sets the prefix). If the event defines `broadcastAs()`, listen with a leading dot: `.listen(".order.shipped", ...)`.

Demo: [public and private rooms](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/rooms.js), [the server-side event](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/app/Events/PrivateMessageEvent.php) and [`routes/channels.php`](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/routes/channels.php).

### Presence channels

```js
window.Echo.join(`chat.${roomId}`)
    .here((members, err) => {
        if (err) return console.error(err);
        showMembers(members); // the full list, again after every change
    })
    .joining((member) => notify(`${member.name} joined`))
    .leaving((member) => notify(`${member.name} left`))
    .error((err) => console.error(err));
```

```php
// routes/channels.php
Broadcast::channel('chat.{roomId}', function (User $user, int $roomId) {
    if ($user->canJoinRoom($roomId)) {
        return ['id' => $user->id, 'name' => $user->name];
    }
});
```

Each member is the array that the channel callback returns. Ably behaviour to know:

- `here()` runs again after every change, so you can render the member list from `here()` alone.
- Members are per connection: a user with two tabs is present twice, so de-duplicate by `id`.
- `joining()` also fires when a member updates their data.
- `joining()` and `leaving()` also fire for your own other tabs and connections. Skip `member.id === user.id` if you don't want that. See [presence members](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#unchanged-from-11) in UPDATING.md.

Demo: [the online list](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/online.js).

### Whisper: client events

`whisper()` sends a message from one browser to the other clients on a private or presence channel, and `listenForWhisper()` receives it. A typing indicator is the usual use:

```js
const channel = window.Echo.private(`chat.${roomId}`);

channel.listenForWhisper("typing", (e) => {
    if (e.id !== user.id) showTyping(e.name); // ignore your own other tabs
});

let last = 0;
input.addEventListener("keydown", () => {
    if (Date.now() - last < 1000) return; // at most one whisper a second
    last = Date.now();
    channel.whisper("typing", { id: user.id, name: user.name });
});
```

Whispers are Ably messages that the browser publishes, so the user's token needs the `publish` capability. (A token's capability is the list of things its holder may do on Ably: subscribe, publish, presence.) [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) grants full capability by default (`['*']`). If a channel callback in `routes/channels.php` narrows it with `ably-capability`, keep `publish` for whispers, and also `presence` on presence channels. See the [laravel-broadcaster README](https://github.com/ably/laravel-broadcaster#readme).

The `chat.{roomId}` route above authorizes this private channel too. Private and presence channels are separate Ably channels (see [Channel names on Ably](#channel-names-on-ably)), so a whisper on `private:chat.1` doesn't reach a subscriber that only joined `presence:chat.1`. To get a callback for each whisper, see [Whisper acknowledgements](#whisper-acknowledgements).

Demo: [typing indicator](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/typing.js) and [whisper in the room](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/rooms.js).

#### Whisper acknowledgements

`whisper()` on a private or presence channel takes an optional callback, called with `null` on success or with the error:

```js
const privateChannel = window.Echo.private(`chat.${roomId}`);

privateChannel.subscribed(() => {
    privateChannel.whisper("typing", { name: "Jonny" }, (err) => {
        if (err) {
            console.log("whisper failed with error " + err);
        } else {
            console.log("whisper succeeded");
        }
    });
});
```

### Notifications

```js
window.Echo.private(`App.Models.User.${userId}`).notification(
    (notification) => {
        if (notification.type === "App\\Notifications\\InvoicePaid") {
            showToast(`Invoice ${notification.invoice_id} was paid`);
        }
    },
);
```

```php
// app/Notifications/InvoicePaid.php
class InvoicePaid extends Notification
{
    public function __construct(public Invoice $invoice) {}

    public function via(object $notifiable): array
    {
        return ['broadcast'];
    }

    public function toBroadcast(object $notifiable): BroadcastMessage
    {
        return new BroadcastMessage(['invoice_id' => $this->invoice->id]);
    }
}

// routes/channels.php (Laravel's default)
Broadcast::channel('App.Models.User.{id}', function (User $user, int $id) {
    return (int) $user->id === (int) $id;
});

// send it
$user->notify(new InvoicePaid($invoice));
```

The payload is your `toBroadcast()` data plus `id` and `type`. Broadcast notifications are queued, so run a queue worker, or call `->onConnection('sync')` on the `BroadcastMessage`. To stop listening, call `stopListeningForNotification(callback)`. To let the browser only subscribe on this channel, return `['ably-capability' => ['subscribe']]` from the channel callback instead of `true`.

Demo: [the invite listener](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/invite.js) and [the notification class](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/app/Notifications/RoomInvite.php).

### Model broadcasting

Events that Laravel broadcasts for a model (the `BroadcastsEvents` trait) are named after the model and the action, so listen with a leading dot to skip the namespace:

```js
window.Echo.private(`App.Models.Post.${postId}`).listen(".PostUpdated", (e) => {
    console.log(e.model);
});
```

Authorize the channel in `routes/channels.php`, for example `Broadcast::channel('App.Models.Post.{id}', ...)`. See [model broadcasting](https://laravel.com/docs/13.x/broadcasting#model-broadcasting) in the Laravel documentation. The demo apps have no model events.

### Leaving channels

```js
window.Echo.leave("orders.1"); // leaves public:orders.1, private:orders.1 and presence:orders.1
window.Echo.leaveChannel("private:orders.1"); // leaves only that channel
```

`leave()` takes the name you used and leaves all three variants. `leaveChannel()` takes the full name, or a name plus the visibility. See [Channel names on Ably](#channel-names-on-ably).

### Showing the connection status

Show the connection status with `connectionStatus()` and `onConnectionChange()`: see [Connection status](#connection-status). Demo: [a status banner](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/index.js).

## Guest client IDs and the socket ID

A client ID identifies the user of an Ably connection. A guest is a visitor who is not signed in. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives every guest a client ID for the session (see [Guest client ids](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#guest-client-ids)), so every Ably connection has one.

Guests can listen on public channels. Private and presence channels return 403 until the user signs in. Demo: [the broadcast auth tests](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/tests/Feature/BroadcastAuthTest.php).

### Socket ID

`socketId()` returns the socket ID that Echo sends to your server as the `X-Socket-Id` header (with axios, jQuery, Vue Resource and Turbo). For Ably it encodes the connection key and the client ID, guests included. It is `undefined` until the connection is up, and no `X-Socket-Id` header is sent before that. `broadcast(...)->toOthers()` still excludes only the sending connection.

The event must use `InteractsWithSockets` and be sent with `broadcast(...)->toOthers()`. Demo: [the request helper](https://github.com/ably-labs/laravel-broadcast-app/blob/main/apps/blade/resources/js/chat/api.js).

- **Global `axios`:** Echo's interceptor adds `X-Socket-Id` to every request, if `axios` exists before Echo is created. Nothing else is needed.
- **`fetch`:** send the header yourself, as the [Laravel documentation](https://laravel.com/docs/broadcasting#only-to-others) describes:

    ```js
    const socketId = window.Echo.socketId(); // undefined until connected

    await fetch("/messages", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": document.querySelector('meta[name="csrf-token"]')
                .content,
            ...(socketId ? { "X-Socket-Id": socketId } : {}),
        },
        body: JSON.stringify({ body: text }),
    });
    ```

- **Inertia 3.11 or later:** register the socket ID once in the app entry, inside the `typeof window` guard, with `socketId.resolveUsing(() => echo().socketId())`. `socketId` is exported from `@inertiajs/react`, `@inertiajs/vue3` and `@inertiajs/svelte`, and `echo()` from the matching `@ably/laravel-echo-*` package. See the [React](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md), [Vue](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md) and [Svelte](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md) READMEs. Older Inertia sends no `X-Socket-Id`, so upgrade it.

## Connection status

`connectionStatus()` returns the status of the connection as one of `"connected"`, `"connecting"`, `"reconnecting"`, `"disconnected"` or `"failed"`, as in upstream Echo:

```js
const status = window.Echo.connectionStatus();
```

The Ably connector maps Ably's [connection states](https://ably.com/docs/connect/states) to it:

| Ably connection state | `connectionStatus()`                                                     |
| --------------------- | ------------------------------------------------------------------------ |
| `initialized`         | `"connecting"`, or `"disconnected"` if `autoConnect` is `false`          |
| `connecting`          | `"connecting"`; `"reconnecting"` once this connection has been connected |
| `connected`           | `"connected"`                                                            |
| `disconnected`        | `"connecting"`; `"reconnecting"` once this connection has been connected |
| `suspended`           | `"disconnected"` (Ably keeps retrying, by default every 30 s)            |
| `closing`, `closed`   | `"disconnected"`                                                         |
| `failed`              | `"failed"`                                                               |

To be told about changes, use `onConnectionChange()`. It returns a function that unsubscribes. The callback is not called when you subscribe, only when the status (or, with Ably, the socket ID) changes:

```js
const unsubscribe = window.Echo.onConnectionChange((status) => {
    console.log(`Echo is ${status}`);
});

// later
unsubscribe();
```

Use `window.Echo.onConnectionChange()`: it is specific to this fork and is the recommended API. It survives `window.Echo.connect()`: the callbacks move to the new connection and get its status once. Upstream's `window.Echo.connector.onConnectionChange()` also works, but stops at `window.Echo.connect()`, which replaces the connector.

### Raw Ably state

For the raw Ably state, use the Ably client:

```js
console.log(window.Echo.connector.ably.connection.state);

window.Echo.connector.ably.connection.on((stateChange) => {
    if (stateChange.current === "connected") {
        console.log("connected to Ably");
    }
});
```

A catch-all Ably listener like this one runs before Echo updates its own status. If it reads `connectionStatus()` during the brief `failed` (40102) of a user switch, it sees `"failed"`. `onConnectionChange()` callbacks get the right status.

### Login, logout and 40102

When the user changes (login, logout, user switch), Ably briefly reports `failed` (40102) while Echo reconnects with the new client ID. Echo reports that as `"reconnecting"` (or `"connecting"` before the first connection), for at most 1 s if the connection stays `failed`.

Ably's own logger also prints this 40102 (and one line per attached channel) to the browser console. Those lines come from ably-js and are expected; to change them, pass `logLevel` or `logHandler` in the Echo options (lowering `logLevel` hides all of Ably's error logs, not only these). See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#ablys-console-lines-during-a-login-or-user-switch).

## Channel names on Ably

The Ably connector prefixes channel names with their visibility:

```js
const publicChannel = window.Echo.channel("channel1");
console.log(publicChannel.name); // public:channel1

const privateChannel = window.Echo.private("channel2");
console.log(privateChannel.name); // private:channel2

const presenceChannel = window.Echo.join("channel3");
console.log(presenceChannel.name); // presence:channel3
```

- Use these names to [watch the channels in Ably's dev console](https://ably.com/docs/tools).
- Use them to leave a channel: `window.Echo.leaveChannel(privateChannel.name)`.
- A Pusher-style or bare name such as `leaveChannel("private-channel2")` or `leaveChannel("channel2")` throws `Error leaving private-channel2, name should be prefixed with either "public:", "private:" or "presence:"`. Pass the full name, use `window.Echo.leave("channel2")`, or pass the visibility as below.
- Or pass the visibility instead (specific to this fork): `window.Echo.leaveChannel("channel2", "private")`.
- To get the connector's full channel name for a name and a visibility (specific to this fork), use `window.Echo.connectorChannelName("channel2", "private")`. It returns `private:channel2` with the Ably connector.

The names in `routes/channels.php` do not change; only the names in Ably do. Mobile apps, webhooks and other clients that read the same channels must use `private:channel2`, not `private-channel2`. The [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) README has more on [migrating from Pusher-compatible broadcasters](https://github.com/ably/laravel-broadcaster#migrating-from-pusherpusher-compatible-broadcasters).

### Encrypted private channels

Encrypted private channels are not supported with the Ably broadcaster: `window.Echo.encryptedPrivate("channel2")` throws `Encrypted private channels are not supported with the Ably broadcaster`. `private()` works, but the messages are not end-to-end encrypted; if you need that, encrypt the payload in your own code.

## Troubleshooting

Echo logs the hints below to the browser console: the auth endpoint hints once per page, the MAU hints once per error code and connector. Start with the error table, then see the details.

### Error codes

| Code  | Meaning                                                                                     | Fix                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 403   | The connection token request was refused                                                    | [The connection token request gets a 403](#the-connection-token-request-gets-a-403)                                                                                 |
| 419   | A custom auth route runs CSRF middleware and Echo's CSRF token is outdated                  | Refresh the token, or reload the page; see [CSRF tokens and 419 errors](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#csrf-tokens-and-419-errors) |
| 40102 | Ably reports it briefly while Echo reconnects after a login, logout or user switch          | Expected; see [Connection status](#connection-status)                                                                                                               |
| 40103 | `ABLY_KEY` is empty on the server, thrown as soon as the `ably` driver is resolved          | Set `ABLY_KEY`; see [Server configuration](#server-configuration)                                                                                                   |
| 40161 | A channel with the Identified rule refused a client without a client ID                     | Use [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x, which always issues client IDs                                                          |
| 40167 | The connection declared itself as a server-side client, but the token has no matching claim | Fix token issuing on your server; it is not a browser issue                                                                                                         |
| 40168 | MAU pricing and an Ably SDK version that is not compatible with it                          | Install a single, up-to-date `@ably/pubsub-device`                                                                                                                  |
| 40169 | MAU pricing, and the connection has no client ID                                            | [40169 on MAU-billed Ably accounts](#40169-on-mau-billed-ably-accounts)                                                                                             |
| 40400 | A Pusher-only `key` option was passed to Ably, which parses it as an API key                | Remove it; see [Remove Pusher-only options](#remove-pusher-only-options)                                                                                            |

### The connection token request gets a 403

The hint starts with `@ably/laravel-echo: the auth endpoint refused the connection token request (HTTP 403).` A 403 on the connection token request usually means the wrong broadcaster answered. (The request has no channel name, and [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives guests a token too.) The causes:

1. **Laravel's built-in `ably` broadcaster handles the request** (most likely). It refuses every request without a channel name. Install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x and [check that it is active](#check-which-broadcaster-driver-is-active).
2. **A middleware on the broadcasting auth route denied the request.**
3. **The token that Echo presented could not be re-signed**, for example a malformed token or one from another app. This is rare.

### A 419 on the token request

A 419, not a 403, means your auth route runs CSRF middleware and the CSRF token that Echo sent is outdated (Laravel's default broadcasting routes don't check it from Laravel 8.16 on): refresh the CSRF token before you create Echo, or reload the page (see [CSRF tokens and 419 errors](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#csrf-tokens-and-419-errors)).

### Check which broadcaster driver is active

The built-in driver can be active although [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) is installed, when the package's service provider is not registered, or registered too late. On Laravel 13.41.0 and later this fails silently on the server: Laravel falls back to its built-in Pusher-protocol driver, and Echo's connection token request gets the 403 above.

To check which driver is active, run `php artisan tinker`, then:

```php
get_class(Broadcast::connection('ably'));
```

It must return `Ably\LaravelBroadcaster\AblyBroadcaster`. If not, look for these causes:

- **The package is in `dont-discover`:** remove `ably/laravel-broadcaster` (or `*`) from `extra.laravel.dont-discover` in your `composer.json`.
- **`bootstrap/cache/packages.php` is stale**, for example after `composer install --no-scripts`: run `php artisan package:discover`.
- **The broadcaster was resolved before the package's provider booted**, for example by another package's service provider: define your channels in `routes/channels.php` or in your app's own service providers, which run after package providers.

### The auth endpoint returned a Pusher-protocol response

The hint starts with `@ably/laravel-echo: the auth endpoint returned a Pusher-protocol response`. Your auth endpoint answered with `{"auth": "key:signature"}`, the response of Laravel's built-in `ably` broadcaster, instead of an Ably token. Install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x and [check that it is active](#check-which-broadcaster-driver-is-active).

### 40169 on MAU-billed Ably accounts

On an Ably account billed by monthly active users (MAU), every connection needs a client ID. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x always issues one, also to guests. If a connection still has none, it fails with 40169 and Echo logs:

> Your Ably account uses MAU pricing, which requires every client on an end user's device to have a clientId, but this connection has none. Use laravel-broadcaster v2, which always issues guest client ids, or make sure your auth endpoint returns a token with a clientId.

This happens when the token does not come from [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x, for example from your own `requestTokenFn` endpoint.

## Coming from Pusher or upstream Echo

### Remove Pusher-only options

If your Echo setup already configures Pusher or Reverb, replace those options with the snippet in [Create the Echo instance](#create-the-echo-instance) (see [Migrating from Pusher or Reverb](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#migrating-from-pusher-or-reverb)).

Remove Pusher-only options such as `key`, `cluster`, `wsHost`, `wsPort`, `wssPort`, `forceTLS`, `enabledTransports`, `Pusher`, `authorizer`, `channelAuthorization` and `userAuthentication`. Echo passes most of them to Ably, which ignores them (Echo drops `host` and `userAuthentication`). The exception is `key`, which Ably parses as an API key and fails with error 40400 (see [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#pusher-only-options)).

### Migrating from Pusher: connection code

`Echo.connector.pusher` does not exist with the Ably connector, so code that calls `Echo.connector.pusher.connection...` throws a `TypeError`:

- `connection.bind("connected" | "state_change", callback)` becomes `window.Echo.onConnectionChange(callback)`, or `window.Echo.connector.ably.connection.on(...)`.
- `connector.pusher.connection.socket_id` becomes `window.Echo.socketId()`.
- `channel.subscription` becomes `channel.channel`, the Ably channel. It has no `bind()`: use the Echo channel's `listen(event, callback)`, or the Ably channel's `subscribe(event, callback)`.
- `listen()` callbacks receive `(data, metadata)`; Ably's `subscribe()` callback receives one message object with `data`.
- `pusher:subscription_error` becomes the channel's `.error(callback)`.

Pusher's `bind("connected", callback)` fires for one state, and its `state_change` callback receives `{ previous, current }`. `onConnectionChange(callback)` receives only the new status, for every status (`"connected"`, `"connecting"`, `"reconnecting"`, `"disconnected"` and `"failed"`), so check it:

```js
window.Echo.onConnectionChange((status) => {
    if (status === "connected") {
        // ...
    }
});
```

`onConnectionChange` is not called for the current status when you subscribe, so code that should also run when Echo is already connected can check `window.Echo.connectionStatus()` once. If you need the previous status for transition logic, keep it in a variable and update it in the callback.

Ably's connection states map to these statuses as described in [Connection status](#connection-status).

### Upstream's `ably` broadcaster

In upstream `laravel-echo`, `broadcaster: "ably"` is a Pusher-protocol connection to Ably's Pusher adapter. In this package, `ably` is the native Ably connector, which needs [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) on the server. To keep upstream's behaviour, use upstream `laravel-echo` with `broadcaster: "pusher"` and `wsHost: "realtime-pusher.ably.io"`.

### Not supported: Laravel's built-in `ably` broadcaster

`@ably/laravel-echo` needs [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x on the server. Laravel also ships a built-in `ably` broadcast driver (`AblyBroadcaster`, and `Ably2Broadcaster` on Laravel 13). It speaks the Pusher protocol: it returns `{"auth": "key:signature"}` instead of an Ably token, and refuses requests without a channel name. It does not work with this package.

- If you use the built-in driver, use upstream `laravel-echo` with `pusher-js`, `broadcaster: "pusher"` and `wsHost: "realtime-pusher.ably.io"`.
- To use this package, install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x. It replaces the built-in driver for every connection with `'driver' => 'ably'`. See [Laravel's built-in `ably` driver](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#laravel-built-in-ably-driver) in its UPDATING.md.

## Further documentation

- Demo apps: [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app), Laravel 13 demo apps, with [Blade and plain JavaScript](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/blade) as the closest match to this package
- [Laravel broadcasting](https://laravel.com/docs/broadcasting)
- [Ably documentation](https://ably.com/docs)
- [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md) and [CHANGELOG-ABLY.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CHANGELOG-ABLY.md)
- [Contributing](https://github.com/ably-forks/laravel-echo/blob/2.x/CONTRIBUTING.md)
- [Support](https://github.com/ably-forks/laravel-echo/blob/2.x/.github/SUPPORT.md)
- [Security policy](https://github.com/ably-forks/laravel-echo/blob/2.x/.github/SECURITY.md): report vulnerabilities as described there

## License

Laravel Echo is open-sourced software licensed under the [MIT license](https://github.com/ably-forks/laravel-echo/blob/2.x/LICENSE.md).
