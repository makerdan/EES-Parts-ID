#!/usr/bin/env node
/**
 * Run one registered validation tier sequentially.
 *
 * Task runs must provide TASK_PLAN_FILE. The only no-plan path is the explicit
 * --allow-no-plan ad-hoc mode, which also makes plan checks no-ops rather than
 * scanning or modifying the ignored archive.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assertTierLock } from "./lib/tier-lock-check.mjs";
import { assertTierSteps, getTierSteps } from "./validation-steps.mjs";
import { claimCompletionHandoff, finishCompletionHandoff } from "./lib/task-admission.mjs";
import { createDisposablePostgres } from "./lib/disposable-postgres.mjs";
import {
  beginAttempt, currentApplicability, finishAttempt, finishStep, inspectRecovery,
  prepareAttemptStorage, publishEvidence, resolveDiagnosticStep, verifyReusable,
  captureValidationSourceInputs, describeValidationSourceChanges,
} from "./lib/validation-attempts.mjs";

const args = process.argv.slice(2);
const tier = args[0];
const allowNoPlan = args.includes("--allow-no-plan");
const options = new Map();
try {
  for (let index = 1; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--allow-no-plan") continue;
    if (!["--resume", "--retry-attempt", "--retry-step", "--retry-test-file", "--retry-test-name"].includes(flag) ||
        options.has(flag) || !args[index + 1] || args[index + 1].startsWith("--")) {
      throw new Error("unsupported, duplicate or missing runner option");
    }
    options.set(flag, args[++index]);
  }
} catch (error) {
  console.error(`[run-tier] ${error.message}`);
  process.exit(2);
}
// Authoritative handoff recheck under the validation lock. While any handoff
// record exists, a plan-less start is either the single bound claim or a
// non-passing rejection; it never falls back to ad-hoc mode.
if (!process.env.TASK_PLAN_FILE) {
  try {
    const handoff = claimCompletionHandoff(tier);
    if (handoff.decision === "accept") {
      Object.assign(process.env, handoff.env);
      console.log(`[run-tier] claimed completion handoff for task ${handoff.handoff.id} revision ${handoff.handoff.revision} (test-${tier})`);
      // Record the terminal outcome on every exit path of this run. A killed
      // runner leaves the claim without a result, which still blocks duplicates.
      process.on("exit", (code) => {
        try {
          finishCompletionHandoff(handoff.claim, code === 0 ? "PASSED" : "FAILED");
        } catch (error) {
          console.error(`[run-tier] completion handoff outcome was not recorded: ${error.message}`);
          process.exitCode = 1;
        }
      });
    }
  } catch (error) {
    console.error(`[run-tier] ADMISSION BLOCKED: ${error.message}`);
    process.exit(2);
  }
}
// Runners nested in this run's steps are recognized as part of this workload.
process.env.TASK_TIER_RUN_PID = String(process.pid);
const lock = assertTierLock({ requestedTier: tier, allowNoPlan });
if (!lock.ok) {
  console.error(`[run-tier] ${lock.error}`);
  process.exit(2);
}

let steps;
try {
  steps = assertTierSteps(lock.tier, getTierSteps(lock.tier));
} catch (error) {
  console.error(`[run-tier] FATAL: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

// Package scripts include the explicit no-plan flag for ad-hoc use. When a
// task plan is present, the lock validates it and its scoped checks must run.
const planFlag = lock.bypassed ? " --allow-no-plan" : "";
const declaredTier = `test-${lock.tier}`;
const resolvedSteps = steps.map(([name, command]) => {
  if (name === "plan-gate-check") return [name, `${command} --declared-tier ${declaredTier}${planFlag}`];
  // Retain legacy step names/workload membership, but never repair sealed plans.
  if (lock.id && (name === "plan-gate-fix" || name === "regression-guard-fix")) {
    return [name, command.replace(" --fix-stub", "")];
  }
  if (name === "plan-gate-fix" || name === "plan-gate-stubs" || name === "regression-guard-fix" || name === "regression-guard") {
    return [name, `${command}${planFlag}`];
  }
  return [name, command];
});

let attempt = null;
let parent = null;
let applicability = null;
let sourceInputs = null;
let selectedSteps = resolvedSteps;
const resumeId = options.get("--resume") ?? process.env.VALIDATION_RESUME_ATTEMPT;
// The transported resume ID belongs to this runner only. Steps must not
// inherit it, or a nested ad-hoc runner would treat itself as a recovery.
delete process.env.VALIDATION_RESUME_ATTEMPT;
const retryId = options.get("--retry-attempt");
const retryStep = options.get("--retry-step");
const diagnostic = Boolean(retryId);
try {
  if ((resumeId && retryId) || Boolean(retryId) !== Boolean(retryStep) ||
      (!retryId && (options.has("--retry-test-file") || options.has("--retry-test-name")))) {
    throw new Error("resume and diagnostic retry are distinct operations; retry needs attempt and registered step");
  }
  if ((resumeId || retryId) && !lock.id) throw new Error("recovery requires a current sealed task context");
  if (lock.id) {
    prepareAttemptStorage();
    applicability = currentApplicability(lock, resolvedSteps);
    sourceInputs = captureValidationSourceInputs();
    const selection = diagnostic ? { step: retryStep, file: options.get("--retry-test-file") ?? null,
      fullName: options.get("--retry-test-name") ?? null } : null;
    if (resumeId || retryId) parent = inspectRecovery(resumeId || retryId, lock, resolvedSteps,
      applicability, diagnostic ? "diagnostic" : "full", retryStep);
    if (diagnostic) {
      let parser;
      if (retryStep === "test" && (selection.file || selection.fullName)) {
        const { parsePartsIdRetrySelection } = await import("../artifacts/parts-id/scripts/run-tests.mjs");
        parser = parsePartsIdRetrySelection;
      }
      selectedSteps = [resolveDiagnosticStep(resolvedSteps, selection, parser)];
    }
    attempt = beginAttempt(lock, resolvedSteps, applicability, parent, selection);
    console.log(`[run-tier] attempt=${attempt.start.id} mode=${attempt.start.mode} parent=${parent?.start.id ?? "none"}`);
  }
} catch (error) {
  console.error(`[run-tier] RECOVERY BLOCKED: ${error.message}`);
  process.exit(2);
}

const waitSecs = process.env.SERIAL_LOCK_WAIT_SECS ?? "0";
const underLoad = Number(waitSecs) > 0;
console.log(`[run-tier] tier=${lock.tier} (${resolvedSteps.length} steps). Queue wait: ${waitSecs}s${underLoad ? " — ran under concurrent load" : " — ran solo"}.`);
if (lock.bypassed) console.log("[run-tier] explicit ad-hoc no-plan bypass enabled; task archive is isolated.");
if (lock.id) console.log(`[run-tier] sealed task=${lock.id} revision=${lock.revision} bound-tier=${lock.boundTier}`);

const setupReportDir = resolvedSteps.some(([name]) => name === "test")
  ? mkdtempSync(join(tmpdir(), "validation-tier-setup-"))
  : null;
const setupReportPath = setupReportDir ? join(setupReportDir, "preflight-report") : null;

function readSetupReport(path) {
  if (!path) return null;
  let content;
  try {
    content = readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
  const match =
    /^\[test-all\] PREFLIGHT_REPORT phase="([^"]+)" status=(FAILED|TIMED_OUT) exit-status=(-?\d+) timeout=(true|false) suite-started=(true|false) child-status=(-?\d+)$/.exec(
      content,
    );
  if (!match) return null;
  return {
    phase: match[1],
    status: match[2],
    exitStatus: Number(match[3]),
    timeout: match[4],
    suiteStarted: match[5],
    childStatus: Number(match[6]),
  };
}

const report = [];
let failed = null;
let disposableDatabase = null;
let executionEnvironment = process.env;
// Name of the registered step whose dispatch/execution is in progress, so a
// runner exception (e.g. an input-fingerprint change) reports the real boundary.
let activeStep = null;
let activeStepStart = 0;
let activeStepRan = false;
const executionStart = Date.now();
const tierBudgetMs = Number(process.env.SERIAL_LOCK_BUDGET_MS) || 1_800_000;
try {
  if (lock.tier === "heavy") {
    console.log("[run-tier] preparing owned disposable PostgreSQL before heavy workload");
    disposableDatabase = await createDisposablePostgres({
      deadlineAt: executionStart + tierBudgetMs,
    });
    await disposableDatabase.initializeSchema();
    executionEnvironment = disposableDatabase.environment;
  }
  for (const [name, command] of selectedSteps) {
    const index = resolvedSteps.findIndex(([stepName]) => stepName === name);
    activeStep = name;
    activeStepRan = false;
    if (attempt) {
      if (currentApplicability(lock, resolvedSteps) !== applicability) throw new Error("inputs changed before step dispatch");
      if (parent && !diagnostic) {
        const reused = verifyReusable(parent, index, applicability);
        if (reused) {
          publishEvidence(join(attempt.path, `result-${index}.json`), reused);
          report.push({ name, seconds: "0.0", ok: true, reused: reused.from });
          console.log(`[run-tier] REUSED ${name} from=${reused.from}: ${reused.reason}`);
          continue;
        }
      }
      publishEvidence(join(attempt.path, `step-${index}.json`), { name, index, command, applicability, token: randomUUID(),
        selection: attempt.start.selection });
    }
    console.log(`\n━━━ [run-tier] step: ${name} ━━━`);
    const start = Date.now();
    const env = name === "test"
      ? { ...executionEnvironment, DATABASE_ENV: "test" }
      : { ...executionEnvironment };
    // Never let a nested runner overwrite an ancestor's ownership pointer.
    delete env.OWNED_COMMAND_STATE_POINTER;
    delete env.VALIDATION_STEP_TOKEN;
    if (attempt) {
      env.OWNED_COMMAND_STATE_POINTER = join(attempt.path, `worker-${index}`);
      env.OWNED_WORKER_STATE_ROOT = join(attempt.path, "workers");
      env.VALIDATION_STEP_TOKEN = JSON.parse(readFileSync(join(attempt.path, `step-${index}.json`))).token;
      env.VALIDATION_FILE_DIRECTORY = join(attempt.path, `files-${index}`);
      env.VALIDATION_FILE_FINGERPRINT = applicability;
      env.VALIDATION_FILE_GROUP = name;
      env.NODE_OPTIONS = [env.NODE_OPTIONS,
        `--require=${JSON.stringify(resolve("scripts/validation-file-bootstrap.cjs"))}`].filter(Boolean).join(" ");
    }
    if (name === "test") env.VALIDATION_SETUP_REPORT_FILE = setupReportPath;
    const remainingMs = tierBudgetMs - (Date.now() - executionStart);
    if (remainingMs <= 0) {
      report.push({
        name,
        seconds: ((Date.now() - start) / 1000).toFixed(1),
        ok: false,
        setup: null,
      });
      failed = { name, code: 124 };
      break;
    }
    // Each step gets the same subreaper containment as a lock worker, even
    // when this runner is used directly. The outer serial owner independently
    // bounds the synchronous wait and retains exclusion on supervisor loss.
    activeStepRan = true;
    activeStepStart = Date.now();
    const result = spawnSync(process.execPath, [
      "scripts/owned-command.mjs",
      String(remainingMs),
      "15000", "bash", "-c", command,
    ], { stdio: "inherit", env, timeout: remainingMs + 60_000, killSignal: "SIGKILL" });
    const seconds = ((Date.now() - start) / 1000).toFixed(1);
    const ok = result.status === 0;
    if (attempt) {
      const after = currentApplicability(lock, resolvedSteps);
      if (after !== applicability) {
        const changes = describeValidationSourceChanges(sourceInputs, captureValidationSourceInputs());
        publishEvidence(join(attempt.path, "input-drift.json"), { step: name, changes });
        for (const change of changes.slice(0, 20)) {
          console.error(`[run-tier] input drift: ${JSON.stringify(change)}`);
        }
        if (!changes.length) console.error("[run-tier] input drift: dependency, environment or tool identity changed; source unchanged");
        report.push({ name, seconds, ok: false, setup: null });
        throw new Error("inputs changed during step execution");
      }
      finishStep(attempt, index, result.status ?? 1, after);
    }
    const setup = name === "test" && !ok ? readSetupReport(setupReportPath) : null;
    report.push({ name, seconds, ok, setup });
    if (!ok) {
      failed = { name, code: result.status ?? `signal ${result.signal}` };
      break;
    }
  }
  activeStep = null;
} catch (error) {
  console.error(`[run-tier] workload setup/execution failed: ${error instanceof Error ? error.message : String(error)}`);
  failed = {
    name: activeStep ?? (disposableDatabase || lock.tier !== "heavy" ? "tier-execution" : "disposable-database-setup"),
    code: 1,
  };
  if (activeStep && activeStepRan && !report.some((entry) => entry.name === activeStep)) {
    report.push({ name: activeStep, seconds: ((Date.now() - activeStepStart) / 1000).toFixed(1), ok: false, setup: null });
  }
} finally {
  if (setupReportDir) rmSync(setupReportDir, { recursive: true, force: true });
}

const ran = new Set(report.map((entry) => entry.name));
const executionSecs = ((Date.now() - executionStart) / 1000).toFixed(1);
const executionBudgetMs = Number(process.env.SERIAL_LOCK_BUDGET_MS);
console.log(`\n━━━ [run-tier] ${lock.tier} tier report ━━━`);
for (const entry of report) {
    console.log(`  ${entry.reused ? "REUSED " : entry.ok ? "PASSED " : "FAILED "} ${entry.name}  (${entry.seconds}s)`);
  if (entry.setup) {
    console.log("  Validation Setup Summary");
    console.log(`    SETUP_${entry.setup.status}  ${entry.setup.phase}`);
    console.log(
      `      exit-status=${entry.setup.exitStatus}  child-status=${entry.setup.childStatus} ` +
      `timeout=${entry.setup.timeout}  suite-started=${entry.setup.suiteStarted}`,
    );
  }
}
for (const [name] of resolvedSteps) if (!ran.has(name)) console.log(`  SKIPPED ${name}  (fail-fast: not run)`);
console.log(`  queue-wait before start: ${waitSecs}s (${underLoad ? "concurrent load" : "solo"})`);
console.log(`  tier execution after lock: ${executionSecs}s`);
if (Number.isSafeInteger(executionBudgetMs) && executionBudgetMs > 0) {
  const headroomSecs = Math.max(0, executionBudgetMs - Number(executionSecs) * 1000) / 1000;
  console.log(
    `  execution budget after lock: ${(executionBudgetMs / 1000).toFixed(1)}s ` +
    `(headroom at report: ${headroomSecs.toFixed(1)}s)`,
  );
}

let databaseCleanupFailed = false;
if (disposableDatabase) {
  try {
    await disposableDatabase.stop();
    console.log("[disposable-postgres] owned temporary database stopped and removed");
  } catch (error) {
    databaseCleanupFailed = true;
    console.error(
      `[run-tier] Disposable PostgreSQL cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

if (attempt) {
  try {
    const finalLock = assertTierLock({ requestedTier: tier, allowNoPlan });
    if (!finalLock.ok || finalLock.id !== lock.id || finalLock.revision !== lock.revision) {
      throw new Error("final admission differs from dispatch");
    }
    finishAttempt(attempt, failed || databaseCleanupFailed || diagnostic ? "FAILED" : "PASSED",
      currentApplicability(lock, resolvedSteps));
  } catch (error) {
    console.error(`[run-tier] evidence publication/completion failed: ${error.message}`);
    failed = { name: "attempt-evidence", code: 1 };
    // A failed applicability/publication check is terminal non-success, never a
    // resumable PASS. Exclusive publication preserves any existing outcome.
    try {
      publishEvidence(join(attempt.path, "terminal.json"), { id: attempt.start.id, status: "FAILED",
        applicability: null, reason: "final-evidence-unavailable", finishedAt: new Date().toISOString() });
    } catch { /* preserve partial/uncertain storage; recovery rejects it */ }
  }
}
if (diagnostic) {
  console.log(`[run-tier] DIAGNOSTIC ONLY: ${failed ? "failed" : "successful observation"}; original failure retained; not tier completion evidence.`);
  process.exitCode = 1; // a registered transport must never label a diagnostic as a tier PASS
} else if (failed || databaseCleanupFailed) {
  if (!failed) failed = { name: "disposable-database-cleanup", code: 1 };
  console.error(`\n[run-tier] FAILED at step "${failed.name}" (exit ${failed.code}) — tier ${lock.tier} did not pass.`);
  process.exitCode = 1;
} else {
  console.log(`\n[run-tier] tier ${lock.tier} PASSED (${report.length}/${resolvedSteps.length} steps).`);
}