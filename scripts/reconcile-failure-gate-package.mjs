#!/usr/bin/env node
/**
 * Owner-directed definition maintenance. Run under the validation resource:
 * node scripts/serial-lock.mjs --resource validation -- node scripts/reconcile-failure-gate-package.mjs
 * No application files, live ledger records, seals or tier workloads are changed.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { installSkillBundles } from "./install-skill-bundles.mjs";

const archive = "attached_assets/failure-gate-unified_(observed-long-runs)_(12.05.2026)_1796538690409.zip";
const archiveSha = "75b289593871efffa150023d087973f9a6f43d1fe631cfc9066b9d7493ed92ce";
const canonical = ".agents/skills/failure-gate-unified";
const policyPath = "docs/validation/admission-contracts.json";
const inventoryPath = "scripts/test/fixtures/canonical-skill-bundle-manifest.json";
const selectionPath = "docs/validation/failure-gate-package-selection.json";
const previousPin = "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93";
const nextPin = "359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const saveJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const readArchive = path => execFileSync("unzip", ["-p", archive, `main/${path}`]);

// Pin the supplied archive, then derive the independent inventory from its bytes,
// not from whatever happens to be installed.
assert.equal(hash(readFileSync(archive)), archiveSha, "owner-selected archive changed");
const manifestBytes = readArchive("PACKAGE-MANIFEST.json");
const manifest = JSON.parse(manifestBytes);
assert.equal(manifest.revision, "observed-long-runs");
const payload = new Map([["PACKAGE-MANIFEST.json", manifestBytes]]);
for (const entry of manifest.files) {
  assert.ok(!entry.path.split("/").some(part => !part || part === "." || part === ".."));
  const bytes = readArchive(entry.path);
  assert.equal(bytes.length, entry.bytes, `archive size: ${entry.path}`);
  assert.equal(hash(bytes), entry.sha256, `archive hash: ${entry.path}`);
  payload.set(entry.path, bytes);
}
const normativeHash = hash(manifest.normativeFiles.slice().sort()
  .map(path => `${path}\0${hash(payload.get(path))}\n`).join(""));
assert.equal(normativeHash, manifest.normativeContractSha256);
const encodedPin = hash(manifest.normativeFiles
  .map(path => `${canonical}/${path}\0${hash(payload.get(path))}\n`).join(""));
assert.equal(encodedPin, nextPin);

const policy = readJson(policyPath);
assert.ok([previousPin, nextPin].includes(policy.failureGate), "unexpected active contract");
const history = `.agents/history/failure-gate/${previousPin}`;
const previousManifest = existsSync(`${history}/PACKAGE-MANIFEST.json`)
  ? readJson(`${history}/PACKAGE-MANIFEST.json`)
  : readJson(`${canonical}/PACKAGE-MANIFEST.json`);
const oldFiles = ["PACKAGE-MANIFEST.json", ...previousManifest.files.map(entry => entry.path)];
const oldRoot = existsSync(`${history}/PACKAGE-MANIFEST.json`) ? history : canonical;
const oldPayload = new Map(oldFiles.map(path => [path, readFileSync(`${oldRoot}/${path}`)]));
assert.equal(hash(previousManifest.normativeFiles
  .map(path => `${canonical}/${path}\0${hash(oldPayload.get(path))}\n`).join("")), previousPin);
for (const entry of previousManifest.files) {
  assert.equal(hash(oldPayload.get(entry.path)), entry.sha256, `historical hash: ${entry.path}`);
}
// Exclusive writes retain exact old bytes, including on a retry. Never rewrite
// historical data or copy any environment-local admission state.
for (const [path, bytes] of oldPayload) {
  const destination = `${history}/${path}`;
  mkdirSync(dirname(destination), { recursive: true });
  if (existsSync(destination)) assert.ok(readFileSync(destination).equals(bytes));
  else writeFileSync(destination, bytes, { flag: "wx" });
}
installSkillBundles({ manifestPath: selectionPath });
const installedFiles = readdirSync(canonical, { recursive: true })
  .filter(path => path !== "references").sort();
assert.deepEqual(installedFiles, [...payload.keys()].sort());
for (const [path, bytes] of payload) {
  assert.ok(readFileSync(join(canonical, path)).equals(bytes), `installed bytes: ${path}`);
}

const inventory = readJson(inventoryPath);
inventory.packages["failure-gate-unified"] = Object.fromEntries(
  [...payload].sort(([a], [b]) => a.localeCompare(b)).map(([path, bytes]) => [path, hash(bytes)]),
);
const source = inventory.sources.find(entry => entry.destination === "failure-gate-unified");
assert.ok(source);
Object.assign(source, { archive: basename(archive), sourcePrefix: "main", sha256: archiveSha });
saveJson(inventoryPath, inventory);
policy.historicalFailureGates[previousPin] = {
  handler: "unified-local-v1",
  canonicalPrefix: `${canonical}/`,
  normativeFiles: previousManifest.normativeFiles,
};
policy.failureGate = nextPin;
saveJson(policyPath, policy);
console.log("Reconciled owner-selected package and inventory; exact previous contract retained; no seals or results changed.");
