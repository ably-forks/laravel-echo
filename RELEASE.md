# Release Instructions

This repository publishes four packages with one shared version (lockstep), using [semantic versioning](http://semver.org/):

- `@ably/laravel-echo`
- `@ably/laravel-echo-react`
- `@ably/laravel-echo-vue`
- `@ably/laravel-echo-svelte`

Releases of the 2.x line are made from the `2.x` branch and are published manually by a maintainer, the same way as the 1.x releases. One git tag, `ably-echo-<version>` (for example `ably-echo-2.0.0`), covers all four packages. Below, `<version>` is the version being released (for example `2.0.0` or `2.0.0-rc.0`).

The checks that CI runs are described in [CONTRIBUTING.md](CONTRIBUTING.md). Upgrade notes are in [UPDATING.md](UPDATING.md).

**Why:** a stale git-ignored `dist/` and the upstream README were once published, because `prepublishOnly` is skipped under `ignore-scripts=true`. So `npm run release:pack` does a clean build and checks every package, and you only publish the files it creates.

## Rules

- **Publish by hand, from the tarballs.** There is no release workflow and no npm token in CI. A maintainer runs `npm publish <tarball>` for each of the four tarballs that `release:pack` created, and never publishes a folder.
- **Never rely on `prepublish*` or `postpublish` scripts.** Setups with `ignore-scripts=true` skip them. `release:pack` builds explicitly.
- **Release together with [laravel-broadcaster](https://github.com/ably/laravel-broadcaster).** With the `ably` broadcaster, Echo 2.x works only with laravel-broadcaster 2.x. Release on the same day as the matching laravel-broadcaster release: Echo may go first, **never laravel-broadcaster first**.
- **Only maintainers release.** No agent or automation bumps, tags, pushes or publishes a real release, and every push, tag, GitHub release and npm action needs the maintainers' explicit go-ahead.

## Steps

1. Create a new branch for the release from an up-to-date `2.x`, named like `release/<version>`.
2. Set the version in the four packages: `node scripts/release.js bump <version>`. It sets `<version>` in the four `package.json` files and the React, Vue and Svelte packages' peer dependency on `@ably/laravel-echo` (`^<version>` for a release, `^X.Y.Z-rc.0` for `X.Y.Z-rc.N`), then checks that they agree. It replaces `npm version`, which refuses a dirty tree after the first package. Run `pnpm install`; the lockfile does not normally change, but commit it if it does.
3. Run [`github_changelog_generator`](https://github.com/github-changelog-generator/github-changelog-generator) to automate the update of the [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md). This may require some manual intervention, both in terms of how the command is run and how the change log file is modified. Your mileage may vary:
    - The command you will need to run will look something like this: `github_changelog_generator -u ably-forks -p laravel-echo --since-tag ably-echo-<previous-version> --output delta.md --token $GITHUB_TOKEN_WITH_REPO_ACCESS`. Generate token [here](https://github.com/settings/tokens/new?description=GitHub%20Changelog%20Generator%20token).
    - Using the command above, `--output delta.md` writes changes made after `--since-tag` to a new file.
    - The contents of that new file (`delta.md`) then need to be manually inserted at the top of the [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md), changing the "Unreleased" heading and linking with the current version numbers. Then delete `delta.md`: it sits in the repository root, and step 7 needs a clean working tree.
    - Also ensure that the "Full Changelog" link points to the new version tag instead of the `HEAD`.
4. Commit the version bump and [CHANGELOG-ABLY.md](CHANGELOG-ABLY.md), and make a PR against `2.x`. CI runs `pnpm run check:versions` and `node scripts/release.js check --pack`, which check the versions and the packed tarballs but publish nothing.
5. Once the PR is approved, merge it into `2.x`.
6. Update your local `2.x` and tag it, then push the tag: `git checkout 2.x && git pull origin 2.x && git tag ably-echo-<version> && git push origin ably-echo-<version>`.
7. `release:pack` packs the current checkout, so commit or stash any local changes, then check out the release tag: `git checkout ably-echo-<version>`. `git tag --points-at HEAD` must list `ably-echo-<version>` (it may list other tags too). Then run `npm run release:pack -- <version>` (add `--tag <dist-tag>` to choose the dist-tag in the printed publish commands; it defaults to `next` for a release candidate and `latest` otherwise, and `release:pack` refuses `latest` for a release candidate). It refuses to run if the packages are not at that version, if HEAD is not that tag or if the working tree is not clean. It then installs with the frozen lockfile, builds all four packages from scratch and packs them with `pnpm pack` (which rewrites the `workspace:` and `catalog:` ranges; `npm pack` would not). It creates the four tarballs in `release-tarballs/` (git-ignored, and wiped just before packing in a real run without `--out`). It checks the lockstep versions and the adapters' peer range, each tarball's name, version and README, every file that `main`, `module`, `types`, `svelte` and `exports` name, no `workspace:` or `catalog:` range left, and the version embedded in the core's bundle, and deletes the tarballs it just made if any check fails. It prints each tarball's integrity and the publish commands. The commands it prints use absolute paths. If you type them yourself, start the path with `./` or `/`: npm reads a bare `release-tarballs/<file>.tgz` as a GitHub shorthand and fails. Always publish the tarballs created by the `release:pack` you just ran on the tag, never older ones.
8. Publish the tarballs, never a folder, in this order: the core first, because the adapters peer-depend on it, then React, Vue and Svelte. Run `npm whoami` (log in first if it fails), then the commands that `release:pack` printed. If you type them yourself, run them from the repository root:
    - `npm publish ./release-tarballs/ably-laravel-echo-<version>.tgz --tag <dist-tag>`
    - `npm publish ./release-tarballs/ably-laravel-echo-react-<version>.tgz --tag <dist-tag>`
    - `npm publish ./release-tarballs/ably-laravel-echo-vue-<version>.tgz --tag <dist-tag>`
    - `npm publish ./release-tarballs/ably-laravel-echo-svelte-<version>.tgz --tag <dist-tag>`

    The dist-tag is `latest` for a release and `next` for a release candidate (`X.Y.Z-rc.N`), so that a release candidate never becomes `latest`. Without `--tag`, npm would tag a release candidate `latest`.

9. For each package, check `npm view @ably/<package>@<version> dist.integrity` against the integrity that `release:pack` printed (for example `npm view @ably/laravel-echo@<version> dist.integrity`), and `npm view @ably/<package> dist-tags` for the tags. The packages are `laravel-echo`, `laravel-echo-react`, `laravel-echo-vue` and `laravel-echo-svelte`.
10. Visit https://github.com/ably-forks/laravel-echo/tags and add release notes to the release (generally you can just copy the notes you added to the CHANGELOG), marking a release candidate as a pre-release, and update the [Ably Changelog](https://changelog.ably.com/) (via [headwayapp](https://headwayapp.co/)) with the same notes.

## Rehearsal

`npm run release:pack -- <version> --dry-run` does everything in step 7 except the tag and clean-tree checks, so you can rehearse on any checkout, for example while preparing a release PR. It warns loudly, writes the tarballs to a new temporary directory (or the one given with `--out <dir>`; a relative path is taken from the directory you ran `npm run` in, not the repository root, and the directory must be absent or empty: `release:pack` refuses a non-empty directory, a file, or the repository itself or any directory containing it, and never deletes anything in it) and does not print publish commands as ready to run: tarballs from an untagged checkout must never be published. You can check one with `npm publish --dry-run <path to the tarball, starting with ./ or /> --tag <dist-tag>`, which does not publish. A dry run without `--out` writes to a new temporary directory under the system temp directory (its path is printed), and nothing removes it automatically, so delete it when you are done.

## If a publish fails part way

- The packages published before the failure are live, and npm does not allow republishing a version. **Do not unpublish.**
- Fix the cause (for example a missing login or a one-time password), then run the remaining `npm publish` commands from the repository root, with the same `./release-tarballs/` paths, in the same order. Do not run `release:pack` again, which would rebuild the tarballs and change their integrity. Do not publish the GitHub release as final, or announce it, until all four packages have the same version on npm.
- If a tarball itself is wrong, publish a new patch version with a new release PR and tag.

## Release candidates and 2.0.0

- Publish `2.0.0-rc.N` first, under the dist-tag `next`, and test it with a [laravel-broadcaster](https://github.com/ably/laravel-broadcaster) 2.x build before publishing `2.0.0` under `latest`.
- `2.x` is the repository's default branch on GitHub. Check that it still is before releasing, and do not move the default to another branch.
- The first publish of `@ably/laravel-echo-react`, `-vue` and `-svelte` creates those packages on npm, so the publishing maintainer needs publish rights to the `@ably` scope. Their `publishConfig` sets `access: public`.
- `publishConfig` has no `provenance: true`, because npm can only generate provenance from a supported CI provider and a local `npm publish` fails with it. Add it back if publishing moves to CI.

## 1.x maintenance releases

1.x releases (`@ably/laravel-echo` 1.x only) are made from the `1.x` branch, following the release process documented there. Publish them with `--tag latest-1`, so that they don't replace 2.x as `latest`. (npm rejects `1.x` as a tag name, because it reads as a version range.) Their GitHub releases are not marked as the latest release. If a 1.x release was published without that tag by mistake, repair the tags: `npm dist-tag add @ably/laravel-echo@<2.x-version> latest` and `npm dist-tag add @ably/laravel-echo@<1.x-version> latest-1`.
