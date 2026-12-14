#!/usr/bin/env node
/**
 * Keep the audited dependency floors, security-sensitive runtime compatibility,
 * and image-size patch explicit. Published-package patch applicability is
 * covered by the adjacent patched-dependencies validation step.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

import { parsePatchedDependenciesLockfile, sha256 } from "../check-patched-dependencies.mjs";

const root = resolve(".");
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const packageJson = readJson("package.json");
const apiPackage = readJson("artifacts/api-server/package.json");
const canvasPackage = readJson("artifacts/mockup-sandbox/package.json");
const partsPackage = readJson("artifacts/parts-id/package.json");
const deepmergePackage = readJson("vendor/deepmerge-safe/package.json");
const lockfile = readFileSync(resolve(root, "pnpm-lock.yaml"), "utf8");

function versionTuple(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  assert.ok(match, `expected a concrete semver, got ${version}`);
  return match.slice(1).map(Number);
}

function compareVersions(left, right) {
  const a = versionTuple(left);
  const b = versionTuple(right);
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function packageVersions(name, { source = lockfile, allowAbsent = false } = {}) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const versions = new Set();
  const pattern = new RegExp(
    `^  ['"]?${escaped}@([^:(\\n'"]+)(?:\\([^\\n]*\\))?['"]?:$`,
    "gm",
  );
  for (const match of source.matchAll(pattern)) versions.add(match[1]);
  assert.ok(allowAbsent || versions.size > 0, `${name} must have a lockfile resolution`);
  return [...versions];
}

function assertMinimum(name, minimum, options) {
  for (const version of packageVersions(name, options)) {
    assert.ok(
      compareVersions(version, minimum) >= 0,
      `${name}@${version} is below the safe minimum ${minimum}`,
    );
  }
}

assertMinimum("sharp", "0.35.4");
assertMinimum("brace-expansion", "5.0.12");
assertMinimum("node-forge", "1.4.3");
assert.throws(() => assertMinimum("node-forge", "1.4.3", {
  source: "  node-forge@1.4.2:\n",
}), /below the safe minimum/);
assert.doesNotThrow(() => assertMinimum("node-forge", "1.4.3", {
  source: "  node-forge@1.4.3:\n",
}));
assert.throws(() => assertMinimum("node-forge", "1.4.3", {
  source: "  node-forge@1.4.4:\n  node-forge@1.4.2:\n",
}), /below the safe minimum/);
function assertNodeForgeOverride(override) {
  assert.equal(override, ">=1.4.3 <2.0.0",
    "node-forge override must retain the patched floor and major-version cap");
}
assertNodeForgeOverride(packageJson.pnpm.overrides["node-forge"]);
for (const override of [">=1.4.2 <2.0.0", ">=1.4.3", "^1.4.2", undefined]) {
  assert.throws(() => assertNodeForgeOverride(override), /patched floor and major-version cap/);
}
function assertNodeForgeConsumers(source) {
  const references = [...source.matchAll(/^\s+node-forge:\s+['"]?([^'"\s]+)['"]?\s*$/gm)]
    .map((match) => match[1])
    // The lockfile override is a range, not a consumer's concrete resolution.
    .filter((version) => !version.startsWith(">="));
  assert.ok(references.length > 0, "node-forge consumer references must be checked");
  const definitions = new Set(packageVersions("node-forge", { source }));
  for (const version of references) {
    assert.ok(compareVersions(version, "1.4.3") >= 0,
      `node-forge consumer resolves vulnerable ${version}`);
    assert.ok(definitions.has(version),
      `node-forge consumer ${version} must have a matching package definition`);
  }
  return references.length;
}
const nodeForgeConsumers = assertNodeForgeConsumers(lockfile);
assert.throws(() => assertNodeForgeConsumers(
  "  node-forge@1.4.4:\n      node-forge: 1.4.4\n      node-forge: 1.4.2\n",
), /consumer resolves vulnerable/);
assert.throws(() => assertNodeForgeConsumers(
  "  node-forge@1.4.4:\n      node-forge: 1.4.3\n",
), /matching package definition/);
assert.doesNotThrow(() => assertNodeForgeConsumers(
  "  node-forge@1.4.3:\n      node-forge: 1.4.3\n",
));
console.log(`Node-forge: ${nodeForgeConsumers} consumer references meet the patched floor`);
// GHSA-474x-hrwr-fgx4: unterminated stop-node tags must not restore
// quadratic parser CPU consumption through the Google Cloud Storage SDK.
assertMinimum("fast-xml-parser", "5.12.0");
for (const version of ["5.8.0", "5.11.2"]) {
  assert.throws(() => assertMinimum("fast-xml-parser", "5.12.0", {
    source: `  fast-xml-parser@${version}:\n`,
  }), /below the safe minimum/);
}
assert.doesNotThrow(() => assertMinimum("fast-xml-parser", "5.12.0", {
  source: "  fast-xml-parser@5.12.0:\n",
}));
// Check every resolution, not just the first safe entry.
assert.throws(() => assertMinimum("fast-xml-parser", "5.12.0", {
  source: "  fast-xml-parser@5.12.0:\n  fast-xml-parser@5.11.2:\n",
}), /below the safe minimum/);
assert.equal(packageJson.pnpm.overrides["fast-xml-parser"], ">=5.12.0 <6.0.0");
for (const version of packageVersions("js-yaml")) {
  const minimum = version.startsWith("3.") ? "3.15.2" : "4.3.2";
  assert.ok(
    compareVersions(version, minimum) >= 0,
    `js-yaml@${version} is below the safe minimum ${minimum}`,
  );
}
assertMinimum("smol-toml", "1.9.0");
assertMinimum("source-map-js", "1.2.2");
assertMinimum("proxy-addr", "2.0.8");
assertMinimum("compression", "1.8.2");
assertMinimum("fast-copy", "4.1.0");
assertMinimum("sharp", "0.35.5");
assertMinimum("shell-quote", "1.11.0");
assertMinimum("handlebars", "4.7.10");
assertMinimum("markdown-it", "14.3.3");
assertMinimum("vite", "8.1.6");
assertMinimum("vitest", "4.1.12");
assertMinimum("@vitest/mocker", "4.1.12");
assertMinimum("zod", "4.6.6");
assertMinimum("body-parser", "2.4.0");
assertMinimum("undici", "7.30.1");
assertMinimum("fast-uri", "4.2.3");
assertMinimum("qs", "6.16.1");
assertMinimum("protobufjs", "7.6.6");
assertMinimum("css-what", "8.1.0");
assert.throws(() => assertMinimum("protobufjs", "7.6.6", {
  source: "  protobufjs@7.6.5:\n",
}), /below the safe minimum/);
assert.throws(() => assertMinimum("css-what", "8.1.0", {
  source: "  css-what@6.2.2:\n",
}), /below the safe minimum/);
// SDK 58 no longer needs the query-string dependency that pulled this in.
// Absence is safe; every resolution must still meet the audited floor.
assertMinimum("decode-uri-component", "0.5.1", { allowAbsent: true });
assert.throws(() => assertMinimum("decode-uri-component", "0.5.1", {
  allowAbsent: true, source: "  decode-uri-component@0.5.0:\n",
}), /below the safe minimum/);
assert.doesNotThrow(() => assertMinimum("decode-uri-component", "0.5.1", {
  allowAbsent: true, source: "  decode-uri-component@0.5.1:\n",
}));
const auditedDependencyFloors = [
  ["cross-spawn", "7.1.0", "7.0.6"],
  ["minimatch", "11.0.8", "11.0.7"],
  ["glob", "14.0.6", "14.0.5"],
  ["ws", "8.23.0", "8.21.0"],
  ["http-proxy-middleware", "4.2.2", "4.2.1"],
  ["terser", "5.51.3", "5.51.2"],
  // GHSA-2756-j7rr-9464: ExcelJS still accepts the vulnerable unzipper range.
  ["unzipper", "0.12.5", "0.12.4"],
];
for (const [name, minimum, vulnerable] of auditedDependencyFloors) {
  assertMinimum(name, minimum);
  assert.throws(() => assertMinimum(name, minimum, {
    source: `  ${name}@${vulnerable}:\n`,
  }), /below the safe minimum/, `${name}@${vulnerable} must remain rejected`);
}
assertMinimum("test-exclude", "8.0.0");
// GHSA-w3rx-r6r6-pgpr and GHSA-5p2g-fcmc-qvqq are fixed upstream in 2.0.3.
// The tracked lookup.js patch is compatibility-only, not a security mitigation.
assertMinimum("image-size", "2.0.3");
assert.equal(packageJson.pnpm.overrides["image-size"], "2.0.4");

assert.equal(apiPackage.dependencies.sharp, "^0.35.5");
assert.equal(canvasPackage.devDependencies.vitest, "^4.1.12");
assert.equal(canvasPackage.devDependencies["@vitest/coverage-v8"], "^4.1.12");
assert.equal(packageJson.pnpm.overrides["js-yaml@<3.15.2"], "3.15.2");
assert.equal(packageJson.pnpm.overrides["js-yaml@>=4.0.0 <4.3.2"], "4.3.2");
assert.equal(packageJson.pnpm.overrides["smol-toml"], ">=1.9.0 <2.0.0");
assert.equal(packageJson.pnpm.overrides["fast-uri"], ">=4.2.3 <5.0.0");
assert.equal(packageJson.pnpm.overrides["undici"], ">=7.30.1 <8.0.0");
assert.equal(packageJson.pnpm.overrides["brace-expansion"], ">=5.0.12 <6.0.0");
assert.equal(packageJson.pnpm.overrides["cross-spawn"], ">=7.1.0 <8.0.0");
assert.equal(packageJson.pnpm.overrides["minimatch"], ">=11.0.8 <12.0.0");
assert.equal(packageJson.pnpm.overrides["glob"], ">=14.0.6 <15.0.0");
assert.equal(packageJson.pnpm.overrides["ws"], ">=8.23.0 <9.0.0");
assert.equal(packageJson.pnpm.overrides["terser"], ">=5.51.3 <6.0.0");
function assertExcelJsUnzipperOverride(override) {
  assert.equal(override, "0.12.5",
    "ExcelJS must resolve the fixed unzipper release");
}
assertExcelJsUnzipperOverride(packageJson.pnpm.overrides["exceljs>unzipper"]);
for (const override of [undefined, "0.12.4", "0.12.3", "^0.12.5", "0.10.14"]) {
  assert.throws(() => assertExcelJsUnzipperOverride(override),
    /fixed unzipper release/);
}
assert.equal(partsPackage.devDependencies["read-excel-file"], "^9.3.24");
assert.equal(apiPackage.dependencies["http-proxy-middleware"], "^4.2.2");
assert.equal(packageJson.pnpm.overrides["test-exclude"], ">=8.0.0 <9.0.0");
assert.equal(packageJson.pnpm.overrides["deepmerge"], "file:./vendor/deepmerge-safe");
assert.equal(packageJson.pnpm.overrides["protobufjs@>=7.0.0 <7.6.6"], ">=7.6.6 <8.0.0");
assert.equal(packageJson.pnpm.overrides["protobufjs@>=7.5.0 <7.6.6"], ">=7.6.6 <8.0.0");
assert.equal(packageJson.pnpm.overrides["css-select>css-what"], "8.1.0");
assert.equal(deepmergePackage.name, "deepmerge");
assert.equal(deepmergePackage.version, "4.3.2-workspace.0");
assert.match(lockfile, /deepmerge@file:vendor\/deepmerge-safe:/);

const imageSizeSpecifier = ["image-size", "2.0.4"].join("@");
const imageSizePatchPath = ["patches/image-size", "2.0.4.patch"].join("@");
const expectedIgnoredAdvisories = [];
assert.deepEqual(packageJson.pnpm.patchedDependencies, {
  [imageSizeSpecifier]: imageSizePatchPath,
});
assert.deepEqual([...packageJson.pnpm.auditConfig.ignoreCves].sort(), expectedIgnoredAdvisories);
assert.equal(packageJson.pnpm.auditConfig.ignoreCves.length, expectedIgnoredAdvisories.length);
// An empty CVE list alone must not allow another suppression mechanism.
function assertNoAuditExceptions(manifest) {
  assert.deepEqual(manifest.pnpm.auditConfig, { ignoreCves: [] },
    "all audit exceptions require a new explicit policy review");
}
assertNoAuditExceptions(packageJson);
for (const auditConfig of [
  { ignoreCves: ["GHSA-w3rx-r6r6-pgpr"] },
  { ignoreCves: ["GHSA-5p2g-fcmc-qvqq"] },
  { ignoreCves: ["CVE-2099-0001"] },
  { ignoreCves: [], ignoreGhsas: ["GHSA-w3rx-r6r6-pgpr"] },
  { ignoreCves: [], ignoreRegistryErrors: true },
]) {
  assert.throws(() => assertNoAuditExceptions({ pnpm: { auditConfig } }),
    /explicit policy review/, "negative control must reject audit suppression");
}

const patchedEntries = parsePatchedDependenciesLockfile(lockfile);
assert.deepEqual(patchedEntries.get(imageSizeSpecifier), {
  hash: sha256(readFileSync(resolve(root, imageSizePatchPath))),
  path: imageSizePatchPath,
});
assert.equal(patchedEntries.size, 1, "each approved patched package must remain one-to-one with its tracked patch");
assert.match(
  lockfile,
  /image-size@2\.0\.4\(patch_hash=[0-9a-f]+\):/,
  "the lockfile must retain the patched image-size snapshot",
);
assert.doesNotMatch(lockfile, /minimatch@3\.1\.5(?:\(|:)/,
  "the vulnerable minimatch 3 resolution must not return");

const require = createRequire(import.meta.url);
const partsRequire = createRequire(resolve(root, "artifacts/parts-id/package.json"));
const cssSelectEntry = partsRequire.resolve("css-select");
const cssSelectRequire = createRequire(cssSelectEntry);
const cssSelectModule = cssSelectRequire(cssSelectEntry);
const cssSelect = cssSelectModule.default ?? cssSelectModule;
const cssWhat = cssSelectRequire("css-what");
const { Document, Element } = cssSelectRequire("domhandler");
const selectorNode = new Element("path", { class: "safe" }, []);
const selectorDocument = new Document([selectorNode]);
selectorNode.parent = selectorDocument;
assert.equal(cssSelect("path.safe", selectorDocument).length, 1,
  "React Native SVG's css-select dependency must still match selectors");
assert.equal(
  cssWhat.stringify(cssWhat.parse(".scope\\{\\} body")),
  ".scope\\{\\} body",
  "escaped CSS delimiters must remain escaped when selectors are serialized",
);
assert.throws(
  () => cssWhat.stringify(cssWhat.parse(".scope }body{color:red}x")),
  Error,
  "raw CSS rule delimiters must not pass through selector serialization",
);
const deepmerge = require(resolve(root, "vendor/deepmerge-safe"));
const prototypePayload = JSON.parse('{"__proto__":{"polluted":true}}');
const merged = deepmerge(Object.create(null), prototypePayload);
assert.equal(Object.getPrototypeOf(merged), Object.prototype,
  "deepmerge must not replace the returned object's prototype");
assert.equal(Object.prototype.polluted, undefined,
  "deepmerge must not pollute Object.prototype");
assert.deepEqual(Object.getOwnPropertyDescriptor(merged, "__proto__")?.value, { polluted: true },
  "an own __proto__ data property must be copied without invoking the inherited setter");

console.log("Dependency security contract: safe resolutions and approved patches are aligned");