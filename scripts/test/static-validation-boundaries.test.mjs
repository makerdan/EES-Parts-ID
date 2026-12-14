import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildGraph, collectClientRoots, collectForbiddenTargets, findPathTo } from "../check-db-reachability.mjs";
import { checkEnvVars } from "../src/check-env-vars.ts";
import { checkTsconfigRefs } from "../src/check-tsconfig-refs.ts";

const fixtureRoot = mkdtempSync(
  join(tmpdir(), "static-validation-boundaries-"),
);
const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

function runNode(script, cwd) {
  const result = spawnSync(process.execPath, [script], {
    cwd, encoding: "utf8", timeout: 30_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { status: result.status, output: result.stdout + result.stderr };
}

try {
  // Exercise real manifest discovery, not a hand-constructed graph.
  const graphRoot = join(fixtureRoot, "reachability");
  mkdirSync(graphRoot);
  writeFileSync(join(graphRoot, "pnpm-workspace.yaml"), 'packages:\n  - "artifacts/*"\n  - "lib/*"\n');
  const clientDir = join(graphRoot, "artifacts", "client");
  mkdirSync(join(clientDir, ".replit-artifact"), { recursive: true });
  writeFileSync(join(clientDir, ".replit-artifact", "artifact.toml"), 'kind = "web"\n');
  for (const [directory, name, serverOnly] of [
    ["db", "@workspace/db", true],
    ["shared", "@fixture/shared", false],
    ["provider", "private-provider", true],
  ]) {
    mkdirSync(join(graphRoot, "lib", directory), { recursive: true });
    writeFileSync(join(graphRoot, "lib", directory, "package.json"), JSON.stringify({ name, serverOnly }));
  }
  for (const [field, name, spec, target] of [
    ["dependencies", "@workspace/db", "workspace:*", "@workspace/db"],
    ["devDependencies", "@workspace/db", "workspace:^", "@workspace/db"],
    ["peerDependencies", "@workspace/db", "workspace:~", "@workspace/db"],
    ["optionalDependencies", "@workspace/db", "workspace:*", "@workspace/db"],
    ["dependencies", "database", "workspace:@workspace/db@*", "@workspace/db"],
    ["optionalDependencies", "database", "workspace:@workspace/db@^", "@workspace/db"],
    ["dependencies", "provider", "workspace:private-provider@~", "private-provider"],
    ["dependencies", "database", "link:../../lib/db", "@workspace/db"],
    ["dependencies", "database", "file:../../lib/db", "@workspace/db"],
    ["dependencies", "@fixture/shared", "workspace:*", null],
  ]) {
    writeFileSync(join(clientDir, "package.json"), JSON.stringify({
      name: "@fixture/client", [field]: { [name]: spec },
    }));
    const graph = buildGraph(graphRoot);
    assert.deepEqual(collectClientRoots(graph), ["@fixture/client"]);
    const forbiddenPaths = collectForbiddenTargets(graph)
      .map((forbidden) => findPathTo(graph, "@fixture/client", forbidden)).filter(Boolean);
    assert.deepEqual(forbiddenPaths, target ? [["@fixture/client", target]] : [],
      `${field} ${spec}`);
  }
  // A transitive alias must also retain the complete offending chain.
  writeFileSync(join(graphRoot, "lib", "shared", "package.json"), JSON.stringify({
    name: "@fixture/shared", optionalDependencies: { database: "workspace:@workspace/db@*" },
  }));
  assert.deepEqual(findPathTo(buildGraph(graphRoot), "@fixture/client", "@workspace/db"),
    ["@fixture/client", "@fixture/shared", "@workspace/db"]);

  const runtimeRoot = join(fixtureRoot, "runtime");
  mkdirSync(runtimeRoot);
  const runtimeChecker = join(repoRoot, "scripts/check-node-runtime.mjs");
  const active = process.versions.node;
  for (const [pin, range, outside] of [
    [active, `>=${active} <${active.split(".")[0]}.999.0`, false],
    [active, `>=${active} <${Number(active.split(".")[0]) + 1}`, false],
    [active, `>=${active} <${active}`, true],
    [active, ">=0.0.0 <1", true],
    [active, ">=999.0.0 <1000", true],
    ["24.13.0", ">=24.13.0 <24.14.0", false],
    ["24.14.0", ">=24.13.0 <24.14.0", true],
    ["24.12.9", ">=24.13.0 <24.14.0", true],
  ]) {
    writeFileSync(join(runtimeRoot, "package.json"), JSON.stringify({ engines: { node: range } }));
    writeFileSync(join(runtimeRoot, ".node-version"), pin);
    const result = runNode(runtimeChecker, runtimeRoot);
    assert.equal(/outside package.json engines.node/.test(result.output), outside, `${pin} ${range}: ${result.output}`);
    assert.equal(result.status, outside || pin !== active ? 1 : 0, result.output);
    if (pin !== active) assert.match(result.output, /active Node is/);
  }

  // Each declaration fixture has its own cwd: missing files cannot inherit a
  // previous case's pin, and repository toolchain declarations stay untouched.
  const [major, minor, patch] = active.split(".").map(Number);
  const supportedRange = `>=${active} <${major + 1}`;
  const differentPin = `${major}.${minor}.${patch + 1}`;
  const validPackage = { engines: { node: supportedRange } };
  const declarationCases = [
    { name: "missing-pin", packageJson: validPackage },
    { name: "empty-pin", pin: "", packageJson: validPackage },
    { name: "partial-pin", pin: `${major}.${minor}`, packageJson: validPackage },
    { name: "prefixed-pin", pin: `v${active}`, packageJson: validPackage },
    { name: "range-pin", pin: `^${active}`, packageJson: validPackage },
    { name: "malformed-pin", pin: "not-a-version", packageJson: validPackage },
    { name: "prerelease-pin", pin: `${active}-rc.1`, packageJson: validPackage },
    { name: "missing-engines", pin: active, packageJson: {} },
    { name: "missing-node-engine", pin: active, packageJson: { engines: {} } },
    { name: "lower-bound-only", pin: active, packageJson: { engines: { node: `>=${active}` } } },
    { name: "upper-bound-only", pin: active, packageJson: { engines: { node: `<${major + 1}` } } },
    { name: "wildcard-engine", pin: active, packageJson: { engines: { node: "*" } } },
    { name: "interpreter-mismatch", pin: differentPin, packageJson: validPackage },
    { name: "exact-active-control", pin: active, packageJson: validPackage, succeeds: true },
  ];
  for (const fixture of declarationCases) {
    const cwd = join(runtimeRoot, fixture.name);
    mkdirSync(cwd);
    writeFileSync(join(cwd, "package.json"), JSON.stringify(fixture.packageJson));
    if (fixture.pin !== undefined) writeFileSync(join(cwd, ".node-version"), fixture.pin);
    const result = runNode(runtimeChecker, cwd);
    const context = `${fixture.name}: ${result.output}`;
    if (fixture.succeeds) {
      assert.equal(result.status, 0, context);
    } else {
      assert.notEqual(result.status, 0, context);
    }
    if (fixture.name === "interpreter-mismatch") {
      assert.ok(result.output.includes(
        `active Node is ${active}, but the repository requires ${differentPin}`,
      ), context);
      assert.doesNotMatch(result.output, /outside package.json engines.node/, context);
    }
  }

  // The retired grep checker tried to prevent cross-file Jest env leakage.
  // Use the installed runner in one worker to prove its actual isolation,
  // including no-space assignments and misleading commented-out cleanup.
  assert.equal(existsSync(join(repoRoot, "scripts/check-env-leak.sh")), false);
  for (const artifact of ["api-server", "parts-id"]) {
    const require = createRequire(join(repoRoot, "artifacts", artifact, "package.json"));
    const configFile = artifact === "api-server" ? "jest.config.cjs" : "jest.config.js";
    const loadedConfig = require(join(repoRoot, "artifacts", artifact, configFile));
    const config = loadedConfig.default ?? loadedConfig;
    for (const project of config.projects ?? [config]) {
      assert.equal(project.testEnvironment, "node");
    }
    const isolationRoot = join(fixtureRoot, `isolation-${artifact}`);
    mkdirSync(isolationRoot);
    for (const [name, other] of [["FIRST", "SECOND"], ["SECOND", "FIRST"]]) {
      writeFileSync(join(isolationRoot, `${name}.test.ts`), [
        `process.env.STATIC_ISOLATION_${name}="value";`,
        `// delete process.env.STATIC_ISOLATION_${name};`,
        `/* delete process.env.STATIC_ISOLATION_${name}; */`,
        `test("isolates ${name}", () => {`,
        `  expect(process.env.STATIC_ISOLATION_${other}).toBeUndefined();`,
        `  expect(process.env.STATIC_ISOLATION_${name}).toBe("value");`,
        "});",
      ].join("\n"));
    }
    const report = join(isolationRoot, "results.json");
    const result = spawnSync(process.execPath, [
      require.resolve("jest/bin/jest"), "--runInBand", "--no-cache", "--json",
      "--outputFile", report, "--config", JSON.stringify({
        rootDir: isolationRoot, testEnvironment: require.resolve("jest-environment-node"),
        testMatch: ["**/*.test.ts"], transform: {}, watchman: false,
      }),
    ], { cwd: isolationRoot, encoding: "utf8", timeout: 60_000 });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const results = JSON.parse(readFileSync(report, "utf8"));
    assert.equal(results.numPassedTests, 2);
    assert.equal(results.numPassedTestSuites, 2);
  }

  mkdirSync(join(fixtureRoot, "lib", "nested", "server-integration"), {
    recursive: true,
  });
  writeFileSync(
    join(fixtureRoot, "tsconfig.json"),
    '{"references":[],"description":"https://example.test/tsconfig"}\n',
  );
  writeFileSync(
    join(fixtureRoot, "lib", "nested", "server-integration", "tsconfig.json"),
    '{"compilerOptions":{"composite":true}}\n',
  );
  const tsconfigResult = await checkTsconfigRefs(fixtureRoot);
  assert.deepEqual(tsconfigResult.violations, [
    "lib/nested/server-integration",
  ]);

  mkdirSync(join(fixtureRoot, "artifacts", "api-server", "src"), {
    recursive: true,
  });
  mkdirSync(join(fixtureRoot, "lib", "server-provider", "src"), {
    recursive: true,
  });
  mkdirSync(join(fixtureRoot, "scripts", "src"), { recursive: true });
  writeFileSync(
    join(fixtureRoot, "artifacts", "api-server", "package.json"),
    '{"name":"@fixture/api-server"}',
  );
  writeFileSync(
    join(fixtureRoot, "lib", "server-provider", "package.json"),
    '{"name":"@fixture/server-provider","serverOnly":true}',
  );
  writeFileSync(
    join(fixtureRoot, "artifacts", "api-server", "src", "index.js"),
    [
      "export const apiSecret = process.env.API_SECRET;",
      'export const apiBracketSecret = process.env["API_BRACKET_SECRET"];',
      "export const optionalDotSecret = process?.env?.OPTIONAL_DOT_SECRET;",
      'export const optionalBracketSecret = process.env?.["OPTIONAL_BRACKET_SECRET"];',
      "// process.env.COMMENT_ONLY;",
      'const inertString = "process.env.STRING_ONLY";',
      "const inertTemplate = `process.env.TEMPLATE_ONLY`;",
      'export const quotedPrefix = process.env["PRIVATE_EXPRESSION_SENTINEL_" + suffix];',
      "export const multilinePrefix = process.env[",
      '  "MULTILINE_PRIVATE_SENTINEL_" +',
      "    suffix",
      "];",
      "export const optionalComputed = process?.env?.[optionalKey];",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(fixtureRoot, "lib", "server-provider", "src", "client.mjs"),
    [
      "export const providerSecret = process.env.PROVIDER_SECRET;",
      "const providerKey = 'PROVIDER_SECRET';",
      "export const dynamicProviderSecret = process.env[providerKey];",
      "",
    ].join("\n"),
  );
  writeFileSync(join(fixtureRoot, ".env.example"), "PROVIDER_SECRET=\n");
  const envResult = checkEnvVars(fixtureRoot);
  assert.deepEqual(envResult.undocumented, [
    "API_BRACKET_SECRET",
    "API_SECRET",
    "OPTIONAL_BRACKET_SECRET",
    "OPTIONAL_DOT_SECRET",
  ]);
  assert.equal(envResult.dynamicAccesses.length, 4);
  assert.deepEqual(
    envResult.dynamicAccesses.map(({ file, line }) => ({
      file: file.endsWith("index.js") ? "index.js" : "client.mjs",
      line,
    })),
    [
      { file: "index.js", line: 8 },
      { file: "index.js", line: 9 },
      { file: "index.js", line: 13 },
      { file: "client.mjs", line: 3 },
    ],
  );
  assert.ok(
    envResult.dynamicAccesses.every(
      ({ expression }) => expression === "process.env[<computed>]",
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(envResult.dynamicAccesses),
    /PRIVATE_EXPRESSION_SENTINEL|MULTILINE_PRIVATE_SENTINEL/,
  );
  assert.ok(envResult.scannedFiles.some((file) => file.endsWith("client.mjs")));

  const apiSourceRoot = join(fixtureRoot, "artifacts", "api-server", "src");
  rmSync(apiSourceRoot, { recursive: true, force: true });
  assert.throws(() => checkEnvVars(fixtureRoot), /declared server package source root/);
  mkdirSync(apiSourceRoot, { recursive: true });
  writeFileSync(
    join(apiSourceRoot, "index.js"),
    "export const apiSecret = process.env.API_SECRET;\n",
  );

  const providerSourceRoot = join(fixtureRoot, "lib", "server-provider", "src");
  rmSync(providerSourceRoot, { recursive: true, force: true });
  assert.throws(() => checkEnvVars(fixtureRoot), /declared server package source root/);
  mkdirSync(providerSourceRoot, { recursive: true });
  writeFileSync(
    join(providerSourceRoot, "client.mjs"),
    "export const providerSecret = process.env.PROVIDER_SECRET;\n",
  );

  const providerManifest = join(fixtureRoot, "lib", "server-provider", "package.json");
  writeFileSync(providerManifest, '{"serverOnly":');
  assert.throws(() => checkEnvVars(fixtureRoot), /could not parse .*package\.json/);
  console.log("static validation boundary fixtures passed");
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}
