// Tests for the pure parts of scripts/release.js: node --test scripts/release.test.js

// scripts/ has no @types/node, so type-aware lint sees Node's built-ins as untyped.
/* oxlint-disable typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/no-unsafe-call, typescript/no-unsafe-member-access, typescript/no-unsafe-return, typescript/no-floating-promises */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const {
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
    tarballName,
    tarballProblems,
    toolMissing,
    unknownCheckArgs,
} = require("./release.js");

test("the adapters' peer range follows the version", () => {
    assert.equal(peerRange("2.0.0"), "^2.0.0");
    assert.equal(peerRange("2.1.0"), "^2.1.0");
    assert.equal(peerRange("0.0.0"), "^0.0.0");
    assert.equal(peerRange("2.0.0-rc.0"), "^2.0.0-rc.0");
    assert.equal(peerRange("2.1.0-rc.2"), "^2.1.0-rc.0");
    assert.equal(peerRange("2.0.0-rc.10"), "^2.0.0-rc.0");
});

test("only X.Y.Z and X.Y.Z-rc.N without leading zeros are release versions", () => {
    for (const version of [
        "2.0",
        "v2.0.0",
        "ably-echo-2.0.0",
        "2.0.0-beta.1",
        "2.0.0-rc",
        "2.0.0-rc.1.2",
        "2.0.0+build",
        "02.0.0",
        "2.00.0",
        "2.0.01",
        "2.0.0-rc.01",
        "",
    ]) {
        assert.equal(peerRange(version), null, version);
    }
});

test("a release candidate never gets the dist-tag latest", () => {
    assert.equal(distTag("2.0.0"), "latest");
    assert.equal(distTag("2.0.0-rc.0"), "next");
    assert.equal(distTag("2.1.0-rc.3"), "next");
});

const reactManifest = {
    version: "2.0.0",
    main: "dist/index.common.js",
    module: "dist/index.js",
    types: "dist/index.d.ts",
    exports: {
        ".": {
            types: "./dist/index.d.ts",
            "react-native": "./dist/index.common.js",
            import: "./dist/index.js",
            require: "./dist/index.common.cjs",
        },
        "./iife": "./dist/echo-react.iife.js",
    },
    peerDependencies: { "@ably/laravel-echo": "^2.0.0" },
    devDependencies: { "@ably/laravel-echo": "^2.0.0" },
};
const reactFiles = [
    "package.json",
    "README.md",
    "dist/index.common.js",
    "dist/index.common.cjs",
    "dist/index.js",
    "dist/index.d.ts",
    "dist/echo-react.iife.js",
];

test("entry files cover main, module, types, svelte and every exports target", () => {
    assert.deepEqual(entryFiles(reactManifest), [
        "dist/echo-react.iife.js",
        "dist/index.common.cjs",
        "dist/index.common.js",
        "dist/index.d.ts",
        "dist/index.js",
    ]);
    assert.deepEqual(
        entryFiles({
            svelte: "./dist/index.js",
            exports: {
                ".": {
                    svelte: "./dist/index.js",
                    require: "./dist/index.common.cjs",
                },
            },
        }),
        ["dist/index.common.cjs", "dist/index.js"],
    );
});

test("a complete tarball has no problems", () => {
    assert.deepEqual(tarballProblems(reactManifest, reactFiles, "2.0.0"), []);
});

test("a missing entry file, another version or a workspace: range is a problem", () => {
    const withoutCjs = reactFiles.filter(
        (file) => file !== "dist/index.common.cjs",
    );
    assert.deepEqual(tarballProblems(reactManifest, withoutCjs, "2.0.0"), [
        "dist/index.common.cjs is missing (run 'pnpm build')",
    ]);
    assert.deepEqual(tarballProblems(reactManifest, reactFiles, "2.0.1"), [
        "version is 2.0.0, not 2.0.1",
    ]);
    const unrewritten = {
        ...reactManifest,
        devDependencies: {
            "@ably/laravel-echo": "workspace:^",
            typescript: "catalog:",
        },
    };
    assert.deepEqual(tarballProblems(unrewritten, reactFiles, "2.0.0"), [
        "a workspace: or catalog: range was not rewritten",
    ]);
});

