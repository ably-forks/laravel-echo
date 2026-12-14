#!/usr/bin/env node

/*
 * Lockstep release tooling for the four published packages (@ably/laravel-echo and the React, Vue and Svelte
 * packages), which always release together on the same version. Releases are published by hand, as the 1.x line's
 * are: this script never publishes and never touches the registry. See RELEASE.md for the steps.
 *
 *   node scripts/release.js bump <version>
 *       move every version site (the four versions and the adapters' peer range) to <version>
 *   node scripts/release.js check [--pack]
 *       check that every version site agrees (also run in CI); --pack also packs the four packages from the
 *       existing build into a temporary folder and checks each tarball, without building (release-tarballs/
 *       is not touched)
 *   node scripts/release.js pack <version> [--dry-run] [--out <dir>] [--tag <dist-tag>]
 *       `npm run release:pack -- <version>`: clean build, pack the four packages, check each tarball and print
 *       its integrity and the `npm publish` commands. Run it on a checkout of the tag ably-echo-<version>.
 *
 * pack refuses to run unless <version> equals the packages' version and the tag ably-echo-<version> points at HEAD
 * (and the working tree is clean). --dry-run is a rehearsal: it skips only the tag check (and tolerates a dirty
 * tree), writes the tarballs to a temporary directory (or --out), and prints no publish commands, because
 * tarballs built from an untagged checkout must not be published.
 *
 * What is checked: the four versions agree and the version is X.Y.Z or X.Y.Z-rc.N; the adapters' peer range on the
 * core is ^X.Y.Z (^X.Y.Z-rc.0 for a release candidate); in every tarball, the name and version, a README, every file
 * that main, module, types, svelte and exports name (npm pack silently omits missing files: 1.1.0 shipped a stale
 * dist this way), and no workspace: or catalog: range; and the core's bundle embeds LIB_VERSION == <version>.
 *
 * The tarballs are made by `pnpm pack`, which rewrites the workspace: and catalog: ranges; `npm pack` would not.
 * They are published with `npm publish <tarball>` (a path starting with ./ or /), never a folder. The npm dist-tag is `next` for a release
 * candidate and `latest` otherwise.
 *
 * The packages' publishConfig has no `provenance`: npm provenance needs a supported CI provider, so a local
 * `npm publish` with `provenance: true` fails. Add it back when publishing moves to CI.
 *
 * Only maintainers release: no agent or automation runs `bump` or publishes, tags or pushes a real release.
 */

// scripts/ has no @types/node, so type-aware lint sees Node's built-ins as untyped.
/* oxlint-disable typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-call, typescript/no-unsafe-member-access, typescript/no-unsafe-return, no-console */

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const repoRoot = path.resolve(__dirname, "..");
const defaultTarballDir = path.join(repoRoot, "release-tarballs");
const tagPrefix = "ably-echo-";

// Pack and publish order: the adapters peer-depend on the core, so the core goes first.
const packageDirs = [
    "packages/laravel-echo",
    "packages/react",
    "packages/vue",
    "packages/svelte",
];
const adapterDirs = packageDirs.slice(1);
const coreName = "@ably/laravel-echo";

// X.Y.Z or X.Y.Z-rc.N, without leading zeros.
const versionRe =
    /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(-rc\.(?:0|[1-9]\d*))?$/;
// What npm accepts as a dist-tag here: a name, not a valid semver range. npm refuses `1.x`, `v2`, `x` and `v2.0.0`; `latest-1` and `v2-beta` are fine.
const distTagRe = /^[A-Za-z][A-Za-z0-9._-]*$/;
const distTagRangeRe =
    /^v*(?:(?:\d+|[xX])(?:\.(?:\d+|[xX])){0,2}|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

function readJson(relPath) {
    return JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), "utf8"));
}

function writeJson(relPath, value) {
    fs.writeFileSync(
        path.join(repoRoot, relPath),
        JSON.stringify(value, null, 4) + "\n",
    );
}

function fail(message) {
    console.error(`release: ${message}`);
    process.exit(1);
}

/** The adapters' peer range on the core for a version, or null if it is not a release version. */
function peerRange(version) {
    const match = versionRe.exec(version);
    if (!match) {
        return null;
    }
    return match[2] === undefined ? `^${version}` : `^${match[1]}-rc.0`;
}

/** The npm dist-tag for a release version: a release candidate never goes to `latest`. */
function distTag(version) {
    return version.includes("-") ? "next" : "latest";
}

