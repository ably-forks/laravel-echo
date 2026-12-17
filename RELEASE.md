# Release instructions

This repository publishes four packages with one shared version (lockstep), using [semantic versioning](https://semver.org/):

- `@ably/laravel-echo`
- `@ably/laravel-echo-react`
- `@ably/laravel-echo-vue`
- `@ably/laravel-echo-svelte`

Releases of the 2.x line are made from the `2.x` branch and are published manually by a maintainer, the same way as the 1.x releases. One git tag, `ably-echo-<version>` (for example `ably-echo-2.0.0`), covers all four packages. Below, `<version>` is the version being released (for example `2.0.0` or `2.0.0-rc.0`).

The checks that CI runs are described in [CONTRIBUTING.md](CONTRIBUTING.md). Upgrade notes are in [UPDATING.md](UPDATING.md).

Run every command in this file from the repository root. You need `git`, `node`, `pnpm` and `npm`, and publish rights to the `@ably` scope on npm.

## Why releases are packed by script

The 1.1.0 release shipped a stale git-ignored `dist/` and the upstream README, because `prepublishOnly` is skipped under `ignore-scripts=true`. `npm run release:pack` therefore does a clean build and checks every package. Publish only the files it creates.

## Rules

- **Publish by hand, from the tarballs.** There is no release workflow and no npm token in CI. A maintainer runs `npm publish <tarball>` for each of the four tarballs that `release:pack` created, and never publishes a folder. Always publish the tarballs from the `release:pack` you just ran on the tag, never older ones.
- **Never rely on `prepublish*` or `postpublish` scripts.** Setups with `ignore-scripts=true` skip them. `release:pack` builds explicitly.
- **Release together with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster).** With the `ably` broadcaster, Echo 2.x works only with laravel-broadcaster 2.x. Release on the same day as the matching laravel-broadcaster release. Echo may go first. laravel-broadcaster must never go first.
- **Only maintainers release.** No agent or automation may bump, tag, push or publish a real release. Every push, tag, GitHub release and npm action needs the maintainers' explicit go-ahead.

## Rehearsal

Rehearse before you release, for example while you prepare the release PR. The rehearsal is `release:pack` with `--dry-run`, which does everything in step 7 except the tag and clean-tree checks, so it works on any checkout:

```sh
npm run release:pack -- <version> --dry-run
```

It differs from a real run in these ways:

- It warns loudly.
- It does not print publish commands as ready to run, because tarballs from an untagged checkout must never be published.
- It writes the tarballs to a new temporary directory under the system temp directory, and prints the path. Nothing removes it automatically, so delete it when you are done.

To choose the directory, add `--out <dir>`:

- A relative path is taken from the directory you ran `npm run` in, not the repository root.
- The directory must be absent or empty.
- `release:pack` refuses a non-empty directory, a file, or the repository itself or any directory containing it.
- It never deletes anything in that directory.

To check one tarball without publishing it, run `npm publish --dry-run <path to the tarball, starting with ./ or /> --tag <dist-tag>`. Use the tarball path that the dry run printed.

## Steps

1. Create a release branch from an up-to-date `2.x`, named `release/<version>`:

    ```sh
    git checkout 2.x
    git pull origin 2.x
    git checkout -b release/<version>
    ```

    Check: `git status` reports a clean working tree.

2. Set the version in the four packages:

    ```sh
    node scripts/release.js bump <version>
    pnpm install
    ```

    `bump` sets `<version>` in the four `package.json` files and the React, Vue and Svelte packages' peer dependency on `@ably/laravel-echo` (`^<version>` for a release, `^X.Y.Z-rc.0` for `X.Y.Z-rc.N`), then checks that they agree. Do not use `npm version`: it refuses a dirty tree after the first package. The lockfile does not normally change after `pnpm install`, but commit it if it does.

    Check: `git diff --stat` lists the four `package.json` files, and `pnpm-lock.yaml` only if it changed.

