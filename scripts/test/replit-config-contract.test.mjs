#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  STRUCTURAL_TABLES,
  collectStructuralParity,
  compareStructuralConfig,
  redactStructuralConfig,
} from "../lib/replit-config-parity.mjs";
import { assertPortContract, readArtifactManifests, readArtifactPackages } from "../dev-port-contract.mjs";
import { getTierSteps, TIERS } from "../validation-steps.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const REPLIT_PATH = resolve(ROOT, ".replit");

function parseToml(source, label) {
  const result = spawnSync(
    "python3",
    [
      "-c",
      [
        "import json, sys, tomllib",
        "try:",
        "    parsed = tomllib.loads(sys.stdin.read())",
        "except tomllib.TOMLDecodeError as error:",
        "    print(f'TOML parse error: {error}', file=sys.stderr)",
        "    raise SystemExit(2)",
        "json.dump(parsed, sys.stdout)",
      ].join("\n"),
    ],
    { encoding: "utf8", input: source },
  );

  if (result.status !== 0) {
    throw new Error(`${label}: ${result.stderr.trim() || "TOML parser failed"}`);
  }
  return JSON.parse(result.stdout);
}

const source = readFileSync(REPLIT_PATH, "utf8");
const config = parseToml(source, ".replit must be valid TOML");
assert.deepEqual(
  assertPortContract({ replit: source }),
  [],
  "port contract must accept the registered validation workflow commands",
);
for (const enabled of ["true", "false"]) {
  assert.match(assertPortContract({
    replit: source.replace(/^isValidation = (?:true|false)$/gm, `isValidation = ${enabled}`),
  }).join("\n"), /automatic completion must select exactly one canonical validation tier/,
  "port contract must reject completion fan-out and an empty automatic selection");
}
assert.match(
  assertPortContract({
    replit: source.replace(
      'args = "pnpm run test-standard:observed"',
      'args = "pnpm run test-standard"',
    ),
  }).join("\n"),
  /test-standard must invoke pnpm run test-standard:observed/,
  "port contract must reject the obsolete standard workflow command",
);
const gateScript = resolve(ROOT, "scripts/check-gate-integrity.sh");