/** The problem with the dist-tag chosen for a version, or null. */
function distTagProblem(version, tag) {
    if (!distTagRe.test(tag) || distTagRangeRe.test(tag)) {
        return `'${tag}' is not a usable npm dist-tag (a name such as next, latest or latest-1, that does not look like a version or a range such as v2, x or 1.x)`;
    }
    if (version.includes("-") && tag === "latest") {
        return `the release candidate ${version} must not be tagged latest`;
    }
    return null;
}

/** The problem with the tags that point at HEAD (null when ably-echo-<version> is among them). */
function tagProblem(version, headTags) {
    const expected = tagPrefix + version;
    const tags = (headTags ?? []).filter(Boolean);
    if (tags.length === 0) {
        return `HEAD is not on a tag; check out the tag with 'git checkout ${expected}'`;
    }
    if (!tags.includes(expected)) {
        return `HEAD is on the tag ${tags.join(", ")}, but the release tag for ${version} is ${expected}`;
    }
    return null;
}

/**
 * The problem with an output directory that pack would write into, or null. It must be absent or an empty
 * directory, and must not be or contain the repository (or any of `protectedDirs`): packing never deletes what the
 * caller pointed it at.
 */
function outDirProblem(outDir, protectedDirs) {
    const resolved = path.resolve(outDir);
    for (const dir of protectedDirs) {
        const relative = path.relative(resolved, path.resolve(dir));
        if (
            relative === "" ||
            (!relative.startsWith("..") && !path.isAbsolute(relative))
        ) {
            return `${resolved} is, or contains, the repository (${path.resolve(dir)}); choose another --out directory`;
        }
    }
    if (!fs.existsSync(resolved)) {
        return null;
    }
    if (!fs.statSync(resolved).isDirectory()) {
        return `${resolved} exists and is not a directory`;
    }
    if (fs.readdirSync(resolved).length > 0) {
        return `${resolved} is not empty; --out must be absent or empty (nothing in it is deleted)`;
    }
    return null;
}

/**
 * Parses the arguments of `pack`: the version is the first argument that is not a flag or a flag's value.
 * Returns { version, dryRun, out, tag } or { error }.
 */
function parsePackArgs(args) {
    const parsed = { version: null, dryRun: false, out: null, tag: null };
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "--dry-run") {
            parsed.dryRun = true;
        } else if (arg === "--out" || arg === "--tag") {
            const value = args[i + 1];
            if (value === undefined || value === "" || value.startsWith("-")) {
                return {
                    error: `${arg} requires a value, got '${value ?? ""}'`,
                };
            }
            parsed[arg.slice(2)] = value;
            i++;
        } else if (arg.startsWith("-")) {
            return { error: `unknown option ${arg}` };
        } else if (parsed.version === null) {
            parsed.version = arg;
        } else {
            return { error: `unexpected argument '${arg}'` };
        }
    }
    return parsed;
}

/** Whether a built bundle embeds the version as LIB_VERSION, tolerant of spacing, minification and quotes. */
function embedsLibVersion(source, version) {
    const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`LIB_VERSION\\s*=\\s*["']${escaped}["']`).test(source);
}

/** The tarball file name for a package name and version. */
function tarballName(name, version) {
    return `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`;
}

/** The sha512 integrity string npm prints and records (`dist.integrity`) for a tarball's bytes. */
function integrityOf(bytes) {
    return `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`;
}

