#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { assertNoObsoleteShims } from "../../artifacts/parts-id/scripts/check-shim-compat-versions.mjs";

const manifestPath = resolve("artifacts/parts-id/package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const runtimeDependencies = Object.keys(manifest.dependencies ?? {});
const developmentDependencies = new Set(Object.keys(manifest.devDependencies ?? {}));
const overlap = runtimeDependencies
  .filter((name) => developmentDependencies.has(name))
  .sort();

assert.deepEqual(
  overlap,
  [],
  `Parts ID dependencies and devDependencies must not overlap: ${overlap.join(", ")}`,
);

// The SDK's compiler must not leak into the unchanged API test toolchain via
// pnpm's auto-installed peers and package-local .bin entries.
const apiManifestPath = resolve("artifacts/api-server/package.json");
const apiManifest = JSON.parse(readFileSync(apiManifestPath, "utf8"));
function assertApiCompilerBoundary(candidate) {
  assert.equal(candidate.devDependencies.typescript, "~5.9.2",
    "API must explicitly retain its existing TypeScript 5.9 compiler");
}
assertApiCompilerBoundary(apiManifest);
assert.equal(createRequire(apiManifestPath)("typescript/package.json").version.split(".").slice(0, 2).join("."), "5.9");
assert.throws(() => assertApiCompilerBoundary({
  ...apiManifest, devDependencies: { ...apiManifest.devDependencies, typescript: undefined },
}), /explicitly retain/);
assert.throws(() => assertApiCompilerBoundary({
  ...apiManifest, devDependencies: { ...apiManifest.devDependencies, typescript: "~6.0.3" },
}), /explicitly retain/);

console.log("Parts ID dependency contract: runtime and development declarations do not overlap");

const appRequire = createRequire(manifestPath);
// React Hooks 7.1.1 accepts a v3/v4 range but imports the v4 subpath at load
// time. Verify the actual Expo config's resolution, not a hoisted plugin copy.
const hooksDependencyOverride = "eslint-plugin-react-hooks@7.1.1>zod-validation-error";
const rootManifest = JSON.parse(readFileSync(resolve("package.json"), "utf8"));
function assertHooksDependencyDeclaration(candidate) {
  assert.equal(candidate.pnpm?.overrides?.[hooksDependencyOverride], "4.0.2",
    "React Hooks needs its scoped v4-compatible validation-error dependency");
}
assertHooksDependencyDeclaration(rootManifest);
assert.throws(() => assertHooksDependencyDeclaration({
  ...rootManifest,
  pnpm: {
    ...rootManifest.pnpm,
    overrides: { ...rootManifest.pnpm.overrides, [hooksDependencyOverride]: undefined },
  },
}), /scoped v4-compatible/);
const expoLintRequire = createRequire(appRequire.resolve("eslint-config-expo/package.json"));
const hooksRequire = createRequire(expoLintRequire.resolve("eslint-plugin-react-hooks"));
const { fromZodError } = hooksRequire("zod-validation-error/v4");
const { z } = hooksRequire("zod");
assert.equal(typeof fromZodError, "function", "Expo Hooks lint must expose its Zod 4 formatter");
const invalid = z.string().safeParse(123);
assert.equal(invalid.success, false);
assert.match(fromZodError(invalid.error).message, /string/i);
assert.doesNotThrow(() => expoLintRequire("eslint-plugin-react-hooks"),
  "Expo's installed Hooks plugin must load without package export errors");
const hooksPlugin = expoLintRequire("eslint-plugin-react-hooks");
assert.equal(typeof hooksPlugin.rules["rules-of-hooks"].create, "function",
  "Expo's installed React Hooks lint plugin must load with its required exports");
console.log("Parts ID lint dependency contract: scoped override and actual Expo plugin load passed");

const cliRequire = createRequire(appRequire.resolve("@expo/cli/package.json"));
const semver = cliRequire("semver");
const matrix = appRequire("expo/bundledNativeModules.json");
const expoPackage = appRequire("expo/package.json");
const workspace = readFileSync(resolve("pnpm-workspace.yaml"), "utf8");

function assertSdk58(candidate) {
  const deps = { ...candidate.dependencies, ...candidate.devDependencies };
  assert.match(deps.expo, /^~58\.0\.\d+$/, "Expo must use a stable SDK 58 patch");
  for (const [name, range] of Object.entries(matrix)) {
    if (!(name in deps)) continue;
    if (name === "react" || name === "react-dom") {
      assert.equal(deps[name], "catalog:", `${name} must share the workspace runtime`);
      assert.match(workspace, new RegExp(`^  ${name}: ${range.replaceAll(".", "\\.")}$`, "m"));
    } else if (name !== "@expo/vector-icons") {
      assert.equal(deps[name], range, `${name} must match Expo 58's official native matrix`);
    }
    const installed = appRequire(`${name}/package.json`).version;
    assert.ok(semver.satisfies(installed, range), `${name}@${installed} must satisfy ${range}`);
    assert.equal(semver.prerelease(installed), null, `${name} must be stable`);
  }
  assert.ok(semver.satisfies(appRequire("@expo/cli/package.json").version, expoPackage.dependencies["@expo/cli"]));
  const clerk = appRequire("@clerk/expo/package.json");
  assert.ok(semver.satisfies(expoPackage.version, clerk.peerDependencies.expo), "Clerk must support the installed Expo SDK");
  assert.equal(deps["react-native-worklets"], "0.13.0");
  assert.equal(deps["react-native-reanimated"], "4.7.1");
}

assertSdk58(manifest);
assert.throws(() => assertSdk58({
  ...manifest, dependencies: { ...manifest.dependencies, expo: "~54.0.37" },
}), /stable SDK 58/);
assert.throws(() => assertSdk58({
  ...manifest, devDependencies: { ...manifest.devDependencies, "react-native-worklets": "0.5.1" },
}), /react-native-worklets.*official native matrix/);
assert.throws(() => assertSdk58({
  ...manifest, dependencies: { ...manifest.dependencies, "react-native": "0.81.5" },
}), /react-native.*official native matrix/);
assertNoObsoleteShims();
const fixture = mkdtempSync(resolve(tmpdir(), "obsolete-expo-shim-"));
try {
  mkdirSync(resolve(fixture, "types"));
  writeFileSync(resolve(fixture, "types/third-party-compat.d.ts"), 'declare module "expo-camera" {}');
  assert.throws(() => assertNoObsoleteShims(fixture), /obsolete SDK 54 ambient shim/);
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
assert.equal(JSON.parse(readFileSync(resolve("artifacts/parts-id/app.json"), "utf8")).expo.web.output, "single");
console.log("Parts ID SDK 58 contract: official installed matrix, Clerk support, and mismatch/obsolete-shim negative controls passed");
// Active workspace guidance must not advertise package commands, Doctor
// coverage or an SDK target that the repository does not actually provide.
{
  const { TIERS } = await import("../validation-steps.mjs");
  const guide = readFileSync(resolve("replit.md"), "utf8");
  const registered = new Set(Object.values(TIERS).flat().map(([name]) => name));
  function assertGuidanceCoverage(text, scripts = rootManifest.scripts ?? {}, steps = registered) {
    const prose = text.replace(/\s+/g, " ");
    for (const [, script] of prose.matchAll(/`pnpm run ([A-Za-z0-9:_-]+)/g)) {
      assert.ok(script in scripts, `guidance names missing root package script "${script}"`);
    }
    for (const [, step] of prose.matchAll(/\*\*([a-z0-9-]+)\*\* validation step/g)) {
      assert.ok(steps.has(step), `guidance names unregistered validation step "${step}"`);
    }
    if (!steps.has("expo-doctor")) {
      assert.doesNotMatch(prose, /expo[- ]doctor`? is wired into/i,
        "guidance must not claim registered Expo Doctor coverage");
    }
    assert.doesNotMatch(prose, /parts-id-dependency-contract`?[^.]*\bruns (?:Expo )?Doctor/i,
      "dependency-contract success must not be described as a Doctor execution");
    assert.match(prose, /parts-id-dependency-contract[^.]*does not run Expo Doctor/,
      "guidance must distinguish the dependency contract from a manual Doctor check");
    const sdk = /^~(\d+)\./.exec(manifest.dependencies.expo)?.[1];
    for (const [, version] of prose.matchAll(/Expo SDK (\d+)/g)) {
      assert.equal(version, sdk, `active guidance must target the installed Expo SDK ${sdk}`);
    }
  }
  assertGuidanceCoverage(guide);
  assert.throws(() => assertGuidanceCoverage(`${guide}\n- \`pnpm run doctor\` — run doctor`), /missing root package script "doctor"/);
  assert.throws(() => assertGuidanceCoverage(`${guide}\n\`expo doctor\` is wired into the **expo-doctor** validation step.`),
    /unregistered validation step "expo-doctor"|registered Expo Doctor coverage/);
  assert.throws(() => assertGuidanceCoverage(`${guide}\nPackages stay on the versions Expo SDK 54 expects.`), /installed Expo SDK 58/);
  console.log("Parts ID guidance contract: commands, Doctor coverage and SDK target match the repository");
}
