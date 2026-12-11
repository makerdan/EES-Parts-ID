#!/usr/bin/env node
/**
 * provision <draft> --key <stable retry key>
 * amend <sealed-plan> --candidate <complete candidate> --reason <reason>
 * restore <sealed-plan>
 * check <sealed-plan>
 * focused <sealed-plan> -- <API package test arguments>
 * handoff-status   (read-only; prints the completion handoff state as JSON)
 *
 * Writers and focused runs use a per-task kernel lock. The validation resource
 * also excludes amendments while a broad tier runs. No native admission hook.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  ADMISSION_ROOT, admissionId, checkAdmission, checkProvisionRecovery, contractSources, currentContracts,
  completionHandoffStatus, latestRevision, publishCompletionHandoff, sha256,
} from "./lib/task-admission.mjs";
import { parsePlanTier, validatePlanPath } from "./lib/tier-lock-check.mjs";

const args = process.argv.slice(2);
const [operation, suppliedPath] = args;
const value = (flag) => args[args.indexOf(flag) + 1];
let temporaryPlanToRemove;

function run(command, argv, env = process.env) {
  const result = spawnSync(command, argv, { stdio: "inherit", env, timeout: 600_000 });
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.signal})`);
}
function atomicWrite(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporary, content, { flag: "wx" });
  renameSync(temporary, path);
}
function guards(path) {
  const content = readFileSync(path, "utf8");
  for (const heading of ["What & Why", "Steps", "Pre-existing failures to ignore", "Validation", "Validation tier", "Regression Guard"]) {
    if ([...content.matchAll(new RegExp(`^## ${heading.replaceAll("&", "\\&")}\\s*$`, "gm"))].length !== 1) {
      throw new Error(`Require exactly one ## ${heading}`);
    }
  }
  const parsed = parsePlanTier(content);
  if (!parsed.ok) throw new Error(parsed.error);
  const guard = content.split(/^## Regression Guard\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const forms = [
    /^\*\*Covers:\*\*/m, /^\*\*Self-satisfying\*\*/m, /^\*\*N\/A\*\*/m,
  ].filter((pattern) => pattern.test(guard));
  if (forms.length !== 1 || /\*\*Deferred/i.test(guard)) {
    throw new Error("Require one unmixed supported Regression Guard form; deferral has no supported admission route");
  }
  for (const field of ["Covers:", "Test location:", "What it checks:", "Self-satisfying", "N/A", "Why N/A:"]) {
    if (guard.split(`**${field}**`).length > 2) throw new Error(`Duplicate Regression Guard field: ${field}`);
  }
  const env = { ...process.env, TASK_PLAN_FILE: path };
  // Candidate guard mode is internal to this CLI: it never admits dispatch.
  run(process.execPath, ["scripts/check-failure-gate.mjs"], env);
  run(process.execPath, ["scripts/check-regression-guard.mjs"], env);
  return parsed;
}

function snapshotContracts(contracts) {
  for (const [name, entries] of Object.entries(contractSources(contracts))) {
    const snapshot = join(ADMISSION_ROOT, "contracts", contracts[name]);
    for (const { path, bytes: source } of entries) {
      const destination = join(snapshot, path);
      mkdirSync(dirname(destination), { recursive: true });
      try { writeFileSync(destination, source, { flag: "wx" }); }
      catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (!readFileSync(destination).equals(source)) {
          throw new Error("Contract snapshot differs from pinned source; preserve records and recover the exact snapshot before retry");
        }
      }
    }
  }
}

