/**
 * Current-contract local admission. Immutable reservations and revision records
 * are retained under .local/failure-gate; native references are retry keys only.
 * This is cooperative local enforcement, not native approval authentication.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, writeSync,
} from "node:fs";
import { join, resolve } from "node:path";

export const ADMISSION_ROOT = resolve(".local/failure-gate");
export const COMPLETION_CONTEXT = join(ADMISSION_ROOT, "completion-context.json");
export const COMPLETION_CLAIM = join(ADMISSION_ROOT, "completion-context.claim.json");
export const COMPLETION_RESULT = join(ADMISSION_ROOT, "completion-context.result.json");
export const COMPLETION_HISTORY = join(ADMISSION_ROOT, "completion-history");
export const CONTRACT_FILES = {
  failureGate: [
    ".agents/skills/failure-gate-unified/SKILL.md",
    ".agents/skills/failure-gate-unified/references/gate-maintenance.md",
    ".agents/skills/failure-gate-unified/references/planning-and-publication.md",
    ".agents/skills/failure-gate-unified/references/resumable-validation.md",
  ],
  regressionGuard: [
    ".agents/skills/regression-guard/SKILL.md",
    ".agents/skills/regression-guard/reference/enforcement-contract.md",
    ".agents/skills/regression-guard/reference/delivery-handoff.md",
  ],
};
export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
export const admissionId = (content) =>
  content.match(/^<!-- failure-gate-id: ([0-9a-f-]{36}) -->$/m)?.[1] ?? null;

export function currentContracts() {
  const pin = JSON.parse(readFileSync("docs/validation/admission-contracts.json", "utf8"));
  const manifest = JSON.parse(readFileSync(".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json", "utf8"));
  const prefix = ".agents/skills/failure-gate-unified/";
  const declared = manifest.normativeFiles.slice().sort();
  if (JSON.stringify(declared.map((path) => prefix + path)) !==
      JSON.stringify(CONTRACT_FILES.failureGate.slice().sort())) {
    throw new Error("failureGate normative manifest differs from the adopted full-package file list");
  }
  const packageHash = sha256(declared.map((path) =>
    `${path}\0${sha256(readFileSync(prefix + path))}\n`).join(""));
  if (packageHash !== manifest.normativeContractSha256) {
    throw new Error("failureGate normative manifest fingerprint mismatch");
  }
  for (const [name, paths] of Object.entries(CONTRACT_FILES)) {
    const actual = sha256(paths.map((path) => `${path}\0${sha256(readFileSync(path))}\n`).join(""));
    if (pin[name] !== actual) throw new Error(`${name} contract differs from the adopted full-package pin`);
  }
  // Compatibility mappings are policy, not extra pins in historical seals.
  return Object.fromEntries(Object.keys(CONTRACT_FILES).map((name) => [name, pin[name]]));
}

/**
 * One handler covers the explicitly reviewed Unified revisions. Their only
 * differences include repository tier-selection guidance, standing recovery
 * and an optional resumable definition, not ordinary plan syntax. Installation does not
 * activate its per-file reuse rules. Unknown revisions never inherit compatibility.
 */
