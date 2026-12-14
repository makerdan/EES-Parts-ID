#!/usr/bin/env node
import "./private-fixture-root.mjs";
/** Disposable maintenance fixtures. No live reservation or native task mutation. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync,
  readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CONTRACT_FILES, sha256 } from "../lib/task-admission.mjs";

const selectedPin = "359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14";
const packagePin = "fbabc043ffa91c5c03a5d6b8fbf7f8c533d1f1ec6293f0eba53c5540ebd1fc59";
const root = resolve(".");
function exerciseHistoricalContract(oldPin) {
const history = `.agents/history/failure-gate/${oldPin}`;
const canonical = ".agents/skills/failure-gate-unified";
const fourFileHistory = oldPin === "3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a" ||
  oldPin === "aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d" ||
  oldPin === "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93";
const legacyCanonical = fourFileHistory || oldPin === "cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135"
  ? canonical : ".agents/skills/failure-gate";
const legacyPaths = CONTRACT_FILES.failureGate.filter((path) =>
  fourFileHistory || !path.endsWith("/resumable-validation.md")).map((path) =>
  path.replace(`${canonical}/`, `${legacyCanonical}/`));
const selected = canonical;
const fixture = mkdtempSync(join(tmpdir(), "task-admission-history-"));
const sentinel = join(fixture, "workload-dispatched");
const registry = join(fixture, "docs/validation/admission-contracts.json");
const payload = [
  "SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
  "README.md", "REVISION-NOTES.md", "PACKAGE-MANIFEST.json",
  ...(fourFileHistory ? ["references/resumable-validation.md"] : []),
];
const files = [
  "scripts/task-admission.mjs", "scripts/lib/task-admission.mjs",
  "scripts/lib/tier-lock-check.mjs", "scripts/lib/failure-baseline.mjs",
  "scripts/check-failure-gate.mjs", "scripts/check-regression-guard.mjs",
  "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs",
  "scripts/validation-steps.mjs", "scripts/run-locked-tier.mjs",
  "scripts/owned-command.mjs", "scripts/owned-worker.py",
  "scripts/lib/owned-worker.mjs", "scripts/lib/worker-proof.mjs",
  "scripts/lib/recovery-evidence.mjs",
  "scripts/lib/lease-recovery.mjs", "scripts/lib/proof-retention.mjs", "scripts/lib/serial-lock-owner-recovery.mjs",
  "scripts/lib/validation-attempts.mjs", "scripts/lib/validation-files.cjs",
  "scripts/validation-file-bootstrap.cjs",
  "docs/validation/admission-contracts.json", "docs/validation/failure-baseline.json",
  ...CONTRACT_FILES.regressionGuard, ...payload.map((name) => `${history}/${name}`),
];
const draft = `# Historical enforcement fixture
**Draft status:** UNADMITTED_NATIVE_DRAFT
## What & Why
Preserve an older sealed plan across a prospective contract update.
## Steps
1. Assert exact identity, tier, contracts and immutable history after update.
## Pre-existing failures to ignore
None known at plan time. Treat every failure as a potential regression.
## Validation
**Command:** \`test-standard\`
**Why:** Standard includes the actual admission CLI and resolver regression cases.
**Coverage evidence:** scripts/validation-steps.mjs; scripts/run-locked-tier.mjs.
**Do not escalate:** Use the original bound standard tier.
## Validation tier
standard
## Regression Guard
**Covers:** A new current contract must not strand an original valid seal.
**Test location:** scripts/test/task-admission-history.test.mjs
**What it checks:** CLI and resolver retain identity, tier and immutable records after pin advancement.
`;
function copy(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}
function cli(args, context = {}) {
  return spawnSync(process.execPath, ["scripts/task-admission.mjs", ...args], {
    cwd: fixture, encoding: "utf8", timeout: 45_000,
    env: {
      ...process.env, TASK_PLAN_FILE: "", TASK_LOCAL_ID: "", TASK_PLAN_REVISION: "",
      PATH: `${join(fixture, "bin")}:${process.env.PATH}`, ...context,
    },
  });
}
function ok(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim().split("\n").at(-1));
}
function tree(path) {
  return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => [entry.name, entry.isDirectory()
      ? tree(join(path, entry.name)) : readFileSync(join(path, entry.name), "utf8")]);
}
function state() {
  const authority = join(fixture, ".local/failure-gate");
  return {
    claims: tree(join(authority, "claims")),
    tasks: tree(join(authority, "tasks")),
    contracts: tree(join(authority, "contracts")),
    transports: readdirSync(authority).filter((name) => name.startsWith("completion-context"))
      .sort().map((name) => [name, readFileSync(join(authority, name), "utf8")]),
    plans: tree(join(fixture, ".local/tasks")),
  };
}
function rejects(args, context, pattern) {
  const before = state();
  const result = cli(args, context);
  assert.equal(result.status, 2, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, pattern);
  assert.deepEqual(state(), before, "denial must preserve authority and plans");
  assert.equal(existsSync(sentinel), false, "denial must precede workload dispatch");
}
try {
  for (const file of files) copy(join(root, file), join(fixture, file));
  for (const name of payload) copy(join(root, history, name), join(fixture, legacyCanonical, name));
  // Provision real pre-rename records using the original canonical path encoding,
  // then upgrade the runtime in a fresh process; never rewrite fixture seals.
  const modulePath = join(fixture, "scripts/lib/task-admission.mjs");
  const currentModule = readFileSync(modulePath, "utf8");
  let legacyModule = fourFileHistory ? currentModule : currentModule.replace(
    '    ".agents/skills/failure-gate-unified/references/resumable-validation.md",\n', "");
  for (let index = 0; index < legacyPaths.length; index++) {
    legacyModule = legacyModule.replace(
      JSON.stringify(CONTRACT_FILES.failureGate[index]), JSON.stringify(legacyPaths[index]));
  }
  legacyModule = legacyModule.replaceAll(`${canonical}/`, `${legacyCanonical}/`);
  // Historical revisions predate manifest enforcement; simulate their original
  // current-contract check, not the new revision's manifest requirements.
  legacyModule = legacyModule.replace(
    /  const manifest = JSON.parse[\s\S]*?  for \(const \[name, paths\]/,
    "  for (const [name, paths]");
  writeFileSync(modulePath, legacyModule);
  mkdirSync(join(fixture, ".local/tasks"), { recursive: true });
  mkdirSync(join(fixture, "bin"));
  const pnpm = spawnSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" });
  assert.equal(pnpm.status, 0);
  writeFileSync(join(fixture, "bin/pnpm"), `#!/bin/sh
if [ "$1" = "--version" ]; then exec ${JSON.stringify(pnpm.stdout.trim())} "$@"; fi
printf '%s\\n' "$*" > ${JSON.stringify(sentinel)}
exit 0
`);
  chmodSync(join(fixture, "bin/pnpm"), 0o755);
  const policy = JSON.parse(readFileSync(registry, "utf8"));
  policy.failureGate = oldPin;
  writeFileSync(registry, JSON.stringify(policy));
  writeFileSync(join(fixture, ".local/tasks/old-draft.md"), draft);
  const old = ok(cli(["provision", ".local/tasks/old-draft.md", "--key", "old"]));
  writeFileSync(join(fixture, ".local/tasks/interrupted.md"), draft.replace("## Steps", "## Missing Steps"));
  assert.equal(cli(["provision", ".local/tasks/interrupted.md", "--key", "interrupted"]).status, 2);
  const interruptedClaim = JSON.parse(readFileSync(join(fixture, ".local/failure-gate/claims", `${sha256("interrupted")}.json`)));
  const context = { TASK_LOCAL_ID: old.id, TASK_PLAN_REVISION: "1" };
  const sealed = readFileSync(join(fixture, old.planPath), "utf8");
  const beforeCutover = state();
  const selectedManifest = JSON.parse(readFileSync(join(root, selected, "PACKAGE-MANIFEST.json")));
  assert.equal(selectedManifest.normativeContractSha256, packagePin);
  for (const entry of selectedManifest.files) {
    const bytes = readFileSync(join(root, selected, entry.path));
    assert.equal(bytes.length, entry.bytes);
    assert.equal(sha256(bytes), entry.sha256, entry.path);
  }
  for (const name of payload) copy(join(root, selected, name), join(fixture, canonical, name));
  copy(join(root, selected, "references/resumable-validation.md"),
    join(fixture, canonical, "references/resumable-validation.md"));
  if (legacyCanonical !== canonical) rmSync(join(fixture, legacyCanonical), { recursive: true });
  writeFileSync(modulePath, currentModule);
  policy.failureGate = selectedPin;
  writeFileSync(registry, JSON.stringify(policy));
  // Test actual supported fresh-process CLI and exported resolver after update.
  const checked = ok(cli(["check", old.planPath], context));
  assert.equal(checked.contracts.failureGate, oldPin);
  assert.equal(checked.boundTier, "standard");
  assert.equal(checked.nativeAuthorizationObservation, "NOT_OBSERVED");
  const resolveOld = (env = context) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import {resolveTaskCompletionSelection,assertTierLock} from "./scripts/lib/tier-lock-check.mjs";
    const selected=resolveTaskCompletionSelection(${JSON.stringify(old.planPath)});
    assert.equal(selected.ok,true,selected.error);
    assert.deepEqual(selected.commandIds,["test-standard"]);
    assert.equal(assertTierLock({planFile:${JSON.stringify(old.planPath)},requestedTier:"heavy"}).ok,false);
  `], { cwd: fixture, encoding: "utf8", timeout: 10_000, env: { ...process.env, ...env } });
  const resolved = resolveOld();
  assert.equal(resolved.status, 0, resolved.stderr);
  assert.deepEqual(state(), beforeCutover, "pin advancement alone must not rewrite a historical record");
  rejects(["check", old.planPath], { ...context, TASK_PLAN_REVISION: "2" }, /TASK_LOCAL_ID/);
  const retry = ok(cli(["provision", ".local/tasks/old-draft.md", "--key", "old"]));
  assert.equal(retry.id, old.id);
  assert.equal(retry.revision, 1);
  assert.equal(ok(cli(["check", old.planPath], context)).contracts.failureGate, oldPin);
  assert.deepEqual(state(), beforeCutover);

  const snapshot = join(fixture, ".local/failure-gate/contracts", oldPin, legacyPaths[1]);
  assert.equal(existsSync(join(fixture, ".local/failure-gate/contracts", oldPin,
    CONTRACT_FILES.failureGate.at(-1))), fourFileHistory, "old snapshots must retain their original reference inventory");
  if (legacyCanonical !== canonical) {
    assert.equal(existsSync(join(fixture, ".local/failure-gate/contracts", oldPin,
      CONTRACT_FILES.failureGate[1])), false, "old snapshots must not migrate to new paths");
  }
  const saved = readFileSync(snapshot);
  rmSync(snapshot);
  for (const operation of ["check", "completion", "focused"]) {
    rejects([operation, old.planPath], context, /Missing contract snapshot/);
  }
  const denied = resolveOld();
  assert.notEqual(denied.status, 0, "exported resolver must deny missing historical snapshot");
  ok(cli(["provision", ".local/tasks/old-draft.md", "--key", "old"]));
  assert.deepEqual(readFileSync(snapshot), saved, "supported original-key retry repairs exact bytes");
  assert.deepEqual(state(), beforeCutover);
  writeFileSync(snapshot, Buffer.concat([saved, Buffer.from("\nCorrupt fixture snapshot\n")]));
  rejects(["focused", old.planPath, "--", "--runTestsByPath", "fixture.test.ts"], context, /snapshot differs/);
  rejects(["provision", ".local/tasks/old-draft.md", "--key", "old"], {}, /snapshot differs/);
  writeFileSync(snapshot, saved);
  const originalPolicy = readFileSync(registry);
  for (const mappings of [{}, { [oldPin]: { handler: "unsupported" } }]) {
    writeFileSync(registry, JSON.stringify({ ...policy, historicalFailureGates: mappings }));
    rejects(["check", old.planPath], context, /Unsupported historical/);
  }
  writeFileSync(registry, originalPolicy);
  writeFileSync(registry, JSON.stringify({ ...policy, historicalFailureGates: {
    ...policy.historicalFailureGates,
    [oldPin]: { handler: "unified-local-v1", canonicalPrefix: "../invalid/" },
  } }));
  rejects(["focused", old.planPath], context, /Unsupported historical.*path encoding/);
  writeFileSync(registry, originalPolicy);
  const source = join(fixture, history, "references/gate-maintenance.md");
  const sourceBytes = readFileSync(source);
  writeFileSync(source, Buffer.concat([sourceBytes, Buffer.from("\nSource drift\n")]));
  rejects(["check", old.planPath], context, /historical source differs/);
  const candidate = join(fixture, ".local/tasks/amend.md");
  writeFileSync(candidate, sealed);
  rejects(["amend", old.planPath, "--candidate", candidate, "--reason", "Invalid snapshot cannot authorize migration"], context, /historical source differs/);
  writeFileSync(source, sourceBytes);

  // Current canonical spelling round-trips too; it must not require the old label.
  const newDraft = draft.replace("**Do not escalate:**", "**Do not switch tiers:**");
  writeFileSync(join(fixture, ".local/tasks/new-draft.md"), newDraft);
  const current = ok(cli(["provision", ".local/tasks/new-draft.md", "--key", "current"]));
  assert.notEqual(current.id, old.id);
  const currentContext = { TASK_LOCAL_ID: current.id, TASK_PLAN_REVISION: "1" };
  assert.equal(ok(cli(["check", current.planPath], currentContext)).contracts.failureGate, selectedPin);
  assert.equal(existsSync(join(fixture, ".local/failure-gate/contracts", selectedPin,
    CONTRACT_FILES.failureGate.at(-1))), true, "new snapshots must cover the optional normative reference");
  writeFileSync(join(fixture, ".local/tasks/interrupted.md"), draft);
  const recovered = ok(cli(["provision", ".local/tasks/interrupted.md", "--key", "interrupted"]));
  assert.equal(recovered.id, interruptedClaim.id);
  assert.equal(ok(cli(["check", recovered.planPath], {
    TASK_LOCAL_ID: recovered.id, TASK_PLAN_REVISION: "1",
  })).contracts.failureGate, oldPin, "unsealed consumed reservations retain their original contract");
  const currentSnapshot = join(fixture, ".local/failure-gate/contracts", selectedPin, CONTRACT_FILES.failureGate[0]);
  const currentBytes = readFileSync(currentSnapshot);
  rmSync(currentSnapshot);
  rejects(["check", current.planPath], currentContext, /Missing contract snapshot/);
  ok(cli(["provision", ".local/tasks/new-draft.md", "--key", "current"]));
  assert.deepEqual(readFileSync(currentSnapshot), currentBytes);
  ok(cli(["completion", old.planPath, "--resume", "22222222-2222-4222-8222-222222222222"], context));
  const consume = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import {claimCompletionHandoff, finishCompletionHandoff} from "./scripts/lib/task-admission.mjs";
    const locked = { SERIAL_LOCK_HELD_RESOURCES: "validation" };
    assert.throws(()=>claimCompletionHandoff("heavy", locked), /not bound to this task/);
    const transported = claimCompletionHandoff("standard", locked);
    assert.equal(transported.env.TASK_LOCAL_ID,${JSON.stringify(old.id)});
    assert.equal(transported.env.VALIDATION_RESUME_ATTEMPT,"22222222-2222-4222-8222-222222222222");
    assert.throws(()=>claimCompletionHandoff("standard", locked), /Duplicate start/);
    finishCompletionHandoff(transported.claim, "PASSED");
  `], { cwd: fixture, encoding: "utf8", timeout: 10_000, env: { ...process.env, TASK_TIER_RUN_PID: "", TASK_HANDOFF_CLAIM: "" } });
  assert.equal(consume.status, 0, consume.stderr);
  // Exercise guarded dispatch to an owned fixture sentinel, not a claimed
  // product workload PASS. The root standard run supplies real workload evidence.
  ok(cli(["focused", old.planPath, "--", "--runTestsByPath", "fixture.test.ts"], context));
  assert.match(readFileSync(sentinel, "utf8"), /--runTestsByPath fixture\.test\.ts/);
  rmSync(sentinel);
  const firstRevision = join(fixture, ".local/failure-gate/tasks", old.id, "revisions/1.json");
  const firstBytes = readFileSync(firstRevision);
  writeFileSync(candidate, sealed.replace("# Historical enforcement fixture", "# Explicitly amended fixture"));
  const amended = ok(cli(["amend", old.planPath, "--candidate", candidate, "--reason", "Explicit fixture transition to selected current contract"]));
  assert.equal(amended.id, old.id);
  assert.equal(amended.revision, 2);
  assert.deepEqual(readFileSync(firstRevision), firstBytes);
  rejects(["check", old.planPath], context, /TASK_LOCAL_ID/);
  const amendedContext = { ...context, TASK_PLAN_REVISION: "2" };
  assert.equal(ok(cli(["check", old.planPath], amendedContext)).contracts.failureGate, selectedPin);
  const normative = join(fixture, canonical, "references/resumable-validation.md");
  writeFileSync(normative, readFileSync(normative, "utf8") + "\nCurrent reference drift\n");
  rejects(["check", old.planPath], amendedContext, /contract differs|fingerprint mismatch/);
  console.log(`PASS historical contract ${oldPin}: rename, CLI/resolver, unchanged seals, original snapshot paths, recovery/denial, unknown versions, guarded dispatch, explicit amendment and current reference drift`);
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
}
for (const pin of [
  "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93",
  "3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a",
  "aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d",
  "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93",
  "cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135",
  "018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687",
  "16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a",
]) exerciseHistoricalContract(pin);
