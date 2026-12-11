// Private fixtures for bounded historical proof retention. Proof trees are
// synthetic but use the original supervisor's document shape and modes.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  utimesSync, writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { CANONICAL_ATTEMPT_ROOT, pruneRetainedProofs, RETENTION_DEFAULTS } from "../lib/proof-retention.mjs";
import { ATTEMPT_ROOT } from "../lib/validation-attempts.mjs";
import { proofDirectory } from "../lib/worker-proof.mjs";

const HOUR = 60 * 60 * 1000;
const OLD = RETENTION_DEFAULTS.minAgeMs + 2 * HOUR;
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const bootId = () => readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
const ticksOf = (pid) => {
  const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
  return raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/)[19];
};
function unusedPid(start = 4_000_000) {
  let pid = start;
  while (existsSync(`/proc/${pid}`)) pid += 1;
  return pid;
}

function age(path, ms) {
  const when = new Date(Date.now() - ms);
  const entry = lstatSync(path);
  if (entry.isDirectory()) for (const name of readdirSync(path)) age(join(path, name), ms);
  utimesSync(path, when, when);
}

function identity(overrides = {}) {
  const pid = unusedPid();
  return { version: 1, proofVersion: 1, pid, startTicks: "1", ownerPid: pid + 1,
    ownerStartTicks: "1", leaseFile: null, leaseToken: null,
    pidNamespace: "pid:[fixture]", mountNamespace: "mnt:[fixture]",
    bootId: "prior-boot-fixture", ...overrides };
}

function publishProof(directory, state, { reaped = true, reapedOverrides = {} } = {}) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(join(directory, "state.json"), JSON.stringify(state), { mode: 0o600 });
  writeFileSync(join(directory, "state.json.go"), "", { mode: 0o600 });
  if (reaped) {
    writeFileSync(join(directory, "reaped.json"),
      JSON.stringify({ ...state, phase: "reaped", ...reapedOverrides }), { mode: 0o600 });
  }
}

function finished(overrides = {}) {
  return { ...identity(overrides), phase: "finished", code: 0, reaped: true, ...overrides };
}

function makeLeaseProof(lockFile, token, options = {}) {
  const directory = proofDirectory(lockFile, token);
  mkdirSync(`${lockFile}.workers`, { recursive: true, mode: 0o700 });
  const state = options.state ?? finished({ leaseFile: lockFile, leaseToken: token, ...options.identity });
  publishProof(directory, state, options);
  for (const child of options.children ?? []) {
    const nestedDirectory = child.outside ?? join(directory, "nested", child.name);
    const nestedState = child.state ?? finished();
    publishProof(nestedDirectory, nestedState, child);
    const enrollments = join(directory, "state.json.children");
    mkdirSync(enrollments, { recursive: true, mode: 0o700 });
    const { phase, code, reaped, ...record } = nestedState;
    void phase; void code; void reaped;
    writeFileSync(join(enrollments, `${record.ownerPid}-${child.name}.json${child.partial ? ".tmp" : ""}`),
      JSON.stringify({ ...record, state: join(nestedDirectory, "state.json") }), { mode: 0o600 });
  }
  for (const [name, content] of Object.entries(options.extraFiles ?? {})) {
    writeFileSync(join(directory, name), content, { mode: 0o600 });
  }
  age(directory, options.ageMs ?? OLD);
  return directory;
}

function snapshot(path) {
  const result = {};
  (function visit(current, relative) {
    for (const name of readdirSync(current).sort()) {
      const child = join(current, name), key = `${relative}/${name}`;
      if (lstatSync(child).isDirectory()) { result[key] = "dir"; visit(child, key); }
      else result[key] = readFileSync(child, "utf8");
    }
  })(path, "");
  return JSON.stringify(result);
}