export function contractSources(contracts) {
  const current = currentContracts();
  const policy = JSON.parse(readFileSync("docs/validation/admission-contracts.json", "utf8"));
  if (!contracts || Object.keys(contracts).sort().join() !== Object.keys(current).sort().join()) {
    throw new Error("Unsupported sealed contract mapping; preserve records and use supported maintenance");
  }
  return Object.fromEntries(Object.entries(CONTRACT_FILES).map(([name, currentPaths]) => {
    const digest = contracts[name];
    let paths = currentPaths;
    let sources = paths;
    if (digest !== current[name]) {
      if (name !== "failureGate" || !/^[0-9a-f]{64}$/.test(digest) ||
          policy.historicalFailureGates?.[digest]?.handler !== "unified-local-v1") {
        throw new Error(`Unsupported historical ${name} contract; preserve records and use supported maintenance`);
      }
      // Paths are part of both the fingerprint encoding and snapshot identity.
      // The absent prefix preserves pre-rename policy mappings unchanged.
      const prefix = policy.historicalFailureGates[digest].canonicalPrefix ??
        ".agents/skills/failure-gate/";
      if (![".agents/skills/failure-gate/", ".agents/skills/failure-gate-unified/"].includes(prefix)) {
        throw new Error("Unsupported historical failureGate path encoding");
      }
      const historicalPaths = policy.historicalFailureGates[digest].normativeFiles ??
        ["SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md"];
      paths = historicalPaths.map((path) =>
        prefix + path);
      sources = paths.map((path) =>
        join(".agents/history/failure-gate", digest, path.slice(prefix.length)));
    }
    const bytes = sources.map((source) => readFileSync(source));
    const actual = sha256(paths.map((path, index) => `${path}\0${sha256(bytes[index])}\n`).join(""));
    if (actual !== digest) throw new Error(`${name} historical source differs from its sealed contract`);
    return [name, paths.map((path, index) => ({ path, bytes: bytes[index] }))];
  }));
}

function checkSnapshots(contracts, sources, allowMissing) {
  for (const [name, entries] of Object.entries(sources)) {
    for (const { path, bytes } of entries) {
      const snapshot = join(ADMISSION_ROOT, "contracts", contracts[name], path);
      if (allowMissing && !existsSync(snapshot)) continue;
      let saved;
      try { saved = readFileSync(snapshot); }
      catch {
        throw new Error("Missing contract snapshot; use the original provision retry to recover exact bytes");
      }
      if (!saved.equals(bytes)) {
        throw new Error("Contract snapshot differs from pinned source; preserve records and recover the exact snapshot before retry");
      }
    }
  }
}

export function latestRevision(id) {
  const directory = join(ADMISSION_ROOT, "tasks", id, "revisions");
  const names = readdirSync(directory).filter((name) => /^\d+\.json$/.test(name))
    .sort((a, b) => Number.parseInt(a) - Number.parseInt(b));
  if (!names.length) throw new Error(`Task ${id} has no sealed revision`);
  const revisions = names.map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")));
  for (let index = 0; index < revisions.length; index++) {
    const revision = revisions[index];
    if (revision.revision !== index + 1 || revision.id !== id ||
        revision.planHash !== sha256(revision.content) ||
        (index > 0 && revision.previousHash !== sha256(JSON.stringify(revisions[index - 1])))) {
      throw new Error(`Task ${id} has an inconsistent revision history`);
    }
  }
  return revisions.at(-1);
}

function checkPlan(planPath, content, { requireContext = false, recovery = false } = {}) {
  try {
    const id = admissionId(content);
    if (!id) throw new Error("Current admission requires a provisioned failure-gate-id");
    const reservation = JSON.parse(readFileSync(join(ADMISSION_ROOT, "tasks", id, "reservation.json"), "utf8"));
    if (reservation.id !== id || resolve(reservation.planPath) !== resolve(planPath)) {
      throw new Error("Task identity and reserved plan path disagree");
    }
    const revision = latestRevision(id);
    const sources = contractSources(revision.contracts);
    checkSnapshots(revision.contracts, sources, recovery);
    if (revision.content !== content || revision.planHash !== sha256(content)) {
      throw new Error("Plan differs from its sealed revision; use supported amendment or restore");
    }
    // A changed workload must be reassessed, not silently run under an old seal.
    if (revision.workloadHash !== sha256(readFileSync("scripts/validation-steps.mjs"))) {
      throw new Error("Validation workload changed since sealing; use supported amendment");
    }
    if (requireContext && (process.env.TASK_LOCAL_ID !== id ||
        process.env.TASK_PLAN_REVISION !== String(revision.revision))) {
      throw new Error("TASK_LOCAL_ID / TASK_PLAN_REVISION do not match the current sealed revision");
    }
    return {
      ok: true, id, revision: revision.revision, boundTier: revision.tier,
      contracts: revision.contracts, nativeAuthorizationObservation: "NOT_OBSERVED",
    };
  } catch (error) {
    return { ok: false, error: `ADMISSION BLOCKED: ${error.message}` };
  }
}

