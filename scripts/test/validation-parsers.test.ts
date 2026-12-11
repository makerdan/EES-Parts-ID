import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "fs";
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

const workspacePackageDirs = (): string[] => {
  const workspaceText = readFileSync(resolve(repoRoot, "pnpm-workspace.yaml"), "utf8");
  const packageBlock = workspaceText.match(
    /^packages:\s*\n((?:[ \t]+-.*\n)+)/m,
  )?.[1];
  assert.ok(packageBlock, "pnpm-workspace.yaml must define workspace package patterns");

  const patterns = packageBlock
    .split("\n")
    .map((line) => line.match(/^\s+-\s+["']?([^"'#\s]+)["']?\s*$/)?.[1])
    .filter((pattern): pattern is string => Boolean(pattern));
  const packageDirs = patterns.flatMap((pattern) => {
    let directories = [repoRoot];
    for (const segment of pattern.split("/")) {
      directories = directories.flatMap((directory) => {
        if (segment === "*") {
          return readdirSync(directory, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => join(directory, entry.name));
        }
        const nextDirectory = join(directory, segment);
        return existsSync(nextDirectory) ? [nextDirectory] : [];
      });
    }
    return directories.filter((directory) => existsSync(join(directory, "package.json")));
  });

  return [...new Set(packageDirs)].sort();
};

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
printf 'lint:%s\\n' "$LINT_EXIT_CODE" >> "$LINT_SHIM_LOG"
exit "$LINT_EXIT_CODE"
`,
  );
  shim(
    "knip",
    `#!/bin/sh
printf 'analysis:%s\\n' "$ANALYSIS_EXIT_CODE" >> "$LINT_SHIM_LOG"
exit "$ANALYSIS_EXIT_CODE"
`,
  );
  shim(
    "node",
    `#!/bin/sh
case "$*" in
  *check-dead-exports.mjs*)
    printf 'analysis:%s\\n' "$ANALYSIS_EXIT_CODE" >> "$LINT_SHIM_LOG"
    exit "$ANALYSIS_EXIT_CODE"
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
if [ "$1" = "run" ] && [ "$2" = "$ANALYSIS_SCRIPT_NAME" ]; then
  exec /bin/sh -c "$ANALYSIS_SCRIPT"
fi
printf 'unexpected-pnpm:%s\\n' "$*" >> "$LINT_SHIM_LOG"
exit 97
`,
  );

  const packageDirs = [".", ...workspacePackageDirs()];
  assert.ok(packageDirs.length > 1, "workspace package manifests must be discovered");
  const lintScripts = packageDirs.flatMap((packageDir) => {
    const packagePath = join(packageDir, "package.json");
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, packagePath), "utf8"),
    ) as { name?: string; scripts?: Record<string, string> };
    return Object.entries(packageJson.scripts ?? {})
      .filter(([name, script]) => /^lint(?::|$)/.test(name) && script.includes("&&"))
      .map(([scriptName, script]) => ({
        name: `${packageJson.name ?? packageDir} ${scriptName}`,
        packageDir,
        script,
        scripts: packageJson.scripts ?? {},
      }));
  });
  assert.ok(lintScripts.length > 0, "at least one chained lint and analysis script must be covered");

  for (const lintPackage of lintScripts) {
    const stages = lintPackage.script.split("&&").map((stage) => stage.trim());
    assert.equal(
      stages.length,
      2,
      `${lintPackage.name}: unsupported lint chain; extend the isolated lint-chain fixtures`,
    );
    assert.match(
      stages[0]!,
      /^eslint(?:\s|$)/,
      `${lintPackage.name}: lint chain must begin with ESLint`,
    );

    const analysisStage = stages[1]!;
    let analysisScript = "";
    let analysisScriptName = "";
    const isKnipCommand = (command: string) =>
      /^(?:[A-Za-z_][A-Za-z0-9_]*=[^\s]+\s+)*knip(?:\s|$)/.test(command);
    if (!isKnipCommand(analysisStage)) {
      if (/^node\s+.*check-dead-exports\.mjs(?:\s|$)/.test(analysisStage)) {
        analysisScript = analysisStage;
      } else {
        const pnpmRun = analysisStage.match(/^pnpm run ([A-Za-z0-9:_-]+)$/);
        assert.ok(
          pnpmRun,
          `${lintPackage.name}: unsupported analysis stage "${analysisStage}"; extend the isolated lint-chain fixtures`,
        );
        analysisScriptName = pnpmRun[1]!;
        analysisScript = lintPackage.scripts[analysisScriptName] ?? "";
        assert.ok(
          /^node\s+.*check-dead-exports\.mjs(?:\s|$)/.test(analysisScript) ||
            isKnipCommand(analysisScript),
          `${lintPackage.name}: ${analysisScriptName} must invoke Knip or the covered dead-exports analyzer`,
        );
      }
    }

    const runLint = (lintExitCode: number, analysisExitCode: number) => {
      const logPath = join(
        tempDir,
        `${lintPackage.name.replaceAll(/[^a-zA-Z0-9]/g, "-")}-${lintExitCode}-${analysisExitCode}.log`,
      );
      const result = spawnSync("/bin/sh", ["-c", lintPackage.script], {
        cwd: resolve(repoRoot, lintPackage.packageDir),
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: lintShimDir,
          LINT_SHIM_LOG: logPath,
          LINT_EXIT_CODE: String(lintExitCode),
          ANALYSIS_EXIT_CODE: String(analysisExitCode),
          ANALYSIS_SCRIPT_NAME: analysisScriptName,
          ANALYSIS_SCRIPT: analysisScript,
        },
      });
      assert.ifError(result.error);
      const log = readFileSync(logPath, "utf8").trim().split("\n");
      return { status: result.status, log };
    };

    const lintFailure = runLint(17, 23);
    assert.notEqual(lintFailure.status, 0, `${lintPackage.name}: lint failure must fail the chain`);
    assert.deepEqual(
      lintFailure.log,
      ["lint:17"],
      `${lintPackage.name}: analysis must not start after lint fails`,
    );

    const analysisFailure = runLint(0, 19);
    assert.notEqual(analysisFailure.status, 0, `${lintPackage.name}: analysis failure must fail the chain`);
    assert.deepEqual(
      analysisFailure.log,
      ["lint:0", "analysis:19"],
      `${lintPackage.name}: analysis must run after lint and propagate its failure`,
    );

    const success = runLint(0, 0);
    assert.equal(success.status, 0, `${lintPackage.name}: successful stages must pass`);
    assert.deepEqual(
      success.log,
      ["lint:0", "analysis:0"],
      `${lintPackage.name}: lint and analysis must both run in order`,
    );
  }

  const lifecycleFixtureDir = join(tempDir, "lint-lifecycle-package");
  const lifecycleBinDir = join(lifecycleFixtureDir, "bin");
  mkdirSync(lifecycleBinDir, { recursive: true });
  writeFileSync(
    join(lifecycleFixtureDir, "package.json"),
    JSON.stringify(
      {
        name: "lint-lifecycle-fixture",
        version: "1.0.0",
        scripts: {
          prelint: "./bin/lifecycle prelint",
          lint: "./bin/eslint",
          postlint: "./bin/lifecycle postlint",
        },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(lifecycleBinDir, "lifecycle"),
    `#!/bin/sh
