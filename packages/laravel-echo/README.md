# Laravel Echo for Ably (`@ably/laravel-echo`)

## Introduction

This package is Ably's fork of [Laravel Echo](https://github.com/laravel/echo). It is synced with upstream `laravel/echo` 2.x and keeps its public API, so the [Laravel broadcasting documentation](https://laravel.com/docs/broadcasting#client-side-installation) applies. It adds a native Ably connector, the `ably` broadcaster, built on Ably's [`@ably/pubsub-device`](https://www.npmjs.com/package/@ably/pubsub-device) SDK.

For React, Vue and Svelte, use [`@ably/laravel-echo-react`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md), [`@ably/laravel-echo-vue`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md) or [`@ably/laravel-echo-svelte`](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md) together with this package.

Echo keeps upstream's other broadcasters in its code for upstream compatibility, but this README does not document them. To use Pusher, Reverb or Socket.IO, use upstream [`laravel/echo`](https://github.com/laravel/echo) and the [Laravel broadcasting documentation](https://laravel.com/docs/broadcasting#client-side-installation).

> **Upgrading from 1.x?** See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#1x--200).

Working examples: the [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) Laravel 13 demo apps, for example [Blade with plain JavaScript](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/blade).

## Requirements

- **Server:** [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.0.0 or later. With the `ably` broadcaster, Echo 2.x works only with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x, and the reverse, so upgrade both together. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x supports PHP 8.1 or later and Laravel 8 to 13, the same range as 1.x.
    - Apps that stay on [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.x stay on `@ably/laravel-echo` 1.1.x (see [Staying on 1.x](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#staying-on-1x)).
    - On PHP 7.2 to 8.0 or Laravel 6 or 7, use [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.0.x with `@ably/laravel-echo` 1.0.x.
    - Laravel's built-in `ably` broadcaster is not supported: see [below](#not-supported-laravels-built-in-ably-broadcaster).
- **Node.js 22 or later** to install and build your app. This is the `engines` field of Echo and of `@ably/pubsub-device` v3. It affects build machines and CI, not browsers.
- **A bundler that understands ES2022 syntax**, for example Vite, webpack 5 with a current Babel or SWC, or esbuild.

## Installation

```bash
npm install @ably/laravel-echo
```

(`pnpm add @ably/laravel-echo` and `yarn add @ably/laravel-echo` work too.)

`@ably/pubsub-device` is a dependency of this package and is installed with it. You don't need to install `ably` or `@ably/pubsub-device` yourself, and Echo never reads a global `Ably`.

## Setup

Create the Echo instance in your application's JavaScript, for example in `resources/js/bootstrap.js` or `resources/js/echo.js`. If that file holds a Pusher or Reverb configuration, replace its Pusher-only options with the snippet below and see [Migrating from Pusher or Reverb](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#migrating-from-pusher-or-reverb). Keep the options `@ably/laravel-echo` uses, if you set them: `authEndpoint`, `auth.headers`, `csrfToken` and `bearerToken` configure Echo's token request to `/broadcasting/auth` (ignored if you pass `requestTokenFn` or `client`); `namespace` sets the event-name prefix (default `App.Events`); `withoutInterceptors` turns off the `X-Socket-Id` header on your requests:

```js
import Echo from "@ably/laravel-echo";

window.Echo = new Echo({});
```

`broadcaster` is optional in this fork and defaults to `"ably"`, the native Ably connector (upstream requires it). `new Echo({ broadcaster: "ably" })` works the same.

Echo requests tokens from `/broadcasting/auth` by default. To use another URL, set `authEndpoint`; see [customizing the authorization endpoint](https://laravel.com/docs/broadcasting#customizing-the-authorization-endpoint):

```js
window.Echo = new Echo({
    authEndpoint: "/broadcasting/auth", // relative or absolute URL of your Laravel server
});
```

**Ably endpoint.** Echo connects to Ably's default endpoint. Set `endpoint` only if you use a custom domain, a dedicated cluster or a sandbox (`nonprod:<name>`). Echo reads no environment variable itself; your build passes the value:

```js
window.Echo = new Echo({ endpoint: import.meta.env.VITE_ABLY_ENDPOINT });
```

Vite only exposes variables that start with `VITE_`. An undefined or empty value keeps the default. The server side is configured in [laravel-broadcaster](https://github.com/ably/laravel-broadcaster), see its [README](https://github.com/ably/laravel-broadcaster#readme).

Every option that is not an Echo option is passed to Ably as a [client option](https://ably.com/docs/api/realtime-sdk#client-options), for example:

```js
window.Echo = new Echo({
    // Ably client options
    echoMessages: true, // Echo sets it to false itself; this overrides it
    queueMessages: true, // default: true
    disconnectedRetryTimeout: 15000, // retry after 15 s in the disconnected state
    suspendedRetryTimeout: 30000, // retry after 30 s in the suspended state
});
```

Don't use Ably's own auth options (`authUrl`, `authCallback`, `key`, …): Echo already gets its tokens from your Laravel server. The full list of Echo options is in [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#echo-options-in-200).

Remove Pusher-only options such as `key`, `cluster`, `wsHost`, `wsPort`, `wssPort`, `forceTLS`, `enabledTransports`, `Pusher`, `authorizer`, `channelAuthorization` and `userAuthentication`. Echo passes most of them to Ably, which ignores them (Echo drops `host` and `userAuthentication`). The exception is `key`, which Ably parses as an API key and fails with error 40400 (see [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#pusher-only-options)).

Then build your assets, for example with `npm run dev`.

Using a Laravel starter kit with `php artisan install:broadcasting`? Follow the starter-kit steps for [React](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/react/README.md#laravel-starter-kits-inertia), [Vue](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/vue/README.md#laravel-starter-kits-inertia) or [Svelte](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/svelte/README.md#laravel-starter-kits-inertia).

**Login and logout without a page reload.** Echo switches to the new user, or to a guest, without a page reload. Like upstream Echo with Pusher or Reverb, it does nothing on logout: the old user keeps the page's channels until the next token renewal (at most `token_expiry`, 8 hours by default), then Echo reconnects as a guest (same Ably client, fresh connection). With the React, Vue or Svelte hooks, log out by navigating to a page that doesn't mount them, as the starter kits do (they redirect to `/`). Without the hooks, a full page load needs nothing; otherwise call `window.Echo.connect()` after the logout request completes. See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#logout-without-a-page-reload) for the details and the warning about calling `leaveAllChannels()`, `disconnect()` or `connect()` while hooks are mounted, and [login, user switches, other tabs and your own Ably client](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#login-user-switch-and-logout-in-the-same-page).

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

When the user changes (login, logout, user switch), Ably briefly reports `failed` (40102) while Echo reconnects with the new client ID. Echo reports that as `"reconnecting"` (or `"connecting"` before the first connection), for at most 1 s if the connection stays `failed`.

Ably's own logger also prints this 40102 (and one line per attached channel) to the browser console. Those lines come from ably-js and are expected; to change them, pass `logLevel` or `logHandler` in the Echo options (lowering `logLevel` hides all of Ably's error logs, not only these). See [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#ablys-console-lines-during-a-login-or-user-switch).

To be told about changes, use `onConnectionChange()`. It returns a function that unsubscribes. The callback is not called when you subscribe, only when the status (or, with Ably, the socket ID) changes:

```js
const unsubscribe = window.Echo.onConnectionChange((status) => {
    console.log(`Echo is ${status}`);
});

// later
unsubscribe();
```

`window.Echo.onConnectionChange()` is specific to this fork and is the recommended API. It survives `window.Echo.connect()`: the callbacks move to the new connection and get its status once. Upstream's `window.Echo.connector.onConnectionChange()` also works, but stops at `window.Echo.connect()`, which replaces the connector.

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

## Guest client IDs and the socket ID

[laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives every guest a client ID (see [Guest client ids](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#guest-client-ids)), so every Ably connection has one.

`socketId()` returns the socket ID that Echo sends to your server as the `X-Socket-Id` header (with axios, jQuery, Vue Resource and Turbo). For Ably it encodes the connection key and the client ID, guests included. It is `undefined` until the connection is up, and no `X-Socket-Id` header is sent before that. `broadcast(...)->toOthers()` still excludes only the sending connection.

## Migrating from Pusher: connection code

`Echo.connector.pusher` does not exist with the Ably connector, so code that calls `Echo.connector.pusher.connection...` throws a `TypeError`:

- `connection.bind("connected" | "state_change", callback)` becomes `window.Echo.onConnectionChange(callback)`, or `window.Echo.connector.ably.connection.on(...)`.
- `connector.pusher.connection.socket_id` becomes `window.Echo.socketId()`.
- `channel.subscription` becomes `channel.channel`, the Ably channel. It has no `bind()`: use the Echo channel's `listen(event, callback)`, or the Ably channel's `subscribe(event, callback)`. `listen()` callbacks receive `(data, metadata)`; Ably's `subscribe()` callback receives one message object with `data`.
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

## Authorizing channels with your own request (Sanctum)

Laravel's [Sanctum documentation](https://laravel.com/docs/sanctum#authorizing-private-broadcast-channels) authorizes channels through an API route. With Ably, pass `requestTokenFn` instead of a custom `authorizer`.

```js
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
- Don't wrap it in try/catch: Echo handles its errors. Each call is bounded to 30 s.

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
- Use them to leave a channel: `window.Echo.leaveChannel(privateChannel.name)`. A Pusher-style or bare name such as `leaveChannel("private-channel2")` or `leaveChannel("channel2")` throws `Error leaving private-channel2, name should be prefixed with either "public:", "private:" or "presence:"`. Pass the full name, use `window.Echo.leave("channel2")`, or pass the visibility as below.
- Or pass the visibility instead (specific to this fork): `window.Echo.leaveChannel("channel2", "private")`.
- To get the connector's full channel name for a name and a visibility (specific to this fork), use `window.Echo.connectorChannelName("channel2", "private")`. It returns `private:channel2` with the Ably connector.

The names in `routes/channels.php` do not change; only the names on the wire do. Mobile apps, webhooks and other clients that read the same channels must use `private:channel2`, not `private-channel2`. The [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) README has more on [migrating from Pusher-compatible broadcasters](https://github.com/ably/laravel-broadcaster#migrating-from-pusherpusher-compatible-broadcasters).

## Encrypted private channels

Encrypted private channels are not supported with the Ably broadcaster: `window.Echo.encryptedPrivate("channel2")` throws `Encrypted private channels are not supported with the Ably broadcaster`. `private()` works, but the messages are not end-to-end encrypted; if you need that, encrypt the payload in your own code.

## Whisper acknowledgements

`whisper()` on a private or presence channel takes an optional callback, called with `null` on success or with the error:

```js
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

## Script tag (IIFE)

Without a bundler, load the IIFE build. It includes `@ably/pubsub-device`, so no other Ably script is needed:

```html
<script src="https://cdn.jsdelivr.net/npm/@ably/laravel-echo@2/dist/echo.iife.js"></script>
<script>
    window.Echo = new Echo({});
</script>
```

The global `Echo` is the Echo class, as in 1.x. Upstream's form `new Echo.default({})` also works, and `Echo.Channel`, `Echo.Connector` and `Echo.EventFormatter` are there too. The file is also exported as `@ably/laravel-echo/iife`.

## Upstream's `ably` broadcaster

In upstream `laravel-echo`, `broadcaster: "ably"` is a Pusher-protocol connection to Ably's Pusher adapter. In this package, `ably` is the native Ably connector, which needs [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) on the server. To keep upstream's behaviour, use upstream `laravel-echo` with `broadcaster: "pusher"` and `wsHost: "realtime-pusher.ably.io"`.

## Not supported: Laravel's built-in `ably` broadcaster

`@ably/laravel-echo` needs [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x on the server. Laravel also ships a built-in `ably` broadcast driver (`AblyBroadcaster`, and `Ably2Broadcaster` on Laravel 13). It speaks the Pusher protocol: it returns `{"auth": "key:signature"}` instead of an Ably token, and refuses requests without a channel name. It does not work with this package.

- If you use the built-in driver, use upstream `laravel-echo` with `pusher-js`, `broadcaster: "pusher"` and `wsHost: "realtime-pusher.ably.io"`.
- To use this package, install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x. It replaces the built-in driver for every connection with `'driver' => 'ably'`. See [Laravel's built-in `ably` driver](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#laravel-built-in-ably-driver) in its UPDATING.md.

## Troubleshooting

Echo logs the hints below to the browser console: the auth endpoint hints once per page, the MAU hints once per error code and connector.

### The connection token request gets a 403

The hint starts with `@ably/laravel-echo: the auth endpoint refused the connection token request (HTTP 403).` The connection token request has no channel name, and [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives guests a token too, so a 403 there has one of these causes:

1. **Laravel's built-in `ably` broadcaster handles the request** (the most likely cause). It refuses every request without a channel name. Install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x and check that it is active (below).
2. **A middleware on the broadcasting auth route denied the request.**
3. **The token that Echo presented could not be re-signed**, for example a malformed token or one from another app. This is rare.

A 419, not a 403, means your auth route runs CSRF middleware and the CSRF token that Echo sent is outdated (Laravel's default broadcasting routes don't check it from Laravel 8.16 on): refresh the CSRF token before you create Echo, or reload the page (see [CSRF tokens and 419 errors](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md#csrf-tokens-and-419-errors)).

**The built-in driver can be active although [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) is installed** when the package's service provider is not registered, or registered too late:

- **The package is in `dont-discover`:** remove `ably/laravel-broadcaster` (or `*`) from `extra.laravel.dont-discover` in your `composer.json`.
- **`bootstrap/cache/packages.php` is stale**, for example after `composer install --no-scripts`: run `php artisan package:discover`.
- **The broadcaster was resolved before the package's provider booted**, for example by another package's service provider: define your channels in `routes/channels.php` or in your app's own service providers, which run after package providers.

On Laravel 13.41.0 and later this fails silently on the server: Laravel falls back to its built-in Pusher-protocol driver, and Echo's connection token request gets the 403 above. To check which driver is active, run `get_class(Broadcast::connection('ably'))` in `php artisan tinker`: it must return `Ably\LaravelBroadcaster\AblyBroadcaster`.

### The auth endpoint returned a Pusher-protocol response

The hint starts with `@ably/laravel-echo: the auth endpoint returned a Pusher-protocol response`. Your auth endpoint answered with `{"auth": "key:signature"}`, the response of Laravel's built-in `ably` broadcaster, instead of an Ably token. Install [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x and check that it is active, as described above.

### 40169 on MAU-billed Ably accounts

On an Ably account billed by monthly active users (MAU), every connection needs a client ID. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x always issues one, also to guests. If a connection still has none, it fails with 40169 and Echo logs:

> Your Ably account uses MAU pricing, which requires every client on an end user's device to have a clientId, but this connection has none. Use laravel-broadcaster v2, which always issues guest client ids, or make sure your auth endpoint returns a token with a clientId.

This happens when the token does not come from [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x, for example from your own `requestTokenFn` endpoint.

## Further documentation

- Demo apps: [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app), Laravel 13 demo apps, with [Blade and plain JavaScript](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/blade) as the closest match to this package
- [Laravel broadcasting](https://laravel.com/docs/broadcasting)
- [Ably documentation](https://ably.com/docs)
- [UPDATING.md](https://github.com/ably-forks/laravel-echo/blob/2.x/UPDATING.md) and [CHANGELOG-ABLY.md](https://github.com/ably-forks/laravel-echo/blob/2.x/CHANGELOG-ABLY.md)
- [Contributing](https://github.com/ably-forks/laravel-echo/blob/2.x/CONTRIBUTING.md)
