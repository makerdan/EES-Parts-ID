/**
 * Current-contract local admission. Immutable reservations and revision records
 * are retained under .local/failure-gate; native references are retry keys only.
 * This is cooperative local enforcement, not native approval authentication.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";

export const ADMISSION_ROOT = resolve(".local/failure-gate");
export const COMPLETION_CONTEXT = join(ADMISSION_ROOT, "completion-context.json");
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

/** One-shot transport for validation services that accept IDs but no env map. */
export function consumeCompletionContext(requestedTier) {
  if (!existsSync(COMPLETION_CONTEXT)) return null;
  const context = JSON.parse(readFileSync(COMPLETION_CONTEXT, "utf8"));
  if (context.tier !== requestedTier) throw new Error("Pending completion context is bound to another tier");
  const content = readFileSync(context.planPath, "utf8");
  const checked = checkAdmission(context.planPath, content);
  if (!checked.ok || checked.id !== context.id || checked.revision !== context.revision ||
      checked.boundTier !== context.tier) {
    throw new Error(checked.error ?? "Pending completion context is stale");
  }
  renameSync(COMPLETION_CONTEXT, join(ADMISSION_ROOT, `completion-context.${context.id}.${context.revision}.${Date.now()}.used.json`));
  return {
    TASK_PLAN_FILE: context.planPath,
    TASK_LOCAL_ID: context.id,
    TASK_PLAN_REVISION: String(context.revision),
    ...(context.resume ? { VALIDATION_RESUME_ATTEMPT: context.resume } : {}),
  };
}