admission: try {
  if (operation === "handoff-status") {
    // Read-only: no locks, directories or records are created or changed.
    if (args.length !== 1) throw new Error("Usage: node scripts/task-admission.mjs handoff-status");
    const status = completionHandoffStatus();
    console.log(JSON.stringify(status, null, 2));
    if (status.failClosed) {
      console.error(`[task-admission] Completion handoff fails closed: ${status.reason}. Preserve every record; do not delete or edit it by hand.`);
      process.exitCode = 3;
    }
    break admission;
  }
  if (!["provision", "amend", "restore", "check", "focused", "completion", "retry"].includes(operation) || !suppliedPath) {
    throw new Error("Usage: node scripts/task-admission.mjs provision|amend|restore|check|focused|completion|retry <plan> [options] | handoff-status");
  }
  const checked = validatePlanPath(suppliedPath);
  if (!checked.ok) throw new Error(checked.error);
  const planPath = checked.path;
  const original = readFileSync(planPath, "utf8");
  const key = operation === "provision" ? value("--key") : admissionId(original);
  if (!key || (operation === "provision" && !args.includes("--key"))) throw new Error("A stable --key is required for provisioning");
  mkdirSync(join(ADMISSION_ROOT, "locks"), { recursive: true });
  const lockPath = join(ADMISSION_ROOT, "locks", `${sha256(key)}.lock`);
  // Hold the OS lock in this process across the full transaction/workload.
  if (!args.includes("--under-lock") && operation !== "check") {
    const invocation = [process.execPath, "scripts/task-admission.mjs", ...args, "--under-lock"];
    const flockArgs = ["-w", "30", lockPath, ...invocation];
    // Share the broad runner's coordination resource before acquiring task lock.
    const result = spawnSync(process.execPath, [
      "scripts/serial-lock.mjs", "--resource", "validation", "--priority", "2", "--",
      "flock", ...flockArgs,
    ], { stdio: "inherit", env: process.env, timeout: 900_000 });
    process.exit(result.status ?? 1);
  }

  if (operation === "provision" || operation === "amend") {
    let contracts = currentContracts();
    let id;
    let candidate;
    let previous;
    let targetPath;
    if (operation === "provision") {
      const claimPath = join(ADMISSION_ROOT, "claims", `${sha256(key)}.json`);
      mkdirSync(dirname(claimPath), { recursive: true });
      try {
        const claim = JSON.parse(readFileSync(claimPath, "utf8"));
        id = claim.id;
        targetPath = claim.planPath;
        if (claim.draftPath !== planPath) throw new Error("Retry key already belongs to another draft");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        id = randomUUID();
        targetPath = resolve(".local/tasks", `${id}.md`);
        writeFileSync(claimPath, JSON.stringify({ id, draftPath: planPath, planPath: targetPath }), { flag: "wx" });
      }
      candidate = `<!-- failure-gate-id: ${id} -->\n` + original
        .replace(/^.*UNADMITTED_NATIVE_DRAFT.*\n/gm, "")
        .replace(/^.*Intended tier:.*\n/gm, "")
        .replace(/^\*\*Binding status:\*\*.*\n/gm, "");
      const taskRoot = join(ADMISSION_ROOT, "tasks", id);
      mkdirSync(join(taskRoot, "revisions"), { recursive: true });
      try {
        writeFileSync(join(taskRoot, "reservation.json"), JSON.stringify({
          id, planPath: targetPath, retryKey: key, contracts,
        }), { flag: "wx" });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const reservation = JSON.parse(readFileSync(join(taskRoot, "reservation.json"), "utf8"));
        if (reservation.id !== id || reservation.planPath !== targetPath || reservation.retryKey !== key) {
          throw new Error("Existing reservation disagrees with its retry claim; preserve records");
        }
        // An interrupted, not-yet-sealed reservation retains its original
        // supported contract as well. Pin advancement is not a rebind operation.
        contractSources(reservation.contracts);
        contracts = reservation.contracts;
      }
      try {
        previous = latestRevision(id);
        if (previous.content !== candidate) throw new Error("Already sealed; use amend, not reprovision");
        // Validate the intended reserved publication, even if it is missing or
        // damaged. A retry is recovery, not execution under the caller's context.
        const admitted = checkProvisionRecovery(targetPath, previous.content);
        if (!admitted.ok) throw new Error(admitted.error);
        const temporaryPlan = resolve(".local/tasks", `${id}.candidate.md`);
        temporaryPlanToRemove = temporaryPlan;
        atomicWrite(temporaryPlan, previous.content);
        try { guards(temporaryPlan); }
        catch (error) {
          throw new Error(`Sealed retry declarations are no longer applicable; restore if needed, then use supported amendment: ${error.message}`);
        }
        snapshotContracts(previous.contracts);
        atomicWrite(targetPath, previous.content);
        console.log(JSON.stringify({ id, planPath: relative(process.cwd(), targetPath), revision: previous.revision, tier: previous.tier, reused: true }));
        // Let finally remove the disposable guarded candidate on success too.
        break admission;
      } catch (error) {
        if (!/no sealed revision/.test(error.message)) throw error;
      }
    } else {
      id = admissionId(original);
      previous = latestRevision(id);
      if (!args.includes("--candidate") || !args.includes("--reason") || !value("--reason")?.trim()) {
        throw new Error("amend requires --candidate and --reason");
      }
      const admitted = checkAdmission(planPath, original);
      // A workload change may be explicitly amended, but an unknown contract or
      // damaged snapshot is not an implicit migration/repair authorization.
      if (!admitted.ok && !admitted.error.includes("Validation workload changed")) {
        throw new Error(admitted.error);
      }
      // Contract/workload changes are legitimate amendment inputs; byte drift isn't.
      if (previous.content !== original) throw new Error(admitted.error ?? "Restore sealed bytes before amendment");
      candidate = readFileSync(value("--candidate"), "utf8");
      if (admissionId(candidate) !== id) throw new Error("Amendment must preserve task identity");
      targetPath = planPath;
    }
    // Guard a disposable task-local candidate, never mutate a sealed plan.
    const temporaryPlan = resolve(".local/tasks", `${id}.candidate.md`);
    temporaryPlanToRemove = temporaryPlan;
    atomicWrite(temporaryPlan, candidate);
    const tier = guards(temporaryPlan).tier;
    const revision = {
      id, revision: (previous?.revision ?? 0) + 1, tier, contracts,
      content: candidate, planHash: sha256(candidate),
      workloadHash: sha256(readFileSync("scripts/validation-steps.mjs")),
      previousHash: previous ? sha256(JSON.stringify(previous)) : null,
      reason: operation === "amend" ? value("--reason") : "Initial execution admission",
      nativeAuthorizationObservation: "NOT_OBSERVED",
    };
    const recordPath = join(ADMISSION_ROOT, "tasks", id, "revisions", `${revision.revision}.json`);
    writeFileSync(recordPath, JSON.stringify(revision), { flag: "wx" });
    snapshotContracts(contracts);
    atomicWrite(targetPath, candidate);
    const admitted = checkAdmission(targetPath, candidate);
    if (!admitted.ok) throw new Error(admitted.error);
    console.log(JSON.stringify({ id, planPath: relative(process.cwd(), targetPath), revision: revision.revision, tier }));
  } else if (operation === "restore") {
    const id = admissionId(original);
    const reservation = JSON.parse(readFileSync(join(ADMISSION_ROOT, "tasks", id, "reservation.json"), "utf8"));
    if (resolve(reservation.planPath) !== planPath) throw new Error("Reserved plan path mismatch");
    atomicWrite(planPath, latestRevision(id).content);
    console.log("Restored the latest sealed plan; no history changed.");
  } else {
    const admitted = checkAdmission(planPath, original, { requireContext: true });
    if (!admitted.ok) throw new Error(admitted.error);
    guards(planPath);
    if (operation === "completion") {
      if (args.includes("--resume") && !/^[a-f0-9-]{36}$/.test(value("--resume") ?? "")) {
        throw new Error("completion --resume requires a recorded attempt ID");
      }
      const completionOptions = args.slice(2).filter((arg) => arg !== "--under-lock");
      if (completionOptions.length && (completionOptions.length !== 2 || completionOptions[0] !== "--resume")) {
        throw new Error("completion accepts only --resume; diagnostics cannot use completion transport");
      }
      // No authority is conveyed by this record. Every tier rechecks the seal,
      // revision and tier; only the bound tier may claim it, exactly once.
      publishCompletionHandoff({
        planPath, id: admitted.id, revision: admitted.revision, tier: admitted.boundTier,
        ...(args.includes("--resume") ? { resume: value("--resume") } : {}),
      });
    }
    if (operation === "retry") {
      const forwarded = args.slice(2).filter((arg) => arg !== "--under-lock");
      const allowed = new Set(["--retry-attempt", "--retry-step", "--retry-test-file", "--retry-test-name"]);
      for (let i = 0; i < forwarded.length; i += 2) {
        if (!allowed.has(forwarded[i]) || !forwarded[i + 1]) throw new Error("unsupported retry argument");
      }
      if (!forwarded.includes("--retry-attempt") || !forwarded.includes("--retry-step")) {
        throw new Error("retry requires --retry-attempt and --retry-step");
      }
      run(process.execPath, ["scripts/run-locked-tier.mjs", planPath, ...forwarded], {
        ...process.env, TASK_PLAN_FILE: planPath,
      });
    }
    if (operation === "focused") {
      const separator = args.indexOf("--");
      if (separator < 0) throw new Error("focused requires -- followed by API test arguments");
      const testArgs = args.slice(separator + 1).filter((arg) => arg !== "--under-lock");
      if (!testArgs.includes("--runTestsByPath")) throw new Error("focused requires --runTestsByPath and a separate suite path");
      run("pnpm", ["--filter", "@workspace/api-server", "test", ...testArgs], {
        ...process.env, TASK_PLAN_FILE: planPath, DATABASE_ENV: "test",
      });
    }
    console.log(JSON.stringify(admitted));
  }
} catch (error) {
  console.error(`[task-admission] ${error.message}`);
  process.exitCode = 2;
} finally {
  if (temporaryPlanToRemove) rmSync(temporaryPlanToRemove, { force: true });
}