test("a tarball without a README is a problem", () => {
    const files = reactFiles.filter((file) => file !== "README.md");
    assert.deepEqual(tarballProblems(reactManifest, files, "2.0.0"), [
        "README.md is missing",
    ]);
});

test("a tarball is checked against its package name", () => {
    const manifest = { ...reactManifest, name: "@ably/laravel-echo-react" };
    assert.deepEqual(
        tarballProblems(
            manifest,
            reactFiles,
            "2.0.0",
            "@ably/laravel-echo-react",
        ),
        [],
    );
    assert.deepEqual(
        tarballProblems(
            manifest,
            reactFiles,
            "2.0.0",
            "@ably/laravel-echo-vue",
        ),
        ["name is @ably/laravel-echo-react, not @ably/laravel-echo-vue"],
    );
});

test("peerDependencies on the core are not workspace ranges in a rewritten manifest", () => {
    const rewritten = {
        ...reactManifest,
        peerDependencies: { "@ably/laravel-echo": "^2.0.0" },
        dependencies: { "@ably/laravel-echo": "workspace:^" },
    };
    assert.deepEqual(tarballProblems(rewritten, reactFiles, "2.0.0"), [
        "a workspace: or catalog: range was not rewritten",
    ]);
});

test("the release tag must be among the tags on HEAD", () => {
    assert.equal(tagProblem("2.0.0", ["ably-echo-2.0.0"]), null);
    assert.equal(tagProblem("2.0.0-rc.1", ["ably-echo-2.0.0-rc.1"]), null);
    // HEAD may carry several tags: the release tag only has to be one of them.
    assert.equal(
        tagProblem("2.0.0", ["latest-build", "ably-echo-2.0.0"]),
        null,
    );
    for (const tags of [
        ["v2.0.0"],
        ["2.0.0"],
        ["ably-echo-2.0.1"],
        ["ably-echo-2.0.0-rc.0", "other"],
    ]) {
        assert.match(
            tagProblem("2.0.0", tags),
            /is on the tag .* but the release tag/,
        );
    }
    for (const tags of [[], null, undefined, [""]]) {
        assert.match(
            tagProblem("2.0.0", tags),
            /HEAD is not on a tag.*ably-echo-2\.0\.0/,
        );
    }
});

test("an --out directory must be absent or empty and must not hold the repository", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "release-out-"));
    try {
        const repo = path.join(base, "repo");
        fs.mkdirSync(path.join(repo, "packages"), { recursive: true });
        const protectedDirs = [repo];

        assert.equal(
            outDirProblem(path.join(base, "absent"), protectedDirs),
            null,
        );
        const empty = path.join(base, "empty");
        fs.mkdirSync(empty);
        assert.equal(outDirProblem(empty, protectedDirs), null);

        const full = path.join(base, "full");
        fs.mkdirSync(full);
        fs.writeFileSync(path.join(full, "keep.txt"), "x");
        assert.match(outDirProblem(full, protectedDirs), /is not empty/);
        assert.ok(fs.existsSync(path.join(full, "keep.txt")));

        const file = path.join(base, "file");
        fs.writeFileSync(file, "x");
        assert.match(outDirProblem(file, protectedDirs), /not a directory/);

        // The repository itself, a directory containing it, and a relative path to either.
        for (const dir of [
            repo,
            base,
            path.parse(base).root,
            path.join(repo, "packages", ".."),
        ]) {
            assert.match(
                outDirProblem(dir, protectedDirs),
                /contains, the repository|is, or contains/,
                dir,
            );
        }
        // A directory inside the repository is allowed when empty or absent.
        assert.equal(
            outDirProblem(path.join(repo, "out"), protectedDirs),
            null,
        );
        // A sibling whose name starts like the repository's is not the repository.
        assert.equal(
            outDirProblem(path.join(base, "repo-out"), protectedDirs),
            null,
        );
    } finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test("pack arguments: the version is the first non-flag argument that is not a flag's value", () => {
    assert.deepEqual(parsePackArgs(["2.0.0"]), {
        version: "2.0.0",
        dryRun: false,
        out: null,
        tag: null,
    });
    assert.deepEqual(
        parsePackArgs(["2.0.0", "--dry-run", "--out", "d", "--tag", "next"]),
        {
            version: "2.0.0",
            dryRun: true,
            out: "d",
            tag: "next",
        },
    );
    // Flags before the version, and a flag value that looks like a version.
    assert.deepEqual(parsePackArgs(["--out", "dir", "2.0.0"]), {
        version: "2.0.0",
        dryRun: false,
        out: "dir",
        tag: null,
    });
    assert.deepEqual(parsePackArgs(["--dry-run", "--tag", "2.0.0", "2.0.1"]), {
        version: "2.0.1",
        dryRun: true,
        out: null,
        tag: "2.0.0",
    });
    // No version: a flag's value is never taken for it.
    assert.equal(parsePackArgs(["--tag", "2.0.0"]).version, null);
    assert.equal(parsePackArgs(["--out", "2.0.0"]).version, null);
    assert.equal(parsePackArgs([]).version, null);
    // Bad input.
    assert.match(
        parsePackArgs(["2.0.0", "--out"]).error,
        /--out requires a value/,
    );
    assert.match(
        parsePackArgs(["2.0.0", "--tag", "--dry-run"]).error,
        /--tag requires a value/,
    );
    assert.match(
        parsePackArgs(["2.0.0", "--force"]).error,
        /unknown option --force/,
    );
    assert.match(
        parsePackArgs(["2.0.0", "2.0.1"]).error,
        /unexpected argument '2.0.1'/,
    );
});

