import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { strict as assert } from "assert";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import { parseJsonConfig } from "../src/check-tsconfig-refs";
import {
  exportedClassNames,
  parseMockCalls,
  resolveModulePath,
  scanFile,
} from "../src/check-mock-factories";

const tempDir = mkdtempSync(join(tmpdir(), "validation-parsers-"));
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

try {
  const config = parseJsonConfig(
    "fixture-tsconfig.json",
    `{
      // A URL must not be treated as a comment.
      "compilerOptions": { "baseUrl": "https://example.test/tsconfig" },
      /* JSONC comments and trailing commas are valid. */
      "references": [{ "path": "./lib/example" },],
    }`,
  ) as { compilerOptions: { baseUrl: string } };
  assert.equal(config.compilerOptions.baseUrl, "https://example.test/tsconfig");

  assert.throws(
    () => parseJsonConfig("broken-tsconfig.json", '{"references": [}'),
    /Invalid JSONC in broken-tsconfig\.json/,
  );

  const syntaxFixture = `
    const url = "https://example.test/jest.mock(\\"ignored\\")";
    const regex = /jest\\.mock\\(["'][^)]*\\)/;
    const template = \`jest.mock("ignored", () => ({}))\`;
    /* jest.mock("ignored", () => ({})) */
    // jest.mock("ignored", () => ({}))
    jest.mock("@workspace/api-client-react/custom-fetch", () => ({
      ...jest.requireActual("@workspace/api-client-react/custom-fetch"),
    }));
  `;
  const calls = parseMockCalls(syntaxFixture);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.modulePath, "@workspace/api-client-react/custom-fetch");
  assert.equal(calls[0]?.factoryCallsRequireActual, true);

  const subpath = resolveModulePath(
    "@workspace/api-client-react/custom-fetch",
    join(tempDir, "fixture.test.ts"),
  );
  assert.ok(subpath?.endsWith("/lib/api-client-react/src/custom-fetch.ts"));
  assert.deepEqual(exportedClassNames(subpath!), [
    "TimeoutError",
    "ApiError",
    "ResponseParseError",
  ]);

  const barrelDir = join(tempDir, "barrels");
  const writeFixture = (name: string, source: string): string => {
    const path = join(barrelDir, name);
    mkdirSync(barrelDir, { recursive: true });
    writeFileSync(path, source);
    return path;
  };
  writeFixture("leaf.ts", `
    export class BarrelError extends Error {}
    export function notAClass() {}
    export const plainValue = 42;
    export interface NotARuntimeClass {}
  `);
  writeFixture("named.ts", `
    export { BarrelError as RenamedError, notAClass as RenamedFunction } from "./leaf";
  `);
  writeFixture("star.ts", `
    export * from "./named";
  `);
  const entryPath = writeFixture("entry.ts", `
    export { RenamedError as PublicError } from "./star";
    export * from "./leaf";
  `);
  assert.deepEqual(
    exportedClassNames(entryPath).sort(),
    ["BarrelError", "PublicError"].sort(),
  );
  const importedAliasPath = writeFixture("imported-alias.ts", `
    import { BarrelError as ImportedError } from "./leaf";
    export { ImportedError as ImportAliasError };
  `);
  assert.deepEqual(exportedClassNames(importedAliasPath), ["ImportAliasError"]);

  const defaultClassPath = writeFixture("default-class.ts", `
    export default class DefaultBarrelError extends Error {}
  `);
  const defaultAliasPath = writeFixture("default-alias.ts", `
    export { default as ReExportedDefaultError } from "./default-class";
  `);
  const defaultStarPath = writeFixture("default-star.ts", `
    export * from "./default-class";
  `);
  assert.deepEqual(exportedClassNames(defaultClassPath), ["default"]);
  assert.deepEqual(exportedClassNames(defaultAliasPath), ["ReExportedDefaultError"]);
  assert.deepEqual(exportedClassNames(defaultStarPath), []);

  writeFixture("cycle-a.ts", `
    export * from "./cycle-b";
    export { CycleError as NamedCycleError } from "./cycle-b";
  `);
  const cycleBPath = writeFixture("cycle-b.ts", `
    export * from "./cycle-a";
    export class CycleError extends Error {}
  `);
  assert.deepEqual(
    exportedClassNames(join(barrelDir, "cycle-a.ts")).sort(),
    ["CycleError", "NamedCycleError"],
  );
  assert.deepEqual(
    exportedClassNames(cycleBPath).sort(),
    ["CycleError", "NamedCycleError"],
  );

  const nonClassPath = writeFixture("non-class.ts", `
    export function ordinaryFunction() {}
    export const ordinaryValue = 1;
    export interface OrdinaryType {}
  `);
  assert.deepEqual(exportedClassNames(nonClassPath), []);
  assert.equal(resolveModulePath("some-third-party-package", entryPath), null);

  const violationFile = join(tempDir, "violation.test.ts");
  writeFileSync(
    violationFile,
    `
      const regex = /jest\\.mock\\("ignored"/;
      jest.mock("@workspace/api-client-react/custom-fetch", () => ({
        TimeoutError: class TimeoutError {},
      }));
    `,
  );
  assert.equal(scanFile(violationFile).length, 1);

  const barrelViolationFile = join(tempDir, "barrel-violation.test.ts");
  writeFileSync(
    barrelViolationFile,
    `jest.mock("./barrels/entry", () => ({}));`,
  );
  assert.deepEqual(scanFile(barrelViolationFile).map((violation) => violation.exportedClasses).flat().sort(), [
    "BarrelError",
    "PublicError",
  ]);

  const preservingFactoryFile = join(tempDir, "preserving-factory.test.ts");
  writeFileSync(
    preservingFactoryFile,
    `jest.mock("./barrels/entry", () => ({
      ...jest.requireActual("./barrels/entry"),
    }));`,
  );
  assert.equal(scanFile(preservingFactoryFile).length, 0);

  const nonClassBarrelPath = writeFixture("non-class-barrel.ts", `
    export * from "./non-class";
  `);
  const nonClassMockFile = join(tempDir, "non-class.test.ts");
  writeFileSync(
    nonClassMockFile,
    `jest.mock("./barrels/non-class-barrel", () => ({}));`,
  );
  assert.deepEqual(exportedClassNames(nonClassBarrelPath), []);
  assert.equal(scanFile(nonClassMockFile).length, 0);

  const lintShimDir = join(tempDir, "lint-command-shims");
  mkdirSync(lintShimDir, { recursive: true });
  const shim = (name: string, contents: string) => {
    writeFileSync(join(lintShimDir, name), contents, { mode: 0o755 });
  };
  shim(
    "eslint",
    `#!/bin/sh
printf 'eslint:%s\\n' "$ESLINT_EXIT_CODE" >> "$LINT_SHIM_LOG"
exit "$ESLINT_EXIT_CODE"
`,
  );
  shim(
    "knip",
    `#!/bin/sh
printf 'dead-exports:%s\\n' "$DEAD_EXPORTS_EXIT_CODE" >> "$LINT_SHIM_LOG"
exit "$DEAD_EXPORTS_EXIT_CODE"
`,
  );
  shim(
    "node",
    `#!/bin/sh
case "$*" in
  *check-dead-exports.mjs*)
    printf 'dead-exports:%s\\n' "$DEAD_EXPORTS_EXIT_CODE" >> "$LINT_SHIM_LOG"
    exit "$DEAD_EXPORTS_EXIT_CODE"
    ;;
  *)
    printf 'unexpected-node:%s\\n' "$*" >> "$LINT_SHIM_LOG"
    exit 97
    ;;
esac
`,
  );
  shim(
    "pnpm",
    `#!/bin/sh
if [ "$1" = "run" ] && [ "$2" = "dead-exports" ]; then
  exec /bin/sh -c "$DEAD_EXPORTS_SCRIPT"
fi
printf 'unexpected-pnpm:%s\\n' "$*" >> "$LINT_SHIM_LOG"
exit 97
`,
  );

  const lintScripts = [
    { name: "Parts ID", packagePath: "artifacts/parts-id/package.json", packageDir: "artifacts/parts-id" },
    { name: "API Server", packagePath: "artifacts/api-server/package.json", packageDir: "artifacts/api-server" },
    { name: "Canvas", packagePath: "artifacts/mockup-sandbox/package.json", packageDir: "artifacts/mockup-sandbox" },
    { name: "root lint:libs", packagePath: "package.json", packageDir: "." },
  ] as const;

  for (const lintPackage of lintScripts) {
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, lintPackage.packagePath), "utf8"),
    ) as { scripts?: Record<string, string> };
    const lintScript = packageJson.scripts?.[
      lintPackage.name === "root lint:libs" ? "lint:libs" : "lint"
    ];
    assert.ok(lintScript, `${lintPackage.name} must define its real lint script`);

    const deadExportsScript =
      lintPackage.name === "root lint:libs"
        ? ""
        : packageJson.scripts?.["dead-exports"];
    if (lintPackage.name !== "root lint:libs") {
      assert.ok(deadExportsScript, `${lintPackage.name} must define its dead-exports script`);
    }

    const runLint = (eslintExitCode: number, deadExportsExitCode: number) => {
      const logPath = join(
        tempDir,
        `${lintPackage.name.replaceAll(/[^a-zA-Z0-9]/g, "-")}-${eslintExitCode}-${deadExportsExitCode}.log`,
      );
      const result = spawnSync("/bin/sh", ["-c", lintScript], {
        cwd: resolve(repoRoot, lintPackage.packageDir),
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: lintShimDir,
          LINT_SHIM_LOG: logPath,
          ESLINT_EXIT_CODE: String(eslintExitCode),
          DEAD_EXPORTS_EXIT_CODE: String(deadExportsExitCode),
          DEAD_EXPORTS_SCRIPT: deadExportsScript ?? "",
        },
      });
      assert.ifError(result.error);
      const log = readFileSync(logPath, "utf8").trim().split("\n");
      return { status: result.status, log };
    };

    const eslintFailure = runLint(17, 23);
    assert.notEqual(eslintFailure.status, 0, `${lintPackage.name}: ESLint failure must fail lint`);
    assert.deepEqual(eslintFailure.log, ["eslint:17"], `${lintPackage.name}: scan must not start after ESLint fails`);

    const scanFailure = runLint(0, 19);
    assert.notEqual(scanFailure.status, 0, `${lintPackage.name}: scan failure must fail lint`);
    assert.deepEqual(scanFailure.log, ["eslint:0", "dead-exports:19"], `${lintPackage.name}: scan must run after ESLint`);

    const success = runLint(0, 0);
    assert.equal(success.status, 0, `${lintPackage.name}: both successful stages must pass`);
    assert.deepEqual(success.log, ["eslint:0", "dead-exports:0"], `${lintPackage.name}: both stages must run in order`);
  }

  const harmlessFile = join(tempDir, "harmless.test.ts");
  writeFileSync(harmlessFile, syntaxFixture);
  assert.equal(scanFile(harmlessFile).length, 0);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("validation parser fixtures passed.");