printf '%s\\n' "$1" >> "$LINT_LIFECYCLE_LOG"
case "$1" in
  prelint) exit "$PRELINT_EXIT_CODE" ;;
  postlint) exit "$POSTLINT_EXIT_CODE" ;;
  *) exit 97 ;;
esac
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(lifecycleBinDir, "eslint"),
    `#!/bin/sh
printf 'lint\\n' >> "$LINT_LIFECYCLE_LOG"
exit "$LINT_EXIT_CODE"
`,
    { mode: 0o755 },
  );
  const fixtureSourcePath = join(lifecycleFixtureDir, "source.ts");
  const fixtureSource = "export const untouched = true;\n";
  writeFileSync(fixtureSourcePath, fixtureSource);

  const runLifecycleLint = (
    name: string,
    prelintExitCode: number,
    lintExitCode: number,
    postlintExitCode: number,
  ) => {
    const logPath = join(lifecycleFixtureDir, `${name}.log`);
    const result = spawnSync("pnpm", ["run", "lint"], {
      cwd: lifecycleFixtureDir,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${lifecycleBinDir}:${process.env.PATH ?? ""}`,
        LINT_LIFECYCLE_LOG: logPath,
        PRELINT_EXIT_CODE: String(prelintExitCode),
        LINT_EXIT_CODE: String(lintExitCode),
        POSTLINT_EXIT_CODE: String(postlintExitCode),
      },
    });
    assert.ifError(result.error);
    assert.ok(result.status !== null, `${name}: package-manager lint command must exit`);
    const log = readFileSync(logPath, "utf8").trim().split("\n");
    return { status: result.status, log };
  };

  const prelintFailure = runLifecycleLint("prelint-failure", 11, 0, 0);
  assert.notEqual(prelintFailure.status, 0, "prelint failure must fail package-manager lint");
  assert.deepEqual(prelintFailure.log, ["prelint"], "lint must not run after prelint fails");

  const lintFailure = runLifecycleLint("lint-failure", 0, 12, 0);
  assert.notEqual(lintFailure.status, 0, "lint failure must fail package-manager lint");
  assert.deepEqual(lintFailure.log, ["prelint", "lint"], "postlint must not run after lint fails");

  const postlintFailure = runLifecycleLint("postlint-failure", 0, 0, 13);
  assert.notEqual(postlintFailure.status, 0, "postlint failure must fail package-manager lint");
  assert.deepEqual(
    postlintFailure.log,
    ["prelint", "lint", "postlint"],
    "all lifecycle stages must run in order before postlint failure",
  );

  const lifecycleSuccess = runLifecycleLint("success", 0, 0, 0);
  assert.equal(lifecycleSuccess.status, 0, "successful lifecycle scripts and lint must pass");
  assert.deepEqual(lifecycleSuccess.log, ["prelint", "lint", "postlint"]);
  assert.equal(
    readFileSync(fixtureSourcePath, "utf8"),
    fixtureSource,
    "successful fixture lint must not modify package source",
  );

  const typecheckPackages = [
    "artifacts/parts-id/package.json",
    "artifacts/api-server/package.json",
  ];
  for (const packagePath of typecheckPackages) {
    const packageJson = JSON.parse(
      readFileSync(resolve(repoRoot, packagePath), "utf8"),
    ) as { scripts?: Record<string, string> };
    assert.ok(packageJson.scripts?.pretypecheck, `${packagePath} must define pretypecheck`);
    assert.ok(packageJson.scripts?.typecheck, `${packagePath} must define typecheck`);
  }

  const typecheckLifecycleFixtureDir = join(tempDir, "typecheck-lifecycle-package");
  const typecheckBinDir = join(typecheckLifecycleFixtureDir, "bin");
  mkdirSync(typecheckBinDir, { recursive: true });
  writeFileSync(
    join(typecheckLifecycleFixtureDir, "package.json"),
    JSON.stringify(
      {
        name: "typecheck-lifecycle-fixture",
        version: "1.0.0",
        scripts: {
          pretypecheck: "./bin/lifecycle pretypecheck",
          typecheck: "./bin/typecheck",
          posttypecheck: "./bin/lifecycle posttypecheck",
        },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(typecheckBinDir, "lifecycle"),
    `#!/bin/sh
printf '%s\\n' "$1" >> "$TYPECHECK_LIFECYCLE_LOG"
case "$1" in
  pretypecheck) exit "$PRETYPECHECK_EXIT_CODE" ;;
  posttypecheck) exit "$POSTTYPECHECK_EXIT_CODE" ;;
  *) exit 97 ;;