/** A path as one shell word: unchanged when it only has safe characters, else single-quoted. */
function shellQuote(value) {
    return /^[A-Za-z0-9_./:@+=,-]+$/.test(value)
        ? value
        : `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Resolves a --out path. Under `npm run` the working directory is the repository root, and npm records where the
 * user ran it in INIT_CWD, so a relative path is taken from there.
 */
function resolveOutDir(out, env, cwd) {
    return path.resolve(env.INIT_CWD ?? cwd, out);
}

/** The commands that publish the checked tarballs in order, then verify them against the printed integrity. */
function publishCommands(tarballs, version, tag) {
    return {
        publish: tarballs.map(
            (entry) => `npm publish ${shellQuote(entry.file)} --tag ${tag}`,
        ),
        verify: tarballs.map(
            (entry) => `npm view ${entry.name}@${version} dist.integrity`,
        ),
    };
}

/** Every file a manifest's entry points name: main, module, types, svelte and every exports target. */
function entryFiles(manifest) {
    const files = new Set();
    const add = (target) => {
        if (typeof target === "string") {
            files.add(target.replace(/^\.\//, ""));
        } else if (target && typeof target === "object") {
            Object.values(target).forEach(add);
        }
    };
    for (const field of ["main", "module", "types", "svelte"]) {
        add(manifest[field]);
    }
    add(manifest.exports);
    return [...files].sort((a, b) => a.localeCompare(b));
}

/** The problems with a packed manifest and its file list (paths relative to the package root). */
function tarballProblems(manifest, files, version, name) {
    const problems = [];
    if (name !== undefined && manifest.name !== name) {
        problems.push(`name is ${manifest.name}, not ${name}`);
    }
    if (manifest.version !== version) {
        problems.push(`version is ${manifest.version}, not ${version}`);
    }
    if (!files.includes("README.md")) {
        problems.push("README.md is missing");
    }
    for (const file of entryFiles(manifest)) {
        if (!files.includes(file)) {
            problems.push(`${file} is missing (run 'pnpm build')`);
        }
    }
    if (/"(workspace|catalog):/.test(JSON.stringify(manifest))) {
        problems.push("a workspace: or catalog: range was not rewritten");
    }
    return problems;
}

/** Every place a release version is recorded, with the value it must have. */
function versionSites() {
    const version = readJson(packageDirs[0] + "/package.json").version;
    const sites = packageDirs.map((dir) => ({
        name: `${dir}/package.json version`,
        value: readJson(`${dir}/package.json`).version,
        expected: version,
    }));
    for (const dir of adapterDirs) {
        sites.push({
            name: `${dir}/package.json peerDependencies['${coreName}']`,
            value: readJson(`${dir}/package.json`).peerDependencies[coreName],
            expected: peerRange(version) ?? "<not a release version>",
        });
    }
    return { version, sites };
}

/** Checks the version sites; exits with a message if they disagree. Returns the version. */
function checkVersions() {
    const { version, sites } = versionSites();
    if (!versionRe.test(version)) {
        fail(`${version} is not X.Y.Z or X.Y.Z-rc.N`);
    }
    const wrong = sites.filter((site) => site.value !== site.expected);
    if (wrong.length > 0) {
        console.error(
            "release: the version sites disagree; the four packages release in lockstep:",
        );
        for (const site of wrong) {
            console.error(
                `  ${String(site.value).padEnd(14)} ${site.name} (expected ${site.expected})`,
            );
        }
        fail(
            "run 'node scripts/release.js bump <version>' to move every site at once",
        );
    }
    console.log(
        `release: all ${sites.length} version sites agree on ${version}; npm dist-tag ${distTag(version)}`,
    );
    return version;
}

/** Deletes the tarballs this run created (and nothing else), ignoring any that are already gone. */
function discardTarballs(files) {
    for (const file of files) {
        fs.rmSync(file, { force: true });
    }
}

/**
 * Removes a directory made by mkdtemp under the system temp directory, and refuses any other path: this is the only
 * recursive delete in the script besides release-tarballs/.
 */
function removeOwnTempDir(dir, prefix) {
    const resolved = path.resolve(dir);
    const tmp = fs.realpathSync(os.tmpdir());
    const parent = fs.existsSync(path.dirname(resolved))
        ? fs.realpathSync(path.dirname(resolved))
        : path.dirname(resolved);
    if (parent !== tmp || !path.basename(resolved).startsWith(prefix)) {
        return false;
    }
    fs.rmSync(resolved, { recursive: true, force: true });
    return true;
}

/**
 * Packs the four packages with `pnpm pack` into `outDir` (absent or empty, checked by the caller) and checks each
 * tarball. Returns the tarballs in publish order with their integrity. Throws, after deleting the tarballs it
 * created, if a command fails or any tarball is not publishable.
 */
function packAndCheck(version, outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    const problems = [];
    const tarballs = [];
    const created = [];
    try {
        for (const dir of packageDirs) {
            const name = readJson(`${dir}/package.json`).name;
            let file;
            try {
                const out = execFileSync(
                    "pnpm",
                    ["pack", "--json", "--pack-destination", outDir],
                    {
                        cwd: path.join(repoRoot, dir),
                        encoding: "utf8",
                        stdio: ["ignore", "pipe", "inherit"],
                    },
                );
                file = JSON.parse(out.slice(out.indexOf("{"))).filename;
            } catch {
                throw new Error(
                    `pnpm pack failed in ${dir}; see the output above`,
                );
            }
            created.push(file);
            const read = (args) => {
                try {
                    return execFileSync("tar", args, {
                        encoding: "utf8",
                        maxBuffer: 64 * 1024 * 1024,
                    });
                } catch {
                    throw new Error(`tar could not read ${file}`);
                }
            };
            const files = read(["-tzf", file])
                .split("\n")
                .filter(Boolean)
                .map((entry) => entry.replace(/^package\//, ""));
            const readMember = (member) =>
                read(["-xzOf", file, `package/${member}`]);
            const manifest = JSON.parse(readMember("package.json"));
            const found = tarballProblems(manifest, files, version, name);
            if (path.basename(file) !== tarballName(name, version)) {
                found.push(
                    `the tarball is named ${path.basename(file)}, not ${tarballName(name, version)}`,
                );
            }
            // A dist built for another version (the 1.1.0 stale-dist lesson) embeds the wrong version.
            if (
                dir === packageDirs[0] &&
                files.includes("dist/echo.js") &&
                !embedsLibVersion(readMember("dist/echo.js"), version)
            ) {
                found.push(
                    `dist/echo.js does not embed ${version} (stale build?)`,
                );
            }
            for (const problem of found) {
                problems.push(`${path.basename(file)}: ${problem}`);
            }
            tarballs.push({
                name,
                file,
                integrity: integrityOf(fs.readFileSync(file)),
            });
            console.log(
                `release: packed ${path.basename(file)} (${files.length} files, ${entryFiles(manifest).length} entry files)`,
            );
        }
        if (problems.length > 0) {
            throw new Error(
                `the release tarballs are not publishable:\n  ${problems.join("\n  ")}`,
            );
        }
    } catch (error) {
        discardTarballs(created);
        throw error;
    }
    return tarballs;
}

function bump(version) {
    const peer = peerRange(version ?? "");
    if (peer === null) {
        fail(`bump requires X.Y.Z or X.Y.Z-rc.N, got '${version ?? ""}'`);
    }
    // Direct writes, as ably-js does: `pnpm version` refuses a dirty tree after the first package and re-sorts
    // dependencies. JSON.stringify keeps the key order.
    for (const dir of packageDirs) {
        const pkg = readJson(`${dir}/package.json`);
        pkg.version = version;
        if (adapterDirs.includes(dir)) {
            pkg.peerDependencies[coreName] = peer;
        }
        writeJson(`${dir}/package.json`, pkg);
    }
    checkVersions();
    console.log(
        `release: bumped the four packages to ${version} (adapters' peer ${peer}); review with 'git diff' and commit`,
    );
}