export async function runProofRetentionTests({ test, assert, testRoot, findExecutable }) {
  const fixtureDirectory = (label) => {
    const directory = mkdtempSync(join(testRoot, `proof-retention-${label}-`));
    return { directory, lockFile: join(directory, "serial-retention.lock") };
  };

  await test("proof retention prunes old finalized proofs beyond the newest retained window", async () => {
    const { lockFile } = fixtureDirectory("window");
    const total = RETENTION_DEFAULTS.keepNewest + 6;
    const directories = [];
    for (let index = 0; index < total; index += 1) {
      const sameBoot = index % 2 === 0;
      directories.push(makeLeaseProof(lockFile, `window-${index}`, {
        identity: sameBoot ? { bootId: bootId() } : {},
        children: index % 3 === 0 ? [{ name: `validation-owned-${index}` }] : [],
        // Older index => older proof; the newest window must survive.
        ageMs: OLD + (total - index) * HOUR,
      }));
    }
    const isolated = { attemptRoots: [join(lockFile, "..", "validation-attempts")] };
    const outcome = pruneRetainedProofs(lockFile, isolated);
    assert(outcome.pruned.length === 6, `expected 6 pruned proofs: ${JSON.stringify(outcome)}`);
    for (const [index, directory] of directories.entries()) {
      assert(existsSync(directory) === index >= 6, `retention window wrong at proof ${index}`);
    }
    assert(readdirSync(`${lockFile}.workers.pruning`).length === 0, "pruned proofs remain staged");
    const summary = JSON.parse(readFileSync(`${lockFile}.retention.json`, "utf8"));
    assert(summary.prunedCount === 6 && (lstatSync(`${lockFile}.retention.json`).mode & 0o077) === 0,
      "retention summary was not published privately");
    const repeated = pruneRetainedProofs(lockFile, isolated);
    assert(repeated.pruned.length === 0, "a second pass pruned inside the retained window");
  });

  await test("proof retention never deletes uncertain, unfinished, current or referenced evidence", async () => {
    const { directory, lockFile } = fixtureDirectory("preserve");
    const live = { bootId: bootId(), pid: process.pid, startTicks: ticksOf(process.pid) };
    const preserved = {
      running: makeLeaseProof(lockFile, "running", {
        state: { ...identity({ leaseFile: lockFile, leaseToken: "running" }), phase: "running", code: null },
        reaped: false }),
      missingReaped: makeLeaseProof(lockFile, "missing-reaped", { reaped: false }),
      mismatchedReaped: makeLeaseProof(lockFile, "mismatched", { reapedOverrides: { code: 9 } }),
      uncertainPhase: makeLeaseProof(lockFile, "uncertain", {
        state: { ...identity({ leaseFile: lockFile, leaseToken: "uncertain" }), phase: "uncertain",
          code: 1, reaped: true } }),
      liveWorker: makeLeaseProof(lockFile, "live-worker", { identity: live }),
      partialPublication: makeLeaseProof(lockFile, "partial", { extraFiles: { "reaped.json.tmp": "{}" } }),
      nestedUnfinished: makeLeaseProof(lockFile, "nested-unfinished", { children: [{ name: "child",
        state: { ...identity(), phase: "cleaning", code: 0 }, reaped: false }] }),
      nestedOutside: makeLeaseProof(lockFile, "nested-outside", { children: [{ name: "outside",
        outside: join(directory, "elsewhere", "proof") }] }),
      nestedPartial: makeLeaseProof(lockFile, "nested-partial", { children: [{ name: "pending", partial: true }] }),
      current: makeLeaseProof(lockFile, "current-token"),
      attempt: makeLeaseProof(lockFile, "attempt-owner"),
      siblingNested: makeLeaseProof(lockFile, "sibling-nested"),
      recent: makeLeaseProof(lockFile, "recent", { ageMs: 0 }),
      wrongToken: makeLeaseProof(lockFile, "wrong-token", {
        state: finished({ leaseFile: lockFile, leaseToken: "another-token" }) }),
      otherLease: makeLeaseProof(lockFile, "other-lease", {
        state: finished({ leaseFile: join(directory, "other.lock"), leaseToken: "other-lease" }) }),
    };
    const control = makeLeaseProof(lockFile, "finalized-control", { children: [{ name: "done" }] });
    // Current lease on this resource.
    writeFileSync(lockFile, `${process.pid}\n${Date.now()}\n1\n\ncurrent-token\n\n\n@reserved-v1\nretention\n`,
      { mode: 0o600 });
    // A sibling resource's current lease enrolled a nested caller into this tree.
    const sibling = join(directory, "serial-sibling.lock");
    const siblingProof = proofDirectory(sibling, "sibling-current");
    publishProof(siblingProof, { ...identity({ leaseFile: sibling, leaseToken: "sibling-current" }),
      phase: "running", code: null }, { reaped: false });
    mkdirSync(join(siblingProof, "state.json.children"), { mode: 0o700 });
    writeFileSync(join(siblingProof, "state.json.children", "1-enrolled.json"),
      JSON.stringify({ state: join(preserved.siblingNested, "state.json") }), { mode: 0o600 });
    writeFileSync(sibling, `${process.pid}\n${Date.now()}\n1\n\nsibling-current\n\n\n@reserved-v1\nsibling\n`,
      { mode: 0o600 });
    // A retained validation attempt references a proof for resume decisions.
    const attempt = join(directory, "validation-attempts", "3f033dac-d7b6-464b-b32a-f02bcaaed9be");
    mkdirSync(attempt, { recursive: true, mode: 0o700 });
    writeFileSync(join(attempt, "start.json"), JSON.stringify({
      owner: { state: join(preserved.attempt, "state.json") } }), { mode: 0o600 });

    const before = Object.fromEntries(Object.entries(preserved).map(([key, path]) => [key, snapshot(path)]));
    const outcome = pruneRetainedProofs(lockFile,
      { keepNewest: 0, attemptRoots: [join(directory, "validation-attempts")] });
    assert(JSON.stringify(outcome.pruned) === JSON.stringify([control.split("/").pop()]),
      `only the finalized control may be pruned: ${JSON.stringify(outcome)}`);
    assert(!existsSync(control), "finalized control proof was retained");
    for (const [key, path] of Object.entries(preserved)) {
      assert(existsSync(path) && snapshot(path) === before[key], `${key} evidence changed or was deleted`);
    }
    assert(outcome.preserved.referenced === 3 && outcome.preserved.uncertain >= 10,
      `reference classes were not reported: ${JSON.stringify(outcome)}`);
  });

  await test("proof retention is suspended by owner recovery and unreadable references", async () => {
    const { directory, lockFile } = fixtureDirectory("suspended");
    const proofs = [makeLeaseProof(lockFile, "a"), makeLeaseProof(lockFile, "b")];
    writeFileSync(`${lockFile}.owner-recovery`, "{}", { mode: 0o600 });
    const scoped = { keepNewest: 0, attemptRoots: [join(directory, "validation-attempts")] };
    let outcome = pruneRetainedProofs(lockFile, scoped);
    assert(outcome.skipped === "owner recovery present" && proofs.every(existsSync),
      `owner recovery inhibition did not suspend retention: ${JSON.stringify(outcome)}`);
    const attempt = join(directory, "validation-attempts", "5a9ba85a-76e0-44ea-b265-9bfc24052042");
    mkdirSync(attempt, { recursive: true, mode: 0o700 });
    writeFileSync(join(attempt, "start.json"), "{not json", { mode: 0o600 });
    spawnSync("rm", ["-f", `${lockFile}.owner-recovery`]);
    outcome = pruneRetainedProofs(lockFile, scoped);
    assert(outcome.skipped?.startsWith("reference set unavailable") && proofs.every(existsSync),
      `unreadable attempt references did not fail closed: ${JSON.stringify(outcome)}`);
  });

  await test("guarded release prunes historical proofs and still returns its exact receipt", async () => {
    assert(CANONICAL_ATTEMPT_ROOT === ATTEMPT_ROOT, "retention scans a different attempt root than attempts use");
    // Workspace-shaped fixture: the lease lives in a custom directory outside
    // .local while retained attempts live in the canonical workspace root.
    const { directory: workspace } = fixtureDirectory("release");
    const lockFile = join(workspace, "custom-locks", "lease");
    mkdirSync(dirname(lockFile), { mode: 0o700 });
    const historical = [];
    for (let index = 0; index < RETENTION_DEFAULTS.keepNewest + 3; index += 1) {
      historical.push(makeLeaseProof(lockFile, `released-${index}`,
        { ageMs: OLD + (RETENTION_DEFAULTS.keepNewest + 3 - index) * HOUR }));
    }
    const uncertain = makeLeaseProof(lockFile, "uncertain-old", { reaped: false, ageMs: OLD + 900 * HOUR });
    const attempt = join(workspace, ".local", "validation-attempts", "66fc4cee-44c4-45a2-8a63-a19ee06d6294");
    mkdirSync(attempt, { recursive: true, mode: 0o700 });
    writeFileSync(join(attempt, "start.json"), JSON.stringify({
      owner: { state: join(historical[0], "state.json") } }), { mode: 0o600 });
    writeFileSync(join(attempt, "worker-0.binding.json"), JSON.stringify({
      state: join(historical[1], "nested", "validation-owned-step", "state.json") }), { mode: 0o600 });
    const critical = (operation) => spawnSync(findExecutable("flock"), ["--exclusive",
      join(workspace, "guard"), process.execPath, resolve("scripts/serial-lock-critical.mjs"), lockFile,
      "retention", "1", String(process.pid), "", "10000", "10000", operation, "release-token"],
    { encoding: "utf8", cwd: workspace });
    const acquired = critical("acquire");
    assert(acquired.status === 0, `fixture acquire failed: ${acquired.stderr}`);
    const released = critical("release");
    assert(released.status === 0, `fixture release failed: ${released.stderr}`);
    const receipt = JSON.parse(released.stdout);
    assert(receipt.operation === "released" && receipt.token === "release-token",
      `release receipt changed: ${released.stdout}`);
    assert(existsSync(historical[0]) && existsSync(historical[1]),
      "release pruned proofs referenced by retained attempts in the canonical root");
    assert(!existsSync(historical[2]) && historical.slice(3).every(existsSync),
      "release did not apply the retention window to the unreferenced control");
    assert(existsSync(uncertain), "release pruned uncertain evidence");
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { createFixtureProofRoot } = await import("./fixture-proof-lifetime.mjs");
  const testRoot = createFixtureProofRoot("proof-retention-");
  let failed = 0;
  const test = async (name, callback) => {
    try { await callback(); console.log(`PASS: ${name}`); }
    catch (error) { failed += 1; console.error(`FAIL: ${name} — ${error.message}`); }
  };
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const findExecutable = (name) => spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
  await runProofRetentionTests({ test, assert, testRoot, findExecutable });
  process.exit(failed ? 1 : 0);
}
