# Upgrade / Migration Guide

Pick your starting point:

- [Migrating from Pusher or Reverb](#migrating-from-pusher-or-reverb)
- [1.x → 2.0.0](#1x--200)
- [1.0.x → 1.1](#10x--110)

Related: [README.md](README.md), [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Migrating from Pusher or Reverb

This section covers the browser side of an app that uses Laravel Echo with Pusher or Reverb and moves to Ably. For the overview and the server side, see these laravel-broadcaster guides: [Migrating from pusher/pusher-compatible broadcasters](https://github.com/ably/laravel-broadcaster#migrating-from-pusherpusher-compatible-broadcasters) (README) and [Migrating from Laravel's built-in `ably` driver, Pusher or Reverb](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#laravel-built-in-ably-driver) (UPDATING.md).

1. Install and remove packages:
    - Install `@ably/laravel-echo` (`npm install @ably/laravel-echo`) and remove `laravel-echo`.
    - If you use a framework package, replace `@laravel/echo-react`, `@laravel/echo-vue` or `@laravel/echo-svelte` with `@ably/laravel-echo-react`, `@ably/laravel-echo-vue` or `@ably/laravel-echo-svelte`, and change the imports in your code to match.
    - In a framework package, replace the Pusher or Reverb options in `configureEcho({...})` with `configureEcho({})`.
2. Switch the import to `@ably/laravel-echo`, in the file where you create Echo (for example `resources/js/bootstrap.js` or `resources/js/echo.js`). Keep only the options that step 3 lists as kept, and drop the rest:

    ```js
    import Echo from "@ably/laravel-echo";

    window.Echo = new Echo({
        // authEndpoint, auth, csrfToken, bearerToken, namespace or withoutInterceptors, if you set them
    });
    ```

3. Clean up the options and related code:
    - **Remove** the Pusher-only options: `key`, `cluster`, `wsHost`, `wsPort`, `wssPort`, `forceTLS`, `enabledTransports`, `encrypted`, `disableStats`, `Pusher`, `authorizer`, `channelAuthorization` and `userAuthentication` (see [Pusher-only options](#pusher-only-options)). Remove `window.Pusher` and `pusher-js` too, unless something else in your app uses them.
    - **Keep** `authEndpoint`, `auth.headers`, `csrfToken`, `bearerToken`, `namespace` and `withoutInterceptors`: Echo uses them (see [Echo options in 2.0.0](#echo-options-in-200)). The first four set up Echo's token request. Echo ignores them if you pass `requestTokenFn` or `client`.
    - **Clean up elsewhere:** delete the `VITE_PUSHER_*`, `VITE_REVERB_*` and `VITE_ABLY_PUBLIC_KEY` variables that fed the removed options (in `.env` and `.env.example`). In TypeScript, declare `window.Echo` as `Echo<"ably">` (or `Echo`) and drop `Pusher` from your `Window` type.
4. Read the differences below, then rebuild your assets (`npm run build`, or `npm run dev` while developing).

### Pusher-only options

Echo passes the options it doesn't know to Ably, which ignores unknown ones, so `cluster`, `wsHost`, `forceTLS` and the like do nothing. Two cases are not harmless: `key` is parsed as an Ably key and fails (error 40400), and a custom `authorizer` is ignored, so Echo keeps requesting tokens from `authEndpoint` without any message. Pass `requestTokenFn` instead of an `authorizer` (see [`requestTokenFn`](#requesttokenfn)). `channelAuthorization` is passed to Ably and ignored; Echo drops `userAuthentication` and `host`.

### Differences from Pusher and Reverb

- **`Echo.connector.pusher` does not exist.** Use `Echo.connector.ably` for the Ably client, or Echo's own `connectionStatus()`, `onConnectionChange()` and `socketId()`. See [Migrating from Pusher: connection code](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#migrating-from-pusher-connection-code) in the README.
- **Channel names sent to Ably** use `private:` and `presence:` instead of `private-` and `presence-`. `routes/channels.php` doesn't change. Mobile apps, webhooks and other clients that read the same channels must use the new names (`private:orders.1`).
- **`leaveChannel()`** needs the connector name: `leaveChannel("private-orders.1")` or a bare name throws. Use `leave("orders.1")` or `leaveChannel("orders.1", "private")`.
- **Encrypted private channels** (`encryptedPrivate()`) are not supported and throw. `private()` works but without end-to-end encryption.
- **Presence** lists one entry per connection; see [Unchanged from 1.1](#unchanged-from-11).

<a id="1x--200"></a>

## 1.x → 2.0.0

`@ably/laravel-echo` 2.0.0 is a major release. It is synced with upstream `laravel/echo` 2.x (v2.6.3 and later) and keeps upstream's public API. It adds React, Vue and Svelte packages: `@ably/laravel-echo-react`, `@ably/laravel-echo-vue` and `@ably/laravel-echo-svelte`. With the `ably` broadcaster, it works only with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.0.0 or later, which always gives guests a client ID.

Most apps that use the `ably` broadcaster only need to run the install commands in [Upgrade order](#upgrade-order). The Echo API, the `ably` channel names (`public:`, `private:`, `presence:`) and the auth endpoint contract are unchanged.

### Upgrade order

1. **If you use the `ably` broadcaster, upgrade both packages together.** Upgrade [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) to 2.0.0 and `@ably/laravel-echo` to 2.0.0, and deploy them in the same release. Mixed versions (Echo 2.x with laravel-broadcaster 1.x, or the reverse) are not supported.
    - Apps that stay on laravel-broadcaster 1.x stay on `@ably/laravel-echo` 1.1.x (see [Staying on 1.x](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#staying-on-1x)). laravel-broadcaster 2.x keeps the PHP 8.1 or later and Laravel 8 to 13 range of 1.x.
    - On PHP 7.2 to 8.0 or Laravel 6 or 7, use laravel-broadcaster 1.0.x with `@ably/laravel-echo` 1.0.x.
2. **Client:** in your Laravel project root, run `npm install @ably/laravel-echo@^2` (or `pnpm add`, `yarn add`), and rebuild your assets.
3. **Server:** run `composer require ably/laravel-broadcaster:^2.0`. Remove the monthly-active-user (MAU) billing option from your server config: the `mau_account` line in `config/broadcasting.php` and its `.env` variable. laravel-broadcaster 2.x always issues guest client IDs and ignores the option. See [laravel-broadcaster's upgrade guide](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#11--20).
4. **Check the breaking changes below**, in particular if you use TypeScript, a custom connector, the socket ID, or a broadcaster other than `ably`.

### Breaking changes

| # | Change | What to do |
| --- | --- | --- |
| 1 | With the `ably` broadcaster, Echo 2.0.0 works only with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.0.0 or later, and the reverse. | Upgrade both together (see [Upgrade order](#upgrade-order)). |
| 2 | A custom `broadcaster` must be a constructor (a class, or a plain `function` used with `new`). An arrow function or another non-constructable function now throws `Broadcaster function … is not supported.` | Pass your connector class, as upstream Echo 2.x requires. |
| 3 | TypeScript: `Echo` is generic, `Echo<T = "ably">`, with typed options per broadcaster; `Connector` is generic; channel callbacks are `CallableFunction` and channel methods return `this`; `socketId()` returns `string \| undefined`; `whisper(event, data)` takes an object (`Record<any, any>`). New exported types: `Broadcaster`, `BroadcastDriver`, `EchoOptions`, `AblyOptions`, `ConnectionStatus` and `ChannelVisibility`. | Fix the type errors your compiler reports, for example pass an object to `whisper()`. See [TypeScript](#typescript). |
| 4 | Packaging: the package is `"type": "module"` with an `exports` map, so deep imports such as `@ably/laravel-echo/dist/...` no longer resolve. Types are at `dist/echo.d.ts`; `typings/` is no longer shipped. The CommonJS build is `dist/echo.common.cjs`, and `require("@ably/laravel-echo")` works. The IIFE build is `dist/echo.iife.js`, also exported as `@ably/laravel-echo/iife`. The React, Vue and Svelte packages follow the same pattern: Vue and Svelte use `dist/index.common.cjs`; React uses `dist/index.common.cjs` for `main`, `require` and the `react-native` condition. The build target is ES2022. | Import from the package root (or `@ably/laravel-echo/iife`). Use a bundler that understands ES2022 syntax, for example Vite, webpack 5 with a current Babel or SWC, or esbuild, and Node.js 22 or later to install and build. |
| 5 | Node.js 22 or later is required to install and build, as in 1.1. Working on this repository needs Node.js 22.18, 24.11 or 26 or later, and pnpm 12 (see [CONTRIBUTING.md](CONTRIBUTING.md)). | Nothing, if you already use Node.js 22. |
| 6 | `@ably/laravel-echo` still contains upstream's other broadcasters, but not `pusher-js` or `socket.io-client`; unlike upstream's, the React, Vue and Svelte packages do not import `pusher-js` or pass `Pusher` to Echo for you. | See [Pusher, Reverb and Socket.IO](#pusher-reverb-and-socketio). |
| 7 | `broadcaster` is optional and defaults to `"ably"` (specific to this fork; upstream requires it). `encryptedPrivate()` throws for broadcasters that don't support encrypted channels; with `ably` it throws `Encrypted private channels are not supported with the Ably broadcaster`, as in 1.x. | Nothing: 1.x configs with `broadcaster: "ably"` keep working, and you may drop the option. |
| 8 | Custom connector classes must implement `connectionStatus()` and `onConnectionChange()`, as upstream's `Connector` requires. | Add both methods to your connector. |
| 9 | `ably` means the native Ably connector. In upstream `laravel-echo`, `ably` is a Pusher-protocol connection to Ably's Pusher adapter. | If you used upstream's `ably`, stay on upstream `laravel-echo` with `broadcaster: "pusher"` and `wsHost: "realtime-pusher.ably.io"`. |
| 10 | New packages `@ably/laravel-echo-react`, `@ably/laravel-echo-vue` and `@ably/laravel-echo-svelte`, ports of upstream's `@laravel/echo-react`, `-vue` and `-svelte`. They have a peer dependency on `@ably/laravel-echo` and don't bundle it or `@ably/pubsub-device`. Their hooks leave a channel by its name and visibility. | Replace `@laravel/echo-react` (or `-vue`, `-svelte`) with the Ably package, and install `@ably/laravel-echo` next to it. See their READMEs. |
| 11 | Every connection has a client ID: laravel-broadcaster 2.x gives every guest one. The socket ID, and so the `X-Socket-Id` header, carries a guest's client ID too. `toOthers()` still excludes only the sending connection. | Change code that tested for a `null` guest client ID or socket ID. |
| 12 | The repository is a pnpm monorepo built with Vite+, tested with Vitest and checked with oxlint and oxfmt. | Contributors only: see [CONTRIBUTING.md](CONTRIBUTING.md). |
| 13 | `socketId()` returns `undefined` until the connection is up (1.1.1 returned a placeholder string), and no `X-Socket-Id` header is sent before that, by any of the axios, jQuery, Vue Resource and Turbo interceptors. | Test the socket ID for a falsy value. See [Socket ID](#socket-id-before-the-connection-is-up). |
| 14 | New: `connectionStatus()`; specific to this fork, `onConnectionChange()`, the `visibility` argument of `leaveChannel(name, visibility)` and `connectorChannelName(name, visibility)`; in the framework packages, `useConnectionStatus` and `useSocketId`. | Optional. See [Connection status](#connection-status). |
| 15 | Security fix: with the `ably` broadcaster, Echo copies `auth.headers` for each connector. A bearer token or CSRF header no longer leaks to another Echo instance, for example the previous user's bearer token after a logout and a new Echo instance, and Echo no longer changes your options object. | Nothing. |
| 16 | Laravel's built-in `ably` broadcaster is not supported. | Use laravel-broadcaster 2.x on the server. See ["Not supported: Laravel's built-in `ably` broadcaster"](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#not-supported-laravels-built-in-ably-broadcaster) in the README. |

<a id="echo-options-in-200"></a>

### Echo options in 2.0.0

These are Echo's own options for the `ably` broadcaster. Echo passes every other option to Ably as a [client option](https://ably.com/docs/api/realtime-sdk#client-options) (for example `echoMessages`, `queueMessages`, `disconnectedRetryTimeout`, `suspendedRetryTimeout`, `tls`). Echo sets `echoMessages: false` itself, and an `echoMessages` you pass overrides it. Do not set Ably's own auth options (`authUrl`, `authCallback`, `key`, …): Echo gets its tokens from your Laravel server.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `broadcaster` | `"ably"` or another driver name or class | `"ably"` | Optional (specific to this fork). |
| `authEndpoint` | `string` | `"/broadcasting/auth"` | Relative URLs resolve against the page URL. |
| `auth.headers` | `Record<string, string>` | `{}` | Extra headers for token requests. |
| `csrfToken` | `string \| null` | `null` | Read in this order: `window.Laravel.csrfToken`, this option, the `<meta name="csrf-token">` tag. Sent as `X-CSRF-TOKEN`. |
| `bearerToken` | `string \| null` | `null` | Sent as `Authorization: Bearer …`. |
| `namespace` | `string \| false` | `"App.Events"` | Prefix of event names; `false` for none. |
| `requestTokenFn` | `(channelName: string \| null, existingToken: string \| null) => Promise<{ token: string; info?: unknown }>` | none | Replaces the request to `authEndpoint`. See [`requestTokenFn`](#requesttokenfn). |
| `client` | `PubSubClient` | none | Your own Ably client, used as is: Echo does not switch its identity. |
| `token` | `string` | none | An initial token (JWT), used before the first token request. Every new client created by `echo.connect()` gets it again: after a login or logout, pass a fresh token or omit it. Don't call `echo.connect()` while hooks are mounted. |
| `autoConnect` | `boolean` | `true` | An Ably client option. With `false`, the connection waits for `echo.connector.ably.connect()`, and `connectionStatus()` is `"disconnected"` until then. |
| `endpoint` | `string` | not set (Ably's default) | Ably's endpoint, for a custom domain, a dedicated cluster or a sandbox. Undefined or empty keeps the default. |
| `httpRequestTimeout` | `number` (ms) | `10000` | Also applies to the request to `authEndpoint`. |
| `withoutInterceptors` | `boolean` | `false` | Set `true` to skip the `X-Socket-Id` request interceptors. |

### Socket ID before the connection is up

In 1.1.1 and earlier, `socketId()` returned a placeholder without a connection key until the connection was up, and Echo sent it as `X-Socket-Id`, which could make `toOthers()` fail on the server. In 2.0.0 it returns `undefined` until the connection is up, as upstream's connectors do, and no `X-Socket-Id` header is sent before that. Test it for a falsy value (`if (!echo.socketId())`).

### Connection status

`echo.connectionStatus()` returns `"connected"`, `"connecting"`, `"reconnecting"`, `"disconnected"` or `"failed"`, and `echo.onConnectionChange(callback)` reports each change and returns an unsubscribe function. The callback is not called when you subscribe, only when the status (or, with Ably, the socket ID) changes, and once after `echo.connect()`. The README lists [how Ably's connection states map](https://github.com/ably-forks/laravel-echo/blob/2.x/packages/laravel-echo/README.md#connection-status) to these values.

`echo.onConnectionChange()` is specific to this fork and is the recommended API: unlike `echo.connector.onConnectionChange()`, it keeps working after `echo.connect()` replaces the connector.

During Echo's own reconnect for a client ID change (login, logout, user switch), Ably briefly reports `failed` (40102, Ably's "mismatched clientId" error). Echo reports it as `"reconnecting"`. An Ably listener of your own that listens to every state change (`echo.connector.ably.connection.on(callback)`) and reads `echo.connectionStatus()` synchronously at that moment sees `"failed"`. `onConnectionChange()` callbacks get the right status.

#### Ably's console lines during a login or user switch

During a login or user switch without a page reload, Ably's own logger prints a "Connection state: failed ... mismatched clientId for existing connection (40102)" line, and one more for each attached channel, in the browser console. These lines come from ably-js, not from Echo, and they are expected: Echo reconnects with the new client ID, usually within about 1 to 3 seconds, and calls no `error()` callback for it. To change what Ably logs, pass `logLevel` or `logHandler` in the Echo options; Echo passes them to the Ably client. Lowering `logLevel` hides all of Ably's error logs, not only these.

<a id="pusher-reverb-and-socketio"></a>

### Pusher, Reverb and Socket.IO

`@ably/laravel-echo` still contains upstream's other broadcasters, but not their client libraries (`pusher-js`, `socket.io-client`). Unlike upstream's, the React, Vue and Svelte packages do not import `pusher-js` or pass `Pusher` to Echo for you. These broadcasters are not documented here; see upstream `laravel/echo`.

### `broadcaster` is optional

`new Echo({})` and `configureEcho({})` use the native Ably connector. `null` or a missing `broadcaster` both mean `"ably"`. With an explicit `broadcaster`, `echo.options` is your options object, as upstream; with the default, it is a copy with `broadcaster: "ably"` added.

<a id="typescript"></a>

### TypeScript

- **`echo.options.broadcaster`** keeps upstream's non-optional type. Assigning an options object without `broadcaster` to `echo.options` is a type error, as it is upstream. The type `EchoOptions<"ably">["broadcaster"]` includes `undefined`, because the option is optional.
- **`skipLibCheck`.** Laravel's and Vite's default `tsconfig.json` sets `skipLibCheck: true`, which needs nothing else. With `skipLibCheck: false`, install `pusher-js` (its types are referenced, as upstream) and `@types/node`, and add `"node"` to `compilerOptions.types` in `tsconfig.json`: Ably's SDK types reference Node's `Buffer`.

<a id="requesttokenfn"></a>

### `requestTokenFn`

`requestTokenFn(channelName, existingToken)` replaces the request to `authEndpoint`:

- `channelName` is `null` for the connection token, and a channel name such as `private:orders` for a channel;
- `existingToken` is `null` until Echo has a token;
- it must resolve with your server's token response, `{ token, info? }` (`info` is the presence member data);
- each call is bounded to 30 s. Don't wrap it in try/catch: Echo handles its errors.

Use it instead of a custom `authorizer`: Echo passes `authorizer` and `channelAuthorization` to Ably, which ignores them, and drops `userAuthentication`, so none of the three has any effect.

A function typed `(channelName: string, existingToken: string)`, as in the 1.x README, still compiles.

### MAU-billed accounts and 40169

MAU billing charges by monthly active user and needs a client ID on every connection. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x gives every guest a client ID, so guests connect on MAU-billed Ably accounts without any setting. A connection without a client ID, for example with a token from your own endpoint, still fails with 40169, and Echo 2.0.0 logs this hint once:

> Your Ably account uses MAU pricing, which requires every client on an end user's device to have a clientId, but this connection has none. Use laravel-broadcaster v2, which always issues guest client ids, or make sure your auth endpoint returns a token with a clientId.

The hints for 40168 and 40167 now follow Ably's error definitions: 40168 is an SDK version that is not compatible with MAU pricing, and 40167 is a server declaration that is not signed into the token.

### Unchanged from 1.1

Login, user switches and logout without a page reload, other open tabs, CSRF tokens, `error()` after a switch and the known limitations work as described for 1.1 below, except for the MAU setting, which [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x no longer needs.

Presence callbacks also work as in 1.1, which differs from upstream Echo with Pusher or Reverb: `here()` is called on every change of the member list (enter, update or leave) with the current list, not once with the initial list at join, and `joining()` and `leaving()` can also fire for your own client. Compare the member's `id` (or `metaData.clientId`, the second argument of `joining()` and `leaving()`) with your own to skip it.

Presence members are per connection, so a user with several connections (for example two browser tabs) appears once for each of them. `joining()` and `leaving()` fire for every connection, and `here()` lists the user once per connection, whereas Pusher and Reverb report each user once. To get closer to per-user behaviour, keep a set of `connectionId` values per `clientId`, filled from the second argument of `joining()` and `leaving()` (`metaData.clientId` and `metaData.connectionId`), and act only when the set goes from empty to non-empty or back (`joining()` also fires for updates, so a plain counter would over-count), and de-duplicate the array passed to `here()` by your own member id. These per-user transitions are partial: the set only knows connections seen since you subscribed, because `here()` does not report connection IDs. If another connection of the same user was already present when you subscribed, a later connection of that user that joins and then leaves is reported as the user joining and leaving. This behaviour is kept and tracked in https://github.com/ably-forks/laravel-echo/issues/85.

### Rolling back to 1.1

Roll back both packages together: `@ably/laravel-echo` 1.1.x with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.x (see [Staying on 1.x](https://github.com/ably/laravel-broadcaster/blob/main/UPDATING.md#staying-on-1x)). Restore the MAU option on the server if your Ably account is MAU-billed, as described in the 1.1 section below.

<a id="10x--110"></a>

## 1.0.x → 1.1

`@ably/laravel-echo` 1.1 is a minor release. The Echo API (`channel`, `private`, `join`, `listen`, `whisper`, `here`, `error`, `socketId`, …) and its options are unchanged, so most applications only change the install line and drop the `window.Ably` lines from their initialization.

What changed is how Ably's library is installed: 1.1 depends on Ably's [`@ably/pubsub-device`](https://www.npmjs.com/package/@ably/pubsub-device) v3 and installs it itself, so you no longer install or expose `ably`. It also adds client ID switching without a page reload (login, user switch, logout, and the same changes made in another tab) and support for Ably accounts with monthly-active-user (MAU) pricing.

Publish order: Echo 1.1 must be published before, or together with, [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.1, whose documentation tells users to install `@ably/laravel-echo@^1.1`. For the server side (guest client IDs, token lifetime, `ABLY_MAU_ACCOUNT`), see that repository.

### Mapping

| 1.0.x | 1.1.x |
| --- | --- |
| `npm install @ably/laravel-echo ably@1.x` | `npm install @ably/laravel-echo@^1.1` |
| `import * as Ably from 'ably'; window.Ably = Ably;` | remove (harmless if left; Echo ignores it and logs a one-time `console.warn`) |
| `ably` dependency | remove if nothing else uses it |
| Ably CDN `<script>` with `dist/echo.iife.js` | remove: the IIFE build includes `@ably/pubsub-device` |
| `environment`, `realtimeHost`, `restHost` options | `endpoint` (the old keys are mapped to it with a warning) |
| `echo.connector.ably` is an `ably` `Realtime` client | a `@ably/pubsub-device` `PubSubClient` with promise-based APIs |
| Node.js >= 10 (`engines`) | Node.js >= 22 to install and build |
| after logout: create a new Echo instance | nothing: like upstream Echo, Echo does nothing on logout and switches to a guest at the next token renewal (see [Logout without a page reload](#logout-without-a-page-reload)) |

### Example

```js
// 1.0.x
import Echo from '@ably/laravel-echo';
import * as Ably from 'ably';

window.Ably = Ably; // make globally accessible to Echo
window.Echo = new Echo({
    broadcaster: 'ably',
});

// 1.1
import Echo from '@ably/laravel-echo';

window.Echo = new Echo({
    broadcaster: 'ably',
});
```

### Requirements

- **Node.js 22 or later** to install and build (it affects build machines and CI, not browsers). It is the `engines` field of Echo (`"node": ">=22"`) and of `@ably/pubsub-device` 3.0.0.
- **A bundler that understands ES2020** (webpack 5 or Vite; webpack 4 needs transpiling). `@ably/pubsub-device` publishes ES2020 syntax.

Both are inherited from `@ably/pubsub-device`, not an Echo API change.

### Install and the `Ably` global

- Echo always uses its own copy of `@ably/pubsub-device`. It never reads a global `Ably` or `AblyPubSub`, so a leftover `window.Ably` from ably v1 or v2 cannot break Echo. While one exists, Echo logs one `console.warn`.
- The exception is a client you create yourself and pass as `options.client`: Echo uses it as is, with no warning. A client you pass gets no pre-attach authorization, so its own auth must grant the channel capabilities. `Echo.connect()` does not reopen a client you supplied: call `client.connect()` yourself.
- **Script tag:** `dist/echo.iife.js` includes `@ably/pubsub-device`, so it needs no Ably CDN script or global. It grows from about 116 KB to about 500 KB (about 24 KB to about 105 KB gzipped). The ESM and CJS builds do not include it: your bundler or Node resolves `@ably/pubsub-device`.
- **Pusher, Reverb and socket.io:** apps that use this package only with those broadcasters now also install `@ably/pubsub-device` and include it in their bundle (about 75 KB gzipped, about 50 KB minified). They should use upstream `laravel-echo` instead.
- **Server-side rendering:** create Echo only in the browser, for example `if (typeof window !== 'undefined') { window.Echo = new Echo({ broadcaster: 'ably' }); }`. Echo created during server-side rendering opens a device connection from the server.
- **Using `echo.connector.ably` directly, or passing Ably client options through Echo?** See [Getting started with Ably in JavaScript](https://ably.com/docs/getting-started/javascript) and the [ably-js v3 migration guide](https://github.com/ably/ably-js/blob/main/docs/migration-guides/v3/lib.md). The behaviour changes inherited from ably-js v3 (error shapes, MsgPack in browsers, asynchronous callbacks) are listed there.

### Echo options and defaults

An app that passes its 1.0.x options needs no new option: every option added in 1.1 has a working default. `broadcaster` is not new and still has none. Echo's own options:

| Option | Default | Notes |
| --- | --- | --- |
| `broadcaster` | none (required) | Required; set `'ably'`. Omitting it throws `Broadcaster undefined undefined is not supported.` |
| `authEndpoint` | `'/broadcasting/auth'` | Relative URLs resolve against the page URL. |
| `auth.headers` | `{}` | Extra headers for auth requests. |
| `csrfToken` | `null` | Read in this order: `window.Laravel.csrfToken`, this option, the `<meta name="csrf-token">` tag. Sent as `X-CSRF-TOKEN`. |
| `bearerToken` | `null` | Sent as `Authorization: Bearer …`. |
| `namespace` | `'App.Events'` | Prefix of event names. |
| `requestTokenFn` | none | Replaces the request to `authEndpoint`. Each call is bounded to 30 s. Do not wrap it in try/catch: Echo handles its exceptions. |
| `client` | none | Your own client, used as is (see above). |
| `token` | none | An initial token, used before the first token request. It is not stripped from the client options, so every new client created by `Echo.connect()` gets it again (as in 1.0.x): after a login or logout, pass a fresh token or omit it. Don't call `Echo.connect()` while hooks are mounted. |
| `endpoint` | not set (ably-js default) | New in 1.1 (`@ably/pubsub-device` v3), replaces `environment`, `realtimeHost` and `restHost`. |
| `httpRequestTimeout` | `10000` ms | Also applies to the request to `authEndpoint` since 1.1. |
| `withoutInterceptors` | `false` | Set `true` to skip the `X-Socket-Id` request interceptors. |

Every other option is passed to Ably as a client option (for example `echoMessages`, `queueMessages`, `disconnectedRetryTimeout`, `suspendedRetryTimeout`, `tls`); Echo-only keys such as `authEndpoint`, `csrfToken` and `bearerToken` are not. Echo sets `echoMessages: false` itself, and an `echoMessages` you pass overrides it. Ably's auth options (`authUrl`, `authCallback`, …) should not be used, because `authEndpoint` already does token authentication. `host` is a Pusher option and is not passed to Ably. `key` is passed to Ably, so do not set it: a Pusher key fails with error 40400, and an Ably API key must never be shipped to the browser.

### Login, user switch and logout in the same page

An Ably connection cannot change its client ID. When the identity of your user changes, Echo has to open a new connection with the new client ID. Echo 1.1 does this for you, as described below (see [Fix clientId mismatch](https://github.com/ably-forks/laravel-echo/pull/38) for the original fix for a guest logging in).

#### Login without a page reload

- **What Echo does:** the next time your page subscribes to a private or presence channel that its current token does not cover, or Ably renews the connection token, Echo gets a token for the new user. Echo then reconnects once with it and subscribes to your existing channels again.
- **What your app sees:** channels that the new user may use work without any `error()` call. Each channel that the new user may not use reports one 403 to `error()`. The short "mismatched clientId" error (40102) that comes with the switch is not passed to `error()` (see [`error()` after a switch](#error-after-a-switch)).
- **What your app should do:** nothing. A channel that the current token already covers (an already subscribed one, or one the old user was authorized for) does not trigger a token request, so Echo does not switch for it before the token is renewed. If your auth route runs CSRF middleware, see [CSRF tokens](#csrf-tokens-and-419-errors).

#### Switching users

When one user logs out and another logs in on the same page, Echo handles it like a login. It reconnects once as the new user. This also works for several switches in the same page.

#### Logout without a page reload

Like upstream Echo with Pusher or Reverb, Echo does nothing on logout.

- **By default:** the page keeps the old user's access to the private and presence channels it already has, and the old user stays in the presence channels it joined, until the next token renewal. That is at most `token_expiry` in [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) (8 hours by default). Then Echo switches to a guest. It keeps the same Ably client and your listeners, but opens a fresh connection rather than resuming the old one (see [Known limitations](#known-limitations)). Public channels are unaffected, and each private and presence channel reports one 403 to `error()` (the 40102 during the switch is hidden). Channels that are already subscribed never trigger a token request; a new private or presence subscription that needs one gets a 403 and does not switch the connection. With Pusher and Reverb an already subscribed channel stays authorized until the socket reconnects; here the window is bounded by `token_expiry`.
- **With the React, Vue or Svelte hooks:** log out with a page visit that unmounts the components using private and presence channels. The Laravel starter kits do this: they redirect to the Welcome page. The hooks (composables, runes) unmount and leave their channels, presence ends, and a full page load then starts fresh as the new identity, as with upstream Echo. Without a reload (a login in the same page, or an Inertia visit), the connection keeps the old token until it renews, so a channel that token already covers (a shared channel, for example) attaches under the old identity until then; when the new user subscribes to a channel it does not cover, Echo switches to the new identity.
- **Without the hooks** (core, or Blade with `window.Echo`): a full page load needs nothing. To log out without a reload, call `Echo.connect()` once the logout request has completed, then subscribe again. `Echo.connect()` builds a new connector and a new connection from the same options. It connects as a guest only if no signed-in credential is left in them, so clear or replace `token`, `bearerToken` and any `Authorization` header in `auth.headers` first: a credential that is still set is sent again (for `bearerToken` and `auth.headers`, as in upstream Echo). It does not close an `options.client` (see below). `Echo.disconnect()` only closes the connection; `Echo.connect()` opens a new one afterwards. Neither call revokes the token.
- **Don't call `Echo.leaveAllChannels()`, `Echo.disconnect()` or `Echo.connect()` while channel hooks are mounted.** Those hooks stop receiving events and are not subscribed again until every hook that uses the channel has unmounted (`Echo.disconnect()` also closes the connection). The hooks keep their channel objects in a registry, so after `Echo.connect()` they stay bound to the old connection, and they do not move to the new one by themselves. Navigate away first (or do a full page load), or call `Echo.connect()` only when no hooks are mounted. Upstream Echo behaves the same, except that its `connect()` leaves the old connection open.
- **A shorter window:** set a shorter token lifetime in laravel-broadcaster (`ABLY_TOKEN_EXPIRY`, for example `3600`), at the cost of more token requests. See the [laravel-broadcaster UPDATING.md](https://github.com/ably/laravel-broadcaster/blob/HEAD/UPDATING.md#logout-without-a-page-reload).
- **Revoking the token at logout:** Echo and laravel-broadcaster don't do this yet. An opt-in proposal is tracked at https://github.com/ably-forks/laravel-echo/issues/82.

#### If you pass your own Ably client

If you pass your own Ably client (`options.client`), Echo uses it as it is and leaves its identity to you: Echo does not switch or re-authenticate it, and `Echo.connect()` does not close it (`Echo.disconnect()` does). To change the user, update that client's authentication or replace it.

#### MAU-billed accounts

On an MAU-billed Ably account, a switch to no client ID is rejected with 40169. The connection stays `failed` and does not retry. Echo 2.0.0 logs a console hint once; Echo 1.1.2 and earlier log none for 40169 and a hint only for 40161. To avoid this, first make your server issue guest IDs (`ABLY_MAU_ACCOUNT=true` in [laravel-broadcaster](https://github.com/ably/laravel-broadcaster)). Without them, the switch to a guest after a logout fails with 40169 again. See [Guest users on MAU-billed Ably accounts](#guest-users-on-mau-billed-ably-accounts).

#### CSRF tokens and 419 errors

With Laravel's default broadcasting routes (`Broadcast::routes()`, which `withRouting(channels: …)` and `withBroadcasting()` call for you in Laravel 11 and later), `/broadcasting/auth` runs without CSRF middleware in Laravel 8.16 and later (8.0 to 8.15 still check it). So an outdated CSRF token, for example after a login or logout regenerated it, does not make Echo's token requests fail with 419.

A 419 happens only if your auth route runs CSRF middleware, for example a custom endpoint or a route in a group that checks CSRF. Echo copies the CSRF token once when it creates its connector (`setOptions`) and reuses it for every token request. Refresh it before you create Echo, or reload the page. A tab with an old CSRF header gets a 419 at its next token renewal and does not switch.

Echo reads the CSRF token from `window.Laravel.csrfToken` first, then the `csrfToken` option, then the `<meta name="csrf-token">` tag; the first one set wins. Refresh that one, or remove a stale higher-priority one. Apps with none of these (no `window.Laravel.csrfToken`, no `csrfToken` option and no CSRF meta tag, as in Laravel's Inertia starter kits) get no CSRF header from Echo. An `X-CSRF-TOKEN` that you set yourself in `auth.headers` is still sent as it is, so refresh or remove that one too if it is stale.

### Logout or login in another tab

Other open tabs switch to the new identity by themselves: a guest, no client ID, or another user. A tab switches the next time it gets a token for a different identity. That happens:

- At the latest when the connection token is renewed. Ably asks for a new token shortly before the current one expires, or when it reconnects after the old one expired. This can take up to the token lifetime. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster)'s `token_expiry` is 28800 s (8 hours) by default.
- Earlier after a login, if the tab subscribes to a private or presence channel that its token does not cover. This is the same path as a login in the same page.

When a tab switches, Echo reconnects once with the new identity and subscribes to the tab's channels again. Echo asks your server to authorize each private and presence channel again. The connection briefly reports `failed` (40102) during the switch. Echo does not pass this to `error()`.

What `error()` receives:

- After a login, channels that the new user may use work without any `error()` call. Other channels report one 403.
- After a logout, `error()` receives one 403 per private or presence channel.
- On MAU-billed accounts without guest client IDs, a switch to no client ID fails with 40169 (see [Guest users on MAU-billed Ably accounts](#guest-users-on-mau-billed-ably-accounts)).

The token request must succeed for a tab to switch. If your auth route runs CSRF middleware, a tab that keeps an outdated CSRF header gets a 419 and does not switch until its CSRF token is refreshed and Echo is created again, or the page is reloaded (see [CSRF tokens](#csrf-tokens-and-419-errors)). Echo does not switch a client you pass as `options.client` (see above).

Echo has no call that switches every tab at once: each tab follows at its next token renewal, or when you reload it.

### `error()` after a switch

- **Switch that Echo starts (a login, or another user logging in):** Echo drops the first "mismatched clientId" error (40102) of each channel. It does not report it to `error()` while the switch is in progress, which is until the connection is back, at most 30 s. Echo still reports other errors.
- **Switch on token renewal (a login or logout in another tab):** Echo also drops the first 40160 of each private or presence channel. Echo recovers from it by authorizing the channel again.
- **Per channel:** `error()` is per channel. Your app never receives the connection's own `failed` state, including the brief `failed` (40102) of a switch.
- **Denied channels:** if your broadcaster denies a private or presence channel after a switch, `error()` receives the denial once (HTTP 403, `statusCode` 403, `code` 40300).

Error codes you may meet around a switch:

| Code | Plain meaning | What to do |
| --- | --- | --- |
| 40102 | The connection's client ID does not match the new identity. | Nothing, for the brief one during a switch: Echo reconnects and hides the first one per channel from `error()`. Any other 40102 reaches `error()`. |
| 40160 | The cached token does not allow this private or presence channel yet. | Nothing. Echo authorizes the channel again. |
| 40169 | A connection, for example a guest, has no client ID on an MAU-billed account. | Enable guest client IDs (see below). |
| 40161 | A channel with the Identified rule refused a client without a client ID. | Enable guest client IDs (see below). |
| 40167 | A connection declared itself as a server, but its token carries no matching client type claim. Only the key holder can make that declaration, so it must be signed into the token. | Fix token issuing on your server; it is not a browser issue. |
| 40168 | The connection came from an Ably SDK version that is not compatible with MAU pricing. | Use `@ably/laravel-echo` 1.1 or later and remove any global `ably` package. Make sure no other Ably SDK creates the connection. |
| 403 (40300) | Your broadcaster denied the channel for this identity. | Nothing, if the denial is expected. |
| 419 | The auth route runs CSRF middleware and the CSRF token that Echo sent is outdated. Laravel's default broadcasting routes do not check it from Laravel 8.16 (8.0 to 8.15 do). | Refresh the CSRF token before you create Echo, or reload the page (see [CSRF tokens](#csrf-tokens-and-419-errors)). |

### Guest users on MAU-billed Ably accounts

Every device connection on an MAU-billed account must carry a client ID, so a guest connection without one is rejected with error 40169. To serve guests:

1. Deploy Echo 1.1 to your users before turning the flag on. Use [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 1.1 or later and set `ABLY_MAU_ACCOUNT=true` in `.env`. It only takes effect if `config/broadcasting.php` has these lines in the `ably` connection (the package ships no config file):

   ```php
   'mau_account' => env('ABLY_MAU_ACCOUNT', false),
   'guest_id_prefix' => env('ABLY_GUEST_ID_PREFIX', 'guest:'),
   ```

   Guests then get a broadcaster-issued guest client ID, and login, user switch and logout work as described above. The `guest:` prefix (`ABLY_GUEST_ID_PREFIX`) is cosmetic and not reserved. Each guest id counts as a monthly active user (with the built-in guest ids, a logout starts a fresh id on routes with a session; ids from a resolver are your app's job).
2. Otherwise, only connect Echo for signed-in users.

With `ABLY_MAU_ACCOUNT` off on an MAU-billed account, guests fail with 40169. Echo 1.1.2 and earlier log this hint to the console, once, only for 40161, so on current servers that send 40169 they log no hint (Echo 2.0.0 logs its own hint for each code, see [MAU-billed accounts and 40169](#mau-billed-accounts-and-40169)):

> Your Ably account requires an identified client on every connection (MAU billing), but this guest connected without a clientId. In laravel-broadcaster set ABLY_MAU_ACCOUNT=true (config broadcasting.connections.ably.mau_account) so guests receive a clientId, or only connect Echo for signed-in users. See "Guest users on MAU-billed Ably accounts" in the README.

(The 1.1.x README has a short section with this name; the details are here.) Echo 2.0.0 logs a hint, once per code, for four MAU error codes: 40169 (a connection without a client ID on an MAU-billed account), 40161 (a channel with the Identified rule refused a client without a client ID; Echo logs the hint when the connection fails with this code, but a channel refusal fails only that channel and reaches `error()` without a hint), 40168 (an Ably SDK version that is not compatible with MAU pricing: make sure a single, up-to-date `@ably/pubsub-device` is installed) and 40167 (a server declaration that is not signed into the token, so no matching client type claim; a token-issuing issue, not a browser one).

### Known limitations

- A logout or login in another tab reaches this tab at its next connection token renewal at the latest. That can take up to `token_expiry` (8 hours by default). After a login, the tab can switch earlier if it subscribes to a private or presence channel that its token does not cover. Reload the tab to switch at once.
- Every client ID switch uses a fresh connection, not a resume, so messages published while the connection switches are not delivered. Apps that need them can use channel `rewind` or history.
- Access to private and presence channels can be lost briefly when the connection token is renewed after it expired. [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) keeps a token's private and presence channel access only while that token is unexpired. So the renewed token allows only public channels, and private and presence channels fail with 40160. Echo authorizes them again, but messages broadcast in that gap are lost. This is how laravel-broadcaster behaves (see [laravel-broadcaster issue 55](https://github.com/ably/laravel-broadcaster/issues/55)).

### Unchanged

The Echo API and its options (listed above), the channel names (`public:`, `private:`, `presence:`), `socketId()` and the `requestTokenFn` and auth endpoint contract.

### Rolling back

Pin the previous release and restore the 1.0.x install and initialization (`window.Ably = Ably`): `npm install @ably/laravel-echo@1.0.6 ably@1`. On an MAU-billed Ably account 1.0.x is rejected (40168), so only roll back if your account is not MAU-billed.