export function checkAdmission(planPath, content, { requireContext = false } = {}) {
  return checkPlan(planPath, content, { requireContext });
}

// Preparation-only recovery: never used by dispatch/check/completion. Missing
// snapshot bytes may be republished from verified sources; conflicts still deny.
export function checkProvisionRecovery(planPath, content) {
  return checkPlan(planPath, content, { recovery: true });
}

export function isCurrentPlan(content) {
  return Boolean(admissionId(content)) || content.includes("UNADMITTED_NATIVE_DRAFT");
}

export function isReservedPlan(planPath) {
  const claims = join(ADMISSION_ROOT, "claims");
  if (!existsSync(claims)) return false;
  return readdirSync(claims).filter((name) => name.endsWith(".json")).some((name) => {
    const claim = JSON.parse(readFileSync(join(claims, name), "utf8"));
    return resolve(claim.planPath) === resolve(planPath);
  });
}

/*
 * Durable completion handoff for validation services that accept command IDs
 * but no environment map. The platform may start every registered tier, in
 * any order. Decisions therefore depend only on the handoff lifecycle and the
 * sealed binding, never on which tier reached the validation lock first:
 *
 *   pending  — completion-context.json only; the bound tier may claim it.
 *   claimed  — plus completion-context.claim.json (exclusive create under the
 *              validation lock); exactly one run owns the handoff.
 *   finished — plus completion-context.result.json recording that run's outcome.
 *
 * Readers never delete or rename records. Every start while any handoff record
 * exists is either the single bound claim or a non-passing rejection; no start
 * falls back to ad-hoc mode. Only a new completion request archives a finished
 * (or superseded, never-claimed) handoff. No authority is conveyed by the
 * files: the runner rechecks the seal, revision and tier before claiming.
 */
const HANDOFF_TIERS = ["fast", "standard", "standard-plus", "heavy"];
const HANDOFF_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HANDOFF_OUTCOMES = ["PASSED", "FAILED", "INTERRUPTED"];

export class CompletionHandoffRejection extends Error {}
const reject = (message) => { throw new CompletionHandoffRejection(message); };

function readHandoffRecord(path, label) {
  let raw;
  try { raw = readFileSync(path, "utf8"); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    reject(`${label} is unreadable (${error.code ?? "error"}); preserve it, no tier may run until it is reviewed`);
  }
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value;
  } catch {
    return reject(`${label} is corrupt or incomplete; preserve it, no tier may run until it is reviewed`);
  }
}

function publishHandoffRecord(path, value) {
  mkdirSync(ADMISSION_ROOT, { recursive: true });
  const fd = openSync(path, "wx", 0o600);
  try { writeSync(fd, JSON.stringify(value)); fsyncSync(fd); } finally { closeSync(fd); }
}

function processTicks(pid) {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = raw.slice(raw.lastIndexOf(")") + 2).trim().split(/\s+/);
    return fields[0] === "Z" ? null : fields[19];
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ESRCH") return null;
    throw error;
  }
}
function bootId() {
  try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(); } catch { return null; }
}