esac
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(typecheckBinDir, "typecheck"),
    `#!/bin/sh
printf 'typecheck\\n' >> "$TYPECHECK_LIFECYCLE_LOG"
exit "$TYPECHECK_EXIT_CODE"
`,
    { mode: 0o755 },
  );
  const typecheckFixtureSourcePath = join(typecheckLifecycleFixtureDir, "source.ts");
  const typecheckFixtureSource = "export const untouched = true;\n";
  writeFileSync(typecheckFixtureSourcePath, typecheckFixtureSource);

  const runLifecycleTypecheck = (
    name: string,
    pretypecheckExitCode: number,
    typecheckExitCode: number,
    posttypecheckExitCode: number,
  ) => {
    const logPath = join(typecheckLifecycleFixtureDir, `${name}.log`);
    const result = spawnSync("pnpm", ["run", "typecheck"], {
      cwd: typecheckLifecycleFixtureDir,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...process.env,
        PATH: `${typecheckBinDir}:${process.env.PATH ?? ""}`,
        TYPECHECK_LIFECYCLE_LOG: logPath,
        PRETYPECHECK_EXIT_CODE: String(pretypecheckExitCode),
        TYPECHECK_EXIT_CODE: String(typecheckExitCode),
        POSTTYPECHECK_EXIT_CODE: String(posttypecheckExitCode),
      },
    });
    assert.ifError(result.error);
    assert.ok(result.status !== null, `${name}: package-manager typecheck command must exit`);
    const log = readFileSync(logPath, "utf8").trim().split("\n");
    return { status: result.status, log };
  };

  const pretypecheckFailure = runLifecycleTypecheck("pretypecheck-failure", 21, 0, 0);
  assert.notEqual(pretypecheckFailure.status, 0, "pretypecheck failure must fail package-manager typecheck");
  assert.deepEqual(
    pretypecheckFailure.log,
    ["pretypecheck"],
    "typecheck must not run after pretypecheck fails",
  );

  const typecheckFailure = runLifecycleTypecheck("typecheck-failure", 0, 22, 0);
  assert.notEqual(typecheckFailure.status, 0, "typecheck failure must remain visible");
  assert.deepEqual(
    typecheckFailure.log,
    ["pretypecheck", "typecheck"],
    "posttypecheck must not run after typecheck fails",
  );

  const typecheckLifecycleSuccess = runLifecycleTypecheck("success", 0, 0, 0);
  assert.equal(typecheckLifecycleSuccess.status, 0, "successful typecheck lifecycle must pass");
  assert.deepEqual(typecheckLifecycleSuccess.log, [
    "pretypecheck",
    "typecheck",
    "posttypecheck",
  ]);
  assert.equal(
    readFileSync(typecheckFixtureSourcePath, "utf8"),
    typecheckFixtureSource,
    "successful fixture typecheck must not modify package source",
  );

  const harmlessFile = join(tempDir, "harmless.test.ts");
  writeFileSync(harmlessFile, syntaxFixture);
  assert.equal(scanFile(harmlessFile).length, 0);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}

console.log("validation parser fixtures passed.");