test("a dist-tag must be a name, and a release candidate must not take latest", () => {
    assert.equal(distTagProblem("2.0.0", "latest"), null);
    assert.equal(distTagProblem("2.0.0", "latest-1"), null);
    for (const tag of ["v2-beta", "x-beta"]) {
        assert.equal(distTagProblem("2.0.0", tag), null, tag);
    }
    assert.equal(distTagProblem("2.0.0-rc.0", "next"), null);
    assert.match(
        distTagProblem("2.0.0-rc.0", "latest"),
        /must not be tagged latest/,
    );
    for (const tag of [
        "1.x",
        "2",
        "",
        "-x",
        "a b",
        "v2",
        "x",
        "X",
        "v2.0.0",
        "x.1",
        "v2.x",
        "v1.2.3-rc.1",
    ]) {
        assert.match(
            distTagProblem("2.0.0", tag),
            /not a usable npm dist-tag/,
            tag,
        );
    }
});

test("the embedded version is found whatever the spacing, minification or quotes", () => {
    for (const source of [
        'static LIB_VERSION = "2.0.0";',
        'static LIB_VERSION="2.0.0",',
        "static LIB_VERSION = '2.0.0'",
        'LIB_VERSION  =  "2.0.0"',
    ]) {
        assert.equal(embedsLibVersion(source, "2.0.0"), true, source);
    }
    for (const source of [
        'LIB_VERSION = "2.0.1"',
        'LIB_VERSION = "12.0.0"',
        'LIB_VERSION = "2x0y0"',
        'version = "2.0.0"',
        "",
    ]) {
        assert.equal(embedsLibVersion(source, "2.0.0"), false, source);
    }
    assert.equal(
        embedsLibVersion('LIB_VERSION="2.0.0-rc.1"', "2.0.0-rc.1"),
        true,
    );
    assert.equal(
        embedsLibVersion('LIB_VERSION="2.0.0-rc.1"', "2.0.0-rc.10"),
        false,
    );
});

test("tarball names follow the package names", () => {
    assert.equal(
        tarballName("@ably/laravel-echo", "2.0.0"),
        "ably-laravel-echo-2.0.0.tgz",
    );
    assert.equal(
        tarballName("@ably/laravel-echo-react", "2.0.0"),
        "ably-laravel-echo-react-2.0.0.tgz",
    );
    assert.equal(
        tarballName("@ably/laravel-echo-vue", "2.0.0-rc.0"),
        "ably-laravel-echo-vue-2.0.0-rc.0.tgz",
    );
    assert.equal(
        tarballName("@ably/laravel-echo-svelte", "2.0.0"),
        "ably-laravel-echo-svelte-2.0.0.tgz",
    );
});

test("the integrity is npm's sha512 of the tarball bytes", () => {
    // sha512 of the empty input, base64
    assert.equal(
        integrityOf(Buffer.alloc(0)),
        "sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg==",
    );
});