3. Update [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md). Run [`github_changelog_generator`](https://github.com/github-changelog-generator/github-changelog-generator) to draft the entry, then edit it by hand:
    1. Generate a GitHub token with repo access [here](https://github.com/settings/tokens/new?description=GitHub%20Changelog%20Generator%20token) and export it as `GITHUB_TOKEN_WITH_REPO_ACCESS`.
    2. Run the generator:

        ```sh
        github_changelog_generator -u ably-forks -p laravel-echo --since-tag ably-echo-<previous-version> --output delta.md --token $GITHUB_TOKEN_WITH_REPO_ACCESS
        ```

        `--output delta.md` writes the changes made after `--since-tag` to a new file, so the existing changelog is untouched.

    3. Insert the contents of `delta.md` at the top of [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md). Rename the "Unreleased" heading and update its links to the current version numbers.
    4. Make sure the "Full Changelog" link points to the new version tag instead of `HEAD`.
    5. Delete `delta.md`. It sits in the repository root, and step 7 needs a clean working tree.

    Check: `git status` shows only the version files and CHANGELOG-ABLY.md as changed.

4. Commit the version bump and [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md), push the branch and make a PR against `2.x`. CI runs `pnpm run check:versions` and `node scripts/release.js check --pack`, which check the versions and the packed tarballs but publish nothing.

    Check: CI passes on the PR.

5. Once the PR is approved, merge it into `2.x`.
6. Pull the merged `2.x`, create the tag on it and push the tag:

    ```sh
    git checkout 2.x
    git pull origin 2.x
    git tag ably-echo-<version>
    git push origin ably-echo-<version>
    ```

    Check: `git tag --points-at HEAD` lists `ably-echo-<version>` (it may list other tags too).

7. Pack the release from the tag. `release:pack` packs the current checkout, so commit or stash any local changes first, then run:

    ```sh
    git checkout ably-echo-<version>
    npm run release:pack -- <version>
    ```

    - Option: add `--tag <dist-tag>` to choose the dist-tag in the printed publish commands. It defaults to `next` for a release candidate and `latest` otherwise, and `release:pack` refuses `latest` for a release candidate.
    - It refuses to run if the packages are not at that version, if HEAD is not that tag or if the working tree is not clean.
    - It installs with the frozen lockfile, builds all four packages from scratch and packs them with `pnpm pack`. `pnpm pack` rewrites the `workspace:` and `catalog:` ranges; `npm pack` would not.
    - It creates the four tarballs in `release-tarballs/` (git-ignored). A real run without `--out` wipes that folder just before packing.
    - It checks the lockstep versions and the adapters' peer range, each tarball's name, version and README, every file that `main`, `module`, `types`, `svelte` and `exports` name, that no `workspace:` or `catalog:` range is left, and the version embedded in the core's bundle. If any check fails, it deletes the tarballs it just made.
    - It prints each tarball's integrity and the publish commands. The printed commands use absolute paths.

    Check: the command exits successfully and prints four integrities and four publish commands.

8. Publish the tarballs, never a folder, in this order: the core first, because the adapters peer-depend on it, then React, Vue and Svelte. Run `npm whoami` first and log in if it fails. Then run the commands that `release:pack` printed. If you type them yourself, run them from the repository root and start the path with `./` or `/`, because npm reads a bare `release-tarballs/<file>.tgz` as a GitHub shorthand and fails:

    ```sh
    npm publish ./release-tarballs/ably-laravel-echo-<version>.tgz --tag <dist-tag>
    npm publish ./release-tarballs/ably-laravel-echo-react-<version>.tgz --tag <dist-tag>
    npm publish ./release-tarballs/ably-laravel-echo-vue-<version>.tgz --tag <dist-tag>
    npm publish ./release-tarballs/ably-laravel-echo-svelte-<version>.tgz --tag <dist-tag>
    ```

    The dist-tag is `latest` for a release and `next` for a release candidate (`X.Y.Z-rc.N`), so that a release candidate never becomes `latest`. Without `--tag`, npm would tag a release candidate `latest`.

    Check: each `npm publish` finishes without an error. If one fails, see "If a publish fails part way".

9. Check each package on npm. The packages are `laravel-echo`, `laravel-echo-react`, `laravel-echo-vue` and `laravel-echo-svelte`. For each one, run:

    ```sh
    npm view @ably/<package>@<version> dist.integrity
    npm view @ably/<package> dist-tags
    ```

    Check: the integrity matches the one that `release:pack` printed, and the dist-tags show the version under the tag you published with.

10. Publish the release notes:
    1. Visit https://github.com/ably-forks/laravel-echo/tags and add release notes to the release. You can generally copy the notes you added to the changelog. Mark a release candidate as a pre-release.
    2. Update the [Ably Changelog](https://changelog.ably.com/) (via [headwayapp](https://headwayapp.co/)) with the same notes.

## If a publish fails part way

- The packages published before the failure are live, and npm does not allow republishing a version. **Do not unpublish.**
- Fix the cause (for example a missing login or a one-time password), then run the remaining `npm publish` commands from the repository root, with the same `./release-tarballs/` paths, in the same order. Do not run `release:pack` again, which would rebuild the tarballs and change their integrity. Do not publish the GitHub release as final, or announce it, until all four packages have the same version on npm.
- If a tarball itself is wrong, publish a new patch version with a new release PR and tag.

## Release candidates and the release branch

- Publish `X.Y.Z-rc.N` first, under the dist-tag `next`, and test it with a [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x build before publishing `X.Y.Z` under `latest`.
- Before releasing, check that `2.x` is the repository's default branch on GitHub, and do not move the default to another branch.
- Each package's `publishConfig` sets `access: public`, so a package that is new on npm is published publicly.
- `publishConfig` has no `provenance: true`, because npm can only generate provenance from a supported CI provider and a local `npm publish` fails with it. Add it back if publishing moves to CI.

## 1.x maintenance releases

1.x releases (`@ably/laravel-echo` 1.x only) are made from the `1.x` branch, following the release process documented there.

- Publish them with `--tag latest-1`, so that they don't replace 2.x as `latest`. npm rejects `1.x` as a tag name, because it reads as a version range.
- Do not mark their GitHub releases as the latest release.
- If a 1.x release was published without that tag by mistake, repair the tags:

    ```sh
    npm dist-tag add @ably/laravel-echo@<2.x-version> latest
    npm dist-tag add @ably/laravel-echo@<1.x-version> latest-1
    ```