/** Structural read of the whole lifecycle; any inconsistency fails closed. */
export function readCompletionHandoff() {
  const handoff = readHandoffRecord(COMPLETION_CONTEXT, "Completion handoff");
  const claim = readHandoffRecord(COMPLETION_CLAIM, "Completion handoff claim");
  const result = readHandoffRecord(COMPLETION_RESULT, "Completion handoff result");
  if (!handoff) {
    if (claim || result) {
      reject("Completion handoff claim or result exists without its handoff; archival was interrupted or records were altered — preserve them");
    }
    return null;
  }
  if (handoff.version !== 2) {
    reject("Completion handoff uses the retired one-shot format; preserve it and request owner review before validating");
  }
  if (!HANDOFF_UUID.test(handoff.handoffId ?? "") || !/^[0-9a-f-]{36}$/.test(handoff.id ?? "") ||
      !Number.isSafeInteger(handoff.revision) || handoff.revision < 1 ||
      !HANDOFF_TIERS.includes(handoff.tier) || typeof handoff.planPath !== "string" || !handoff.planPath ||
      (handoff.resume !== undefined && !/^[a-f0-9-]{36}$/.test(handoff.resume))) {
    reject("Completion handoff is malformed or tampered; preserve it, no tier may run until it is reviewed");
  }
  if (claim && (claim.handoffId !== handoff.handoffId || !HANDOFF_UUID.test(claim.runToken ?? "") ||
      claim.tier !== handoff.tier || !Number.isSafeInteger(claim.pid) || typeof claim.ticks !== "string")) {
    reject("Completion handoff claim does not match its handoff; preserve records, no tier may run");
  }
  if (result && (!claim || result.handoffId !== handoff.handoffId || result.runToken !== claim.runToken ||
      !HANDOFF_OUTCOMES.includes(result.outcome))) {
    reject("Completion handoff result does not match its claim; preserve records, no tier may run");
  }
  return { handoff, claim, result, state: result ? "finished" : claim ? "claimed" : "pending" };
}

/** True while the recorded claimant process (same boot, same start ticks) still runs. */
function claimantAlive(claim) {
  const sameBoot = !claim.bootId || claim.bootId === bootId();
  return sameBoot && processTicks(claim.pid) === claim.ticks;
}

/**
 * Operator status of the completion handoff. Strictly read-only: it never
 * creates, claims, finishes, archives or repairs a record. Every condition the
 * runner fails closed on (corrupt, unreadable, tampered, orphaned or stale
 * records) is reported as state "rejected" with the runner's own reason.
 */
export function completionHandoffStatus() {
  let current;
  try { current = readCompletionHandoff(); }
  catch (error) {
    if (!(error instanceof CompletionHandoffRejection)) throw error;
    return { state: "rejected", failClosed: true, reason: `ADMISSION BLOCKED: ${error.message}` };
  }
  if (!current) return { state: "none", failClosed: false };
  const { handoff, claim, result, state } = current;
  const status = {
    state, failClosed: false, lifecycle: state, handoffId: handoff.handoffId, taskId: handoff.id,
    revision: handoff.revision, boundTier: `test-${handoff.tier}`, planPath: handoff.planPath,
    createdAt: handoff.createdAt ?? null, resume: handoff.resume ?? null,
    claimant: claim ? {
      pid: claim.pid, claimedAt: claim.claimedAt ?? null,
      // A recorded result ends the claim; liveness only matters while claimed.
      liveness: claimantAlive(claim) ? "alive" : "gone",
    } : null,
    outcome: result ? { result: result.outcome, finishedAt: result.finishedAt ?? null } : null,
  };
  try { assertSealed(handoff); }
  catch (error) {
    if (!(error instanceof CompletionHandoffRejection)) throw error;
    return { ...status, state: "rejected", failClosed: true, reason: `ADMISSION BLOCKED: ${error.message}` };
  }
  return status;
}

function describe(handoff) {
  return `task ${handoff.id} revision ${handoff.revision}`;
}

function assertSealed(handoff) {
  let content;
  try { content = readFileSync(handoff.planPath, "utf8"); }
  catch { reject(`Completion handoff for ${describe(handoff)} names an unreadable plan; the handoff is stale`); }
  const checked = checkAdmission(handoff.planPath, content);
  if (!checked.ok || checked.id !== handoff.id || checked.revision !== handoff.revision ||
      checked.boundTier !== handoff.tier) {
    reject(`Completion handoff for ${describe(handoff)} is stale or no longer matches its sealed binding` +
      `${checked.ok ? "" : ` (${checked.error})`}; request a new completion for the current revision`);
  }
}

function parentPid(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
  } catch {
    return 0;
  }
}

/**
 * True only when env names a live run-tier process that is a strict ancestor
 * of this process. A top-level start has no such ancestor, and an unrelated
 * process cannot satisfy it by copying the variable.
 */