function git(...args) {
    return execFileSync("git", args, {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    }).trim();
}

/** Whether `command --version` cannot be run (the tool is not installed or not on PATH). */
function toolMissing(command) {
    try {
        execFileSync(command, ["--version"], { stdio: "ignore" });
        return false;
    } catch {
        return true;
    }
}

/** Every tag that points at HEAD. */
function headTags() {
    return git("tag", "--points-at", "HEAD").split("\n").filter(Boolean);
}

function run(command, args) {
    console.log(`release: $ ${command} ${args.join(" ")}`);
    try {
        execFileSync(command, args, { cwd: repoRoot, stdio: "inherit" });
    } catch {
        fail(`${command} ${args.join(" ")} failed; see the output above`);
    }
}

function pack(args) {
    const parsed = parsePackArgs(args);
    if (
        parsed.error ||
        parsed.version === null ||
        !versionRe.test(parsed.version)
    ) {
        fail(
            `${parsed.error ? `${parsed.error}; ` : ""}usage: npm run release:pack -- <version> [--dry-run] [--out <dir>] [--tag <dist-tag>]; <version> is X.Y.Z or X.Y.Z-rc.N`,
        );
    }
    const { dryRun, out } = parsed;
    const requested = parsed.version;
    const version = checkVersions();
    if (requested !== version) {
        fail(
            `the packages are at ${version}, not ${requested}. Run 'node scripts/release.js bump ${requested}' or check out the release.`,
        );
    }
    const tag = parsed.tag ?? distTag(version);
    const badTag = distTagProblem(version, tag);
    if (badTag) {
        fail(badTag);
    }

    const dirty = git("status", "--porcelain").length > 0;
    const problem = tagProblem(version, headTags());
    if (dryRun) {
        console.warn(
            "release: DRY RUN. A rehearsal only: the tag check is skipped, so these tarballs must NOT be published.",
        );
        if (problem) {
            console.warn(`release: (the tag check would fail: ${problem})`);
        }
        if (dirty) {
            console.warn("release: (the working tree has local changes)");
        }
    } else {
        if (problem) {
            fail(problem);
        }
        if (dirty) {
            fail(
                "the working tree has local changes; commit or stash them, then check out the tag again",
            );
        }
    }

    let outDir =
        out === null ? null : resolveOutDir(out, process.env, process.cwd());
    if (outDir !== null) {
        const outProblem = outDirProblem(outDir, [
            repoRoot,
            git("rev-parse", "--show-toplevel"),
        ]);
        if (outProblem) {
            fail(outProblem);
        }
    }

    // Before anything is deleted: pack and build need pnpm, and npm publishes later.
    for (const tool of ["pnpm", "npm", "tar"]) {
        if (toolMissing(tool)) {
            fail(
                `${tool} cannot be run ('${tool} --version' failed): it is not installed, not on PATH or broken; nothing was changed`,
            );
        }
    }

    // A clean build, always: a stale git-ignored dist/ is how 1.1.0 shipped old code. Never rely on prepublish
    // scripts, which `ignore-scripts=true` skips.
    for (const dir of packageDirs) {
        fs.rmSync(path.join(repoRoot, dir, "dist"), {
            recursive: true,
            force: true,
        });
    }
    outDir ??= dryRun
        ? fs.mkdtempSync(path.join(os.tmpdir(), "ably-echo-rehearsal-"))
        : defaultTarballDir;
    run("pnpm", ["install", "--frozen-lockfile"]);
    run("pnpm", ["build"]);

    // Only release-tarballs/ is ours to wipe; any other directory was checked by outDirProblem.
    if (out === null && !dryRun) {
        fs.rmSync(outDir, { recursive: true, force: true });
    }
    let tarballs;
    try {
        tarballs = packAndCheck(version, outDir);
    } catch (error) {
        fail(error.message);
    }

    console.log(`\nrelease: the four tarballs for ${version} are in ${outDir}`);
    for (const entry of tarballs) {
        console.log(`\nTarball:   ${entry.file}`);
        console.log(`Package:   ${entry.name}@${version}`);
        console.log(`Integrity: ${entry.integrity}`);
    }
    const commands = publishCommands(tarballs, version, tag);
    if (dryRun) {
        console.log(
            `\nrelease: DRY RUN, not publishable. For a real release, check out ${tagPrefix}${version} and run without --dry-run.`,
        );
        console.log(
            "Rehearsal publish check (offline, publishes nothing):\n  " +
                commands.publish
                    .map((command) => `${command} --dry-run`)
                    .join("\n  "),
        );
        return;
    }
    console.log(
        `\nPublish the tarballs in this order, never a folder (dist-tag ${tag}). Run 'npm whoami' first; log in if it fails:\n  ` +
            commands.publish.join("\n  "),
    );
    console.log(
        "\nThen check that each integrity matches the one printed above:\n  " +
            commands.verify.join("\n  "),
    );
}