function runGateFixture(fixture) {
  const directory = mkdtempSync(resolve(ROOT, "scripts/test/.replit-gate-"));
  const fixturePath = resolve(directory, ".replit");
  writeFileSync(fixturePath, fixture);
  try {
    return spawnSync("bash", [gateScript], {
      encoding: "utf8",
      env: { ...process.env, REPLIT_FILE: fixturePath },
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function assertGateRejects(fixture, label, diagnostic) {
  const result = runGateFixture(fixture);
  assert.equal(result.status, 1, `${label} should fail closed`);
  assert.match(
    `${result.stdout}\n${result.stderr}`,
    diagnostic,
    `${label} should explain the structural failure`,
  );
}

assert.deepEqual(config.modules, ["nodejs-24", "python-3.11", "postgresql-16"]);
assert.deepEqual(config.postMerge, {
  path: "scripts/post-merge.sh",
  timeoutMs: 420000,
});
assert.equal(config.nix?.channel, "stable-25_05");
assert.equal(config.workflows?.runButton, "Project");
const expectedPortBindings = [
  // Other services use artifact path routing; do not restore retired aliases.
  { localPort: 19000, externalPort: 5000 },
];

// Replit's own environment setup may add plain service mappings beside the
// Parts ID preview binding (owner decision 2026-12-05). Accept those only as
// exact { localPort, externalPort } integer pairs that are unique, never touch
// the 19000 / 5000 preview binding, and never restore the retired 8082 / 3001.
function isPlatformServiceBinding(port) {
  return Object.keys(port).sort().join(",") === "externalPort,localPort" &&
    Number.isInteger(port.localPort) && Number.isInteger(port.externalPort) &&
    port.localPort > 0 && port.localPort <= 65535 && port.externalPort > 0 && port.externalPort <= 65535 &&
    port.localPort !== 19000 && port.externalPort !== 5000 &&
    port.localPort !== 8082 && port.externalPort !== 3001;
}

function assertPortBindings(ports) {
  const preview = [];
  const platform = [];
  for (const port of ports) {
    // Managed Expo previews may expose their existing localhost binding.
    // Accept only this optional flag, not additional properties.
    if (port.localPort === 19000 && port.exposeLocalhost === true) {
      const { exposeLocalhost, ...binding } = port;
      preview.push(binding);
    } else if (isPlatformServiceBinding(port)) {
      platform.push(port);
    } else {
      preview.push(port);
    }
  }
  assert.deepEqual(preview, expectedPortBindings);
  assert.equal(new Set(platform.map((port) => port.localPort)).size, platform.length,
    "platform service mappings must not repeat a local port");
  assert.equal(new Set(platform.map((port) => port.externalPort)).size, platform.length,
    "platform service mappings must not repeat a public port");
}
assertPortBindings(config.ports);
assertPortBindings(expectedPortBindings);
assertPortBindings(expectedPortBindings.map((port) =>
  port.localPort === 19000 ? { ...port, exposeLocalhost: true } : port));
assert.throws(() => assertPortBindings(expectedPortBindings.map((port) =>
  port.localPort === 19000 ? { ...port, externalPort: 5001, exposeLocalhost: true } : port)),
{ code: "ERR_ASSERTION" });
assert.throws(() => assertPortBindings(expectedPortBindings.map((port) =>
  ({ ...port, localPort: 3001, exposeLocalhost: true }))),
{ code: "ERR_ASSERTION" });
assert.throws(() => assertPortBindings(expectedPortBindings.map((port) =>
  port.localPort === 19000 ? { ...port, exposeLocalhost: false } : port)),
{ code: "ERR_ASSERTION" });
assert.throws(() => assertPortBindings([
  ...expectedPortBindings, { localPort: 8082, externalPort: 3001 },
]), { code: "ERR_ASSERTION" }, "original stale mapping must not return");
assert.throws(() => assertPortBindings(expectedPortBindings.filter((port) =>
  port.localPort !== 19000)), { code: "ERR_ASSERTION" });
assertPortBindings([...expectedPortBindings, { localPort: 8080, externalPort: 8080 },
  { localPort: 22660, externalPort: 3000 }]);
for (const extra of [
  { localPort: 8080, externalPort: 8080, exposeLocalhost: true },
  { localPort: 19001, externalPort: 5000 },
  { localPort: 19000, externalPort: 5001 },
  { localPort: 8083, externalPort: 3001 },
  { localPort: 1.5, externalPort: 4000 },
]) {
  assert.throws(() => assertPortBindings([...expectedPortBindings, extra]),
    { code: "ERR_ASSERTION" }, `unsafe extra mapping ${JSON.stringify(extra)}`);
}
assert.throws(() => assertPortBindings([...expectedPortBindings,
  { localPort: 8080, externalPort: 8080 }, { localPort: 8080, externalPort: 8090 }]),
{ code: "ERR_ASSERTION" }, "duplicate platform local ports");

// Exercise the shared guard used by port-guard, not just this exact port list.
const manifests = readArtifactManifests();
const packages = readArtifactPackages();
function rejectsPreview(overrides, diagnostic, label) {
  assert.match(assertPortContract({
    replit: source, artifactManifests: manifests, artifactPackages: packages, ...overrides,
  }).join("\n"), diagnostic, label);
}
const expoExposure = /\[\[ports\]\]\nlocalPort = 19000\nexternalPort = 5000\n(?:exposeLocalhost = true\n)?/;
assert.match(source, expoExposure);
rejectsPreview({ replit: source + "\n[[ports]]\nlocalPort = 8082\nexternalPort = 3001\n" },
  /retire obsolete local 8082 \/ public 3001/, "R1 original stale configuration");
for (const replacement of ["", "[[ports]]\nlocalPort = 19000\nexternalPort = 5001\n",
  "[[ports]]\nlocalPort = 8083\nexternalPort = 5000\n",
  "[[ports]]\nlocalPort = 19000\nexternalPort = 5000\nexposeLocalhost = false\n"]) {
  rejectsPreview({ replit: source.replace(expoExposure, replacement) },
    /requires exactly one local 19000 \/ public 5000/, "R2 missing/wrong Expo exposure");
}
rejectsPreview({ replit: source + "\n[[ports]]\nlocalPort = 19000\nexternalPort = 5000\n" },
  /requires exactly one/, "R2 duplicate Expo exposure");
for (const [before, after] of [
  ['previewPath = "/"', 'previewPath = "/wrong"'],
  ['router = "expo-domain"', 'router = "application"'],
  ['paths = [ "/" ]', 'paths = [ "/wrong" ]'],
  ['localPort = 19000', 'localPort = 19001'],
  ['BASE_PATH = "/"', 'BASE_PATH = "/wrong"'],
  ['name = "expo"\npaths', 'name = "wrong"\npaths'],
  ['ensurePreviewReachable = "/status"', 'ensurePreviewReachable = "/wrong"'],
]) {
  assert(manifests.expo.includes(before), `fixture must mutate ${before}`);
  rejectsPreview({ artifactManifests: { ...manifests, expo: manifests.expo.replace(before, after) } },
    /Parts ID preview|artifact manifest localPort drift/, `R2 artifact mismatch ${before}`);
}
for (const [before, after] of [
  ['artifactId = "artifacts/parts-id"', 'artifactId = "wrong"'],
  ['router = "expo-domain"', 'router = "application"'],
  ['ensurePreviewReachable = "/status"', 'ensurePreviewReachable = "/wrong"'],
  ['waitForPort = 19000', 'waitForPort = 19001'],
  ['PORT = "19000"', 'PORT = "19001"'],
  ['BASE_PATH = "/"', 'BASE_PATH = "/wrong"'],
  ['args = "pnpm --filter @workspace/parts-id run dev"', 'args = "pnpm wrong"'],
]) {
  assert(source.includes(before), `fixture must mutate ${before}`);
  rejectsPreview({ replit: source.replace(before, after) },
    /Parts ID preview workflow|workflow port drift for expo/, `R2 workflow mismatch ${before}`);
}
for (const flag of ["--localhost", "--port $PORT"]) {
  rejectsPreview({ artifactPackages: { ...packages, expo: {
    ...packages.expo, scripts: { ...packages.expo.scripts, dev: packages.expo.scripts.dev.replace(flag, "") },
  } } }, /preserve Expo --localhost --port/, `R2 transport mismatch ${flag}`);
}

const workflows = new Map(
  config.workflows.workflow.map((workflow) => [workflow.name, workflow]),
);
const validationWorkflowNames = Object.keys(TIERS).map((tier) => `test-${tier}`);
assert.deepEqual(
  [...workflows.keys()].sort(),
  [
    "Project",
    "artifacts/api-server: API Server",
    "artifacts/mockup-sandbox: Component Preview Server",
    "artifacts/parts-id: expo",
    ...validationWorkflowNames,
  ].sort(),
  "active workflows must be exactly the project, registered artifacts, and canonical validation tiers",
);
assert.equal(workflows.get("Project")?.tasks?.length, 1);
assert.equal(workflows.get("Project")?.tasks?.[0]?.task, "workflow.run");
assert.equal(workflows.get("Project")?.tasks?.[0]?.args, "test-fast");
for (const name of validationWorkflowNames) {
  assert.equal(workflows.get(name)?.tasks?.length, 1);
  assert.equal(workflows.get(name)?.tasks?.[0]?.task, "shell.exec");
  assert.equal(
    workflows.get(name)?.tasks?.[0]?.args,
    name === "test-standard" ? "pnpm run test-standard:observed" : `pnpm run ${name}`,
  );
}
for (const tier of ["standard", "standard-plus", "heavy"]) {
  assert.equal(
    typeof JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")).scripts?.[`test-${tier}:adhoc`],
    "string",
    `test-${tier}:adhoc must exist as a package command, not a Replit validation workflow`,
  );
  assert(
    !workflows.has(`test-${tier}:adhoc`),
    `test-${tier}:adhoc must remain outside registered Replit completion workflows`,
  );
}
function assertSingleCompletionTarget(workflowList) {
  const targets = workflowList.filter((workflow) => workflow.metadata?.isValidation === true);
  assert.equal(targets.length, 1, "automatic completion must select exactly one validation tier");
  assert(validationWorkflowNames.includes(targets[0].name),
    "automatic completion target must be a canonical validation tier");
  return targets[0].name;
}
assertSingleCompletionTarget(config.workflows.workflow);
for (const active of [[], validationWorkflowNames, ["Project"]]) {
  assert.throws(() => assertSingleCompletionTarget(config.workflows.workflow.map((workflow) => ({
    ...workflow, metadata: { ...workflow.metadata, isValidation: active.includes(workflow.name) },
  }))), { code: "ERR_ASSERTION" }, "empty, multi-tier and non-tier completion targets must reject");
}
for (const selected of validationWorkflowNames) {
  assert.equal(assertSingleCompletionTarget(config.workflows.workflow.map((workflow) => ({
    ...workflow, metadata: { ...workflow.metadata, isValidation: workflow.name === selected },
  }))), selected, "every tier remains selectable without changing its workload");
}
assert(
  getTierSteps("fast").some(([name]) => name === "protected-map-timeout-contract"),
  "fast validation must run the protected-map timeout contract",
);
assert(
  getTierSteps("heavy").some(([name]) => name === "protected-map-concurrency"),
  "heavy validation must retain the protected-map concurrency smoke step",
);
assert(
  !getTierSteps("standard-plus").some(([name]) => name === "protected-map-concurrency"),
  "the protected-map concurrency smoke step must remain heavy-only",
);

const projectStart = source.indexOf('[[workflows.workflow]]\nname = "Project"');
const nextWorkflow = source.indexOf(
  "[[workflows.workflow]]",
  projectStart + 1,
);
assert.notEqual(projectStart, -1, "Project workflow fixture must exist");
assert.notEqual(nextWorkflow, -1, "Project workflow must not be the final block");
const projectBlock = source.slice(projectStart, nextWorkflow);
const withoutProject = source.replace(projectBlock, "");
assertGateRejects(
  withoutProject,
  "missing Project workflow",
  /missing workflow named "Project"/,
);
assertGateRejects(
  source.replace(projectBlock, projectBlock.replace('name = "Project"', 'name = "Renamed Project"')),
  "renamed Project workflow",
  /missing workflow named "Project"/,
);
assertGateRejects(
  source.replace('task = "workflow.run"\nargs = "test-fast"', 'task = "shell.exec"\nargs = "test-fast"'),
  "wrong Project task type",
  /must use task = "workflow\.run"/,
);
assertGateRejects(
  source.replace(
    'task = "workflow.run"\nargs = "test-fast"\n',
    'task = "workflow.run"\nargs = "test-fast"\n\n[[workflows.workflow.tasks]]\ntask = "workflow.run"\nargs = "test-fast"\n',
  ),
  "duplicate Project task",
  /must contain exactly one task; found 2/,
);
assertGateRejects(
  source.replace('name = "Project"', 'name = "Project"\n<'),
  "malformed Project workflow",
  /could not parse .*Invalid statement|could not parse .*TOML/,
);

const documentation = readFileSync(resolve(ROOT, "replit.md"), "utf8");
const heavyOnlySteps = getTierSteps("heavy")
  .map(([name]) => name)
  .filter((name) => !getTierSteps("standard-plus").some(([step]) => step === name));
assert.deepEqual(
  heavyOnlySteps,
  ["protected-map-concurrency"],
  "heavy must add only the protected-map concurrency smoke step",
);
assert.match(
  documentation,
  /\| `heavy` \| `test-heavy` \| standard-plus \+ `protected-map-concurrency` \|/,
  "tier table must document heavy-only membership",
);
assert.match(
  documentation,
  /- \*\*`test-heavy`\*\* — standard-plus \+ `protected-map-concurrency`/,
  "operator tier list must document heavy-only membership",
);

const malformed = source.replace(
  '[postMerge]\npath = "scripts/post-merge.sh"',
  '[postMerge]\n<\npath = "scripts/post-merge.sh"',
);
assert.notEqual(malformed, source, "malformed fixture insertion point must exist");
assert.throws(
  () => parseToml(malformed, "stray-angle-bracket fixture"),
  /stray-angle-bracket fixture: TOML parse error:/,
);

const { snapshot: activeFixture } = redactStructuralConfig(config);

const noReaderResult = collectStructuralParity({ checkedIn: config });
assert.deepEqual(noReaderResult, {
  status: "unavailable",
  readerStatus: "unsupported",
  reason: "no-supported-reader",
  ok: false,
  diagnostics: [],
});

let unavailableReaderCalled = false;
const unavailableReaderResult = collectStructuralParity({
  checkedIn: config,
  reader: {
    isAvailable: () => false,
    read: () => {
      unavailableReaderCalled = true;
      throw new Error("must not be called");
    },
  },
});
assert.deepEqual(unavailableReaderResult, {
  status: "unavailable",
  readerStatus: "unavailable",
  reason: "reader-unavailable",
  ok: false,
  diagnostics: [],
});
assert.equal(unavailableReaderCalled, false);

const supportedReaderResult = collectStructuralParity({
  checkedIn: config,
  reader: {
    isAvailable: () => true,
    read: () => activeFixture,
  },
});
assert.equal(supportedReaderResult.status, "available");
assert.equal(supportedReaderResult.readerStatus, "available");
assert.equal(supportedReaderResult.reason, "matched");
assert.equal(supportedReaderResult.ok, true);
assert.deepEqual(supportedReaderResult.diagnostics, []);
assert.equal(supportedReaderResult.report.ok, true);

const matching = compareStructuralConfig({
  checkedIn: config,
  active: activeFixture,
});
assert.equal(matching.ok, true);
assert.deepEqual(matching.diagnostics, []);
assert.equal(matching.checkedInDigest, matching.activeDigest);

const drifted = structuredClone(activeFixture);
drifted.workflows.runButton = "Not Project";
const driftResult = compareStructuralConfig({
  checkedIn: config,
  active: drifted,
});
assert.equal(driftResult.ok, false);
assert.deepEqual(driftResult.diagnostics, [
  { source: "active", table: "workflows", issue: "digest-mismatch" },
]);
assert(!JSON.stringify(driftResult).includes("Not Project"));

const partial = structuredClone(activeFixture);
delete partial.ports;
const partialResult = compareStructuralConfig({
  checkedIn: config,
  active: partial,
});
assert.equal(partialResult.ok, false);
assert.deepEqual(partialResult.diagnostics, [
  { source: "active", table: "ports", issue: "missing-table" },
]);

const malformedSnapshotResult = compareStructuralConfig({
  checkedIn: config,
  active: { ...activeFixture, workflows: "not-a-table" },
});
assert.equal(malformedSnapshotResult.ok, false);
assert.deepEqual(malformedSnapshotResult.diagnostics, [
  {
    source: "active",
    table: "workflows",
    issue: "expected-object",
    actualType: "string",
  },
]);

const malformedNestedResult = compareStructuralConfig({
  checkedIn: config,
  active: { ...activeFixture, ports: [undefined] },
});
assert.equal(malformedNestedResult.ok, false);
assert.deepEqual(malformedNestedResult.diagnostics, [
  {
    source: "active",
    table: "ports",
    issue: "malformed-table",
  },
]);

const unexpectedTableResult = compareStructuralConfig({
  checkedIn: config,
  active: { ...activeFixture, notAReplitTable: true },
});
assert.equal(unexpectedTableResult.ok, false);
assert.deepEqual(unexpectedTableResult.diagnostics, [
  {
    source: "active",
    table: "notAReplitTable",
    issue: "unexpected-table",
  },
]);

const multipleUnexpectedTableResult = compareStructuralConfig({
  checkedIn: config,
  active: {
    ...activeFixture,
    zetaTable: true,
    alphaTable: true,
    middleTable: true,
  },
});
assert.equal(multipleUnexpectedTableResult.ok, false);
assert.deepEqual(multipleUnexpectedTableResult.diagnostics, [
  {
    source: "active",
    table: "alphaTable",
    issue: "unexpected-table",
  },
  {
    source: "active",
    table: "middleTable",
    issue: "unexpected-table",
  },
  {
    source: "active",
    table: "zetaTable",
    issue: "unexpected-table",
  },
]);

const longUnknownTable = "unknown".repeat(40);
const boundedUnknownTableResult = compareStructuralConfig({
  checkedIn: config,
  active: { ...activeFixture, [longUnknownTable]: true },
});
assert.equal(boundedUnknownTableResult.ok, false);
assert.equal(boundedUnknownTableResult.diagnostics.length, 1);
assert.equal(boundedUnknownTableResult.diagnostics[0].table.length, 128);
assert.equal(boundedUnknownTableResult.diagnostics[0].issue, "unexpected-table");

const checkedInUnexpectedTableResult = compareStructuralConfig({
  checkedIn: { ...config, newlyAddedTable: { enabled: true } },
  active: activeFixture,
});
assert.equal(checkedInUnexpectedTableResult.ok, false);
assert.deepEqual(checkedInUnexpectedTableResult.diagnostics, [
  {
    source: "checked-in",
    table: "newlyAddedTable",
    issue: "unexpected-table",
  },
]);

const secretBearingSnapshot = {
  ...activeFixture,
  userenv: { ADMIN_PASSWORD: "must-not-appear" },
};
const secretResult = compareStructuralConfig({
  checkedIn: config,
  active: secretBearingSnapshot,
});
assert.equal(secretResult.ok, false);
assert.deepEqual(secretResult.diagnostics, [
  {
    source: "active",
    table: "userenv",
    issue: "environment-bearing-table",
  },
]);
assert(!JSON.stringify(secretResult).includes("must-not-appear"));

assert.deepEqual(STRUCTURAL_TABLES, [
  "modules",
  "deployment",
  "workflows",
  "agent",
  "postMerge",
  "ports",
  "nix",
]);
assert(
  !readFileSync(resolve(ROOT, "scripts/lib/replit-config-parity.mjs"), "utf8").includes(
    "/run/replit/env",
  ),
  "parity source must not read environment metadata",
);

console.log("Replit configuration and parity contracts OK.");