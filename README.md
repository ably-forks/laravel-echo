# Laravel Echo for Ably

Echo is a JavaScript library that makes it easy to subscribe to channels and listen for the events your Laravel app broadcasts. With these packages the events travel over Ably.

This repository is Ably's fork of [Laravel Echo](https://github.com/laravel/echo). It keeps upstream's public API and adds a native Ably connector, built on Ably's [`@ably/pubsub-device`](https://www.npmjs.com/package/@ably/pubsub-device) SDK. The `2.x` line is synced with upstream `laravel/echo` 2.x.

On the server, the native Ably connector (the default `ably` broadcaster) needs [`ably/laravel-broadcaster`](https://github.com/ably/laravel-broadcaster) 2.x. Echo 2.x works only with that version, so upgrade both together.

## Packages

| Package                     | npm                                                            | Documentation                                            |
| --------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| `@ably/laravel-echo`        | [npm](https://www.npmjs.com/package/@ably/laravel-echo)        | [packages/laravel-echo](packages/laravel-echo/README.md) |
| `@ably/laravel-echo-react`  | [npm](https://www.npmjs.com/package/@ably/laravel-echo-react)  | [packages/react](packages/react/README.md)               |
| `@ably/laravel-echo-vue`    | [npm](https://www.npmjs.com/package/@ably/laravel-echo-vue)    | [packages/vue](packages/vue/README.md)                   |
| `@ably/laravel-echo-svelte` | [npm](https://www.npmjs.com/package/@ably/laravel-echo-svelte) | [packages/svelte](packages/svelte/README.md)             |

The React, Vue and Svelte packages use `@ably/laravel-echo` as a peer dependency, so install it next to them. All four packages share one version number.

## Documentation

- Setup, options and troubleshooting: the [`@ably/laravel-echo` README](packages/laravel-echo/README.md).
- Upgrading, and moving from Pusher or Reverb: [UPDATING.md](UPDATING.md) and [Migrating from Pusher or Reverb](UPDATING.md#migrating-from-pusher-or-reverb).
- Release notes: [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md).
- Ably: the [Ably documentation](https://ably.com/docs).
- Laravel broadcasting: the [Laravel documentation](https://laravel.com/docs/broadcasting).
- Examples: the [laravel-broadcast-app](https://github.com/ably-labs/laravel-broadcast-app) Laravel 13 demo apps: [Blade](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/blade) (plain JavaScript), [React](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/react), [Vue](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/vue) and [Svelte](https://github.com/ably-labs/laravel-broadcast-app/tree/main/apps/svelte).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Maintainers publish releases by following [RELEASE.md](RELEASE.md). Support: [.github/SUPPORT.md](.github/SUPPORT.md). Code of conduct: [.github/CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md).

## Security

To report a security vulnerability, see the [security policy](.github/SECURITY.md).

## License

Laravel Echo and this fork are open-source software licensed under the [MIT license](LICENSE.md).