/** The unknown arguments of `check`, which takes only --pack. */
function unknownCheckArgs(args) {
    return args.filter((arg) => arg !== "--pack");
}

function check(args) {
    const unknown = unknownCheckArgs(args);
    if (unknown.length > 0) {
        fail(`unknown argument ${unknown.join(" ")}: usage: check [--pack]`);
    }
    const version = checkVersions();
    if (args.includes("--pack")) {
        // A temporary folder, so that this never touches release-tarballs/, which a release may depend on.
        const prefix = "ably-echo-check-";
        const outDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
        let failure = null;
        let tarballs = [];
        try {
            tarballs = packAndCheck(version, outDir);
        } catch (error) {
            failure = error;
        } finally {
            removeOwnTempDir(outDir, prefix);
        }
        if (failure) {
            fail(failure.message);
        }
        console.log(
            `release: the four tarballs are packable and complete for ${version}`,
        );
        return tarballs;
    }
    return version;
}

module.exports = {
    distTag,
    discardTarballs,
    distTagProblem,
    embedsLibVersion,
    entryFiles,
    integrityOf,
    outDirProblem,
    parsePackArgs,
    peerRange,
    publishCommands,
    removeOwnTempDir,
    resolveOutDir,
    shellQuote,
    tagProblem,
    toolMissing,
    tarballName,
    tarballProblems,
    unknownCheckArgs,
    versionRe,
};

if (require.main === module) {
    const [, , command, ...rest] = process.argv;
    switch (command) {
        case "check":
            check(rest);
            break;
        case "bump":
            bump(rest[0]);
            break;
        case "pack":
            pack(rest);
            break;
        default:
            fail(
                `unknown command '${command ?? ""}': use bump <version>, check [--pack], or pack <version> [--dry-run] [--out <dir>] [--tag <dist-tag>]`,
            );
    }
}