function insideSupervisedTierRun(env) {
  const runner = Number(env.TASK_TIER_RUN_PID);
  if (!Number.isSafeInteger(runner) || runner <= 1 || runner === process.pid) return false;
  let cmdline;
  try {
    cmdline = readFileSync(`/proc/${runner}/cmdline`, "utf8").split("\0");
  } catch {
    return false;
  }
  if (!cmdline.some((argument) => argument.endsWith("run-tier.mjs"))) return false;
  for (let pid = parentPid(process.pid), depth = 0; pid > 1 && depth < 64; pid = parentPid(pid), depth++) {
    if (pid === runner) return true;
  }
  return false;
}

/**
 * Read-only decision. Returns { decision: "none" } without a handoff,
 * { decision: "nested" } for runners inside the claimed or another supervised tier run, or
 * { decision: "accept" } for the bound tier of a pending handoff. Every other
 * start throws CompletionHandoffRejection and must exit non-zero.
 */
export function inspectCompletionHandoff(requestedTier, env = process.env) {
  const current = readCompletionHandoff();
  if (!current) return { decision: "none" };
  const { handoff, claim, result, state } = current;
  // Steps of the claimed run inherit its private token; nested fixture runners
  // are part of that one accepted workload, not separate platform starts.
  if (state === "claimed" && env.TASK_HANDOFF_CLAIM && env.TASK_HANDOFF_CLAIM === claim.runToken) {
    return { decision: "nested", handoff, claim };
  }
  // Runners started by a step of an already-supervised tier run (for example
  // a plan-bound task run's ad-hoc fixture) are part of that run's workload,
  // not platform tier starts: they neither claim nor are rejected.
  if (insideSupervisedTierRun(env)) return { decision: "nested", handoff, claim };
  const bound = `test-${handoff.tier}`;
  if (requestedTier !== handoff.tier) {
    reject(`test-${requestedTier ?? ""} is not bound to this task: the completion handoff for ${describe(handoff)} ` +
      `is bound to ${bound}; this run is rejected and is not a pass`);
  }
  assertSealed(handoff);
  if (state === "claimed") {
    reject(`Duplicate start: ${bound} for ${describe(handoff)} is already claimed by an active run; this run is not bound to this task`);
  }
  if (state === "finished") {
    reject(`Duplicate start: ${bound} for ${describe(handoff)} already produced its terminal result (${result.outcome}); ` +
      "a new completion request is required to validate again");
  }
  return { decision: "accept", handoff };
}

/** Authoritative recheck and exclusive claim; caller must hold the validation lock. */
export function claimCompletionHandoff(requestedTier, env = process.env) {
  const decision = inspectCompletionHandoff(requestedTier, env);
  if (decision.decision !== "accept") return decision;
  if (!env.SERIAL_LOCK_HELD_RESOURCES?.split(",").includes("validation")) {
    reject("Completion handoff claims require the existing validation lock; start the registered tier command");
  }
  const { handoff } = decision;
  const ticks = processTicks(process.pid);
  if (!ticks) reject("Completion handoff claimant identity is unavailable");
  const claim = {
    version: 2, handoffId: handoff.handoffId, runToken: randomUUID(), tier: handoff.tier,
    pid: process.pid, ticks, bootId: bootId(), claimedAt: new Date().toISOString(),
  };
  try { publishHandoffRecord(COMPLETION_CLAIM, claim); }
  catch (error) {
    if (error.code === "EEXIST") {
      reject(`Duplicate start: test-${handoff.tier} for ${describe(handoff)} was claimed by another run; this run is not bound to this task`);
    }
    throw error;
  }
  const after = readCompletionHandoff();
  if (after?.state !== "claimed" || after.claim.runToken !== claim.runToken) {
    reject("Completion handoff claim could not be confirmed; preserve records");
  }
  return {
    decision: "accept", handoff, claim,
    env: {
      TASK_PLAN_FILE: handoff.planPath,
      TASK_LOCAL_ID: handoff.id,
      TASK_PLAN_REVISION: String(handoff.revision),
      TASK_HANDOFF_CLAIM: claim.runToken,
      ...(handoff.resume ? { VALIDATION_RESUME_ATTEMPT: handoff.resume } : {}),
    },
  };
}

