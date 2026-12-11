/**
 * No import binding in the built ESM/CJS entries shares its name with a named class or function expression.
 * Requires `pnpm build` first (bundles project): the core and the react, vue and svelte adapters.
 *
 * A minified dist/echo.js without `mangle.toplevel: false` had `import * as e from "@ably/pubsub-device"` and `class e { … }` expressions. That is valid
 * JS, but webpack 5.75.0 to 5.83.1 do not scope class-expression names and read the class's `e.X` as the import, so
 * apps on those versions failed to build. This check needs no bundler:
 * it parses the files with the parser vite-plus already ships (oxc, ESTree output) and compares the names.
 */
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { parseAst } from "vite-plus";
import { describe, expect, test } from "vite-plus/test";

const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
);

type Node = { type: string; [key: string]: any };

const isNode = (value: unknown): value is Node =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as Node).type === "string";

/** `require("x")`, directly or wrapped in interop helpers such as `__toESM(require("x"))`. */
const requiresModule = (node: Node | null | undefined): boolean =>
    !!node &&
    node.type === "CallExpression" &&
    ((node.callee.type === "Identifier" &&
        node.callee.name === "require" &&
        node.arguments[0]?.type === "Literal") ||
        node.arguments.some((arg: Node) => requiresModule(arg)));

/** The top-level bindings of imported modules: ESM import specifiers, and CJS `var x = require("y")` declarations. */
const importBindings = (program: Node): string[] =>
    program.body.flatMap((statement: Node) => {
        if (statement.type === "ImportDeclaration") {
            return statement.specifiers.map(
                (specifier: Node) => specifier.local.name as string,
            );
        }
        if (statement.type === "VariableDeclaration") {
            return statement.declarations
                .filter(
                    (declaration: Node) =>
                        declaration.id.type === "Identifier" &&
                        requiresModule(declaration.init as Node | null),
                )
                .map((declaration: Node) => declaration.id.name as string);
        }
        return [];
    });

/** The names of every named class and function expression in the file, e.g. `x = class Name {}`. */
const namedExpressions = (program: Node): string[] => {
    const names: string[] = [];
    const visit = (node: Node) => {
        if (
            (node.type === "ClassExpression" ||
                node.type === "FunctionExpression") &&
            node.id
        ) {
            names.push(node.id.name as string);
        }
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) value.filter(isNode).forEach(visit);
            else if (isNode(value)) visit(value);
        }
    };
    visit(program);
    return names;
};

/** The import bindings that a named class or function expression in `source` also uses as its name. */
const collisions = (source: string): string[] => {
    const program = parseAst(source) as unknown as Node;
    const bindings = new Set(importBindings(program));
    return [
        ...new Set(namedExpressions(program).filter((n) => bindings.has(n))),
    ];
};

describe("import bindings in the built entries", () => {
    // The adapters keep the core external and have no class expressions today, so their builds pass trivially; they are
    // listed so that a future change to their bundling or sources cannot reintroduce a collision unnoticed.
    for (const file of [
        "dist/echo.js",
        "dist/echo.common.cjs",
        ...["react", "vue", "svelte"].flatMap((adapter) => [
            `../${adapter}/dist/index.js`,
            `../${adapter}/dist/index.common.cjs`,
        ]),
    ]) {
        test(`${file}: no named class or function expression reuses an import binding's name`, () => {
            expect(
                fs.existsSync(path.join(root, file)),
                `${file} is missing: build the packages first (pnpm build)`,
            ).toBe(true);
            const source = fs.readFileSync(path.join(root, file), "utf8");
            const program = parseAst(source) as unknown as Node;
            // the check only means something while the file imports @ably/pubsub-device under some name
            expect(importBindings(program).length).toBeGreaterThan(0);
            expect(collisions(source)).toEqual([]);
        });
    }

    test("the check catches the shape the minified build had", () => {
        expect(
            collisions(
                'import * as e from "x";\nvar z = class e { m() { return e.LIB_VERSION; } };\nexport { z };',
            ),
        ).toEqual(["e"]);
        expect(
            collisions(
                'var c = s(require("x"));\nvar z = function c() { return c; };\nmodule.exports = z;',
            ),
        ).toEqual(["c"]);
        expect(
            collisions(
                'import * as BundledAbly from "x";\nvar Connector = class Connector {};\nexport { Connector };',
            ),
        ).toEqual([]);
    });
});