test("the publish commands publish the tarballs, never folders, core first, then verify them", () => {
    const tarballs = [
        { name: "@ably/laravel-echo", file: "/t/ably-laravel-echo-2.0.0.tgz" },
        {
            name: "@ably/laravel-echo-react",
            file: "/t/ably-laravel-echo-react-2.0.0.tgz",
        },
    ];
    assert.deepEqual(publishCommands(tarballs, "2.0.0", "latest"), {
        publish: [
            "npm publish /t/ably-laravel-echo-2.0.0.tgz --tag latest",
            "npm publish /t/ably-laravel-echo-react-2.0.0.tgz --tag latest",
        ],
        verify: [
            "npm view @ably/laravel-echo@2.0.0 dist.integrity",
            "npm view @ably/laravel-echo-react@2.0.0 dist.integrity",
        ],
    });
    assert.ok(
        publishCommands(tarballs, "2.0.0-rc.0", "next").publish.every(
            (command) => command.endsWith("--tag next"),
        ),
    );
});

test("a missing tool is detected before anything is deleted", () => {
    assert.equal(toolMissing("ably-echo-no-such-tool-xyz"), true);
    assert.equal(toolMissing("node"), false);
});

test("a failed check discards only the tarballs this run created", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-discard-"));
    try {
        const made = [path.join(dir, "a.tgz"), path.join(dir, "b.tgz")];
        const other = path.join(dir, "keep.tgz");
        for (const file of [...made, other]) {
            fs.writeFileSync(file, "x");
        }
        fs.rmSync(made[1]);
        discardTarballs(made);
        assert.deepEqual(fs.readdirSync(dir), ["keep.tgz"]);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test("only the script's own temp folder is removed recursively", () => {
    const prefix = "release-own-";
    const own = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    fs.writeFileSync(path.join(own, "x.tgz"), "x");
    assert.equal(removeOwnTempDir(own, prefix), true);
    assert.equal(fs.existsSync(own), false);

    // Wrong prefix, a folder outside the temp directory, and the temp directory itself are refused.
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "release-other-"));
    const outside = fs.mkdtempSync(path.join(__dirname, "release-own-"));
    try {
        assert.equal(removeOwnTempDir(other, prefix), false);
        assert.equal(fs.existsSync(other), true);
        assert.equal(removeOwnTempDir(outside, prefix), false);
        assert.equal(fs.existsSync(outside), true);
        assert.equal(removeOwnTempDir(os.tmpdir(), prefix), false);
    } finally {
        fs.rmSync(other, { recursive: true, force: true });
        fs.rmSync(outside, { recursive: true, force: true });
    }
});

test("a printed path is shell-quoted only when it needs it", () => {
    assert.equal(
        shellQuote("/t/ably-laravel-echo-2.0.0.tgz"),
        "/t/ably-laravel-echo-2.0.0.tgz",
    );
    assert.equal(shellQuote("/a b/x.tgz"), "'/a b/x.tgz'");
    assert.equal(shellQuote("/it's/x.tgz"), "'/it'\\''s/x.tgz'");
    assert.equal(shellQuote("/a$b/x.tgz"), "'/a$b/x.tgz'");
    const tarballs = [{ name: "@ably/laravel-echo", file: "/my dir/a.tgz" }];
    assert.equal(
        publishCommands(tarballs, "2.0.0", "next").publish[0],
        "npm publish '/my dir/a.tgz' --tag next",
    );
});

test("a relative --out is taken from where npm was invoked", () => {
    assert.equal(
        resolveOutDir("out", { INIT_CWD: "/home/u/proj" }, "/repo"),
        "/home/u/proj/out",
    );
    assert.equal(resolveOutDir("out", {}, "/repo"), "/repo/out");
    assert.equal(
        resolveOutDir("/abs/out", { INIT_CWD: "/home/u" }, "/repo"),
        "/abs/out",
    );
});

test("check accepts only --pack", () => {
    assert.deepEqual(unknownCheckArgs([]), []);
    assert.deepEqual(unknownCheckArgs(["--pack"]), []);
    assert.deepEqual(unknownCheckArgs(["--pakc", "--pack", "x"]), [
        "--pakc",
        "x",
    ]);
});