/** Records the claimed run's terminal outcome; the handoff stays in place. */
export function finishCompletionHandoff(claim, outcome) {
  if (!HANDOFF_OUTCOMES.includes(outcome)) throw new Error("unsupported completion handoff outcome");
  const current = readCompletionHandoff();
  if (current?.state !== "claimed" || current.claim.runToken !== claim.runToken) {
    reject("Completion handoff is no longer claimed by this run; outcome not recorded");
  }
  publishHandoffRecord(COMPLETION_RESULT, {
    version: 2, handoffId: claim.handoffId, runToken: claim.runToken, outcome,
    finishedAt: new Date().toISOString(),
  });
}

function archiveHandoff(current, reason) {
  const directory = join(COMPLETION_HISTORY, current.handoff.handoffId);
  mkdirSync(directory, { recursive: true });
  const marker = join(directory, "archive.json");
  if (!existsSync(marker)) publishHandoffRecord(marker, { reason, archivedAt: new Date().toISOString() });
  // The handoff moves first: an interruption leaves orphan claim/result
  // records, which every reader rejects until the producer finishes archival.
  renameSync(COMPLETION_CONTEXT, join(directory, "handoff.json"));
  if (current.claim) renameSync(COMPLETION_CLAIM, join(directory, "claim.json"));
  if (current.result) renameSync(COMPLETION_RESULT, join(directory, "result.json"));
}

function finishInterruptedArchival() {
  if (existsSync(COMPLETION_CONTEXT)) return;
  const claim = readHandoffRecord(COMPLETION_CLAIM, "Completion handoff claim");
  const result = readHandoffRecord(COMPLETION_RESULT, "Completion handoff result");
  if (!claim && !result) return;
  const handoffId = claim?.handoffId ?? result?.handoffId;
  const directory = HANDOFF_UUID.test(handoffId ?? "") ? join(COMPLETION_HISTORY, handoffId) : null;
  if (!directory || !existsSync(join(directory, "handoff.json")) || !existsSync(join(directory, "archive.json")) ||
      (claim && result && result.handoffId !== claim.handoffId)) {
    reject("Completion handoff claim or result has no archived handoff; preserve records and request owner review");
  }
  if (claim) renameSync(COMPLETION_CLAIM, join(directory, "claim.json"));
  if (result) renameSync(COMPLETION_RESULT, join(directory, "result.json"));
}

/**
 * Producer. Runs under the validation lock and the per-task lock. A new
 * request is allowed only when no handoff is pending or actively claimed;
 * conflicts are rejected without changing any record.
 */
export function publishCompletionHandoff({ planPath, id, revision, tier, resume }) {
  finishInterruptedArchival();
  const current = readCompletionHandoff();
  if (current) {
    const { handoff, claim, state } = current;
    if (state === "claimed") {
      if (claimantAlive(claim)) {
        reject(`A completion handoff for ${describe(handoff)} is claimed by an active test-${handoff.tier} run; ` +
          "wait for its terminal result before requesting another completion");
      }
      // The claimant ended without recording a result (killed). Record that
      // non-passing outcome before archival; it never becomes a pass.
      publishHandoffRecord(COMPLETION_RESULT, {
        version: 2, handoffId: claim.handoffId, runToken: claim.runToken, outcome: "INTERRUPTED",
        finishedAt: new Date().toISOString(),
      });
      archiveHandoff(readCompletionHandoff(), "claimant-terminated-without-result");
    } else if (state === "pending") {
      if (handoff.id === id && handoff.revision < revision) {
        archiveHandoff(current, "superseded-revision");
      } else {
        reject(`A completion handoff for ${describe(handoff)} is already pending and unclaimed; ` +
          "refusing to overwrite it (EEXIST)");
      }
    } else {
      archiveHandoff(current, "finished");
    }
  }
  const handoff = {
    version: 2, handoffId: randomUUID(), planPath, id, revision, tier,
    ...(resume ? { resume } : {}), createdAt: new Date().toISOString(),
  };
  publishHandoffRecord(COMPLETION_CONTEXT, handoff);
  return handoff;
}
