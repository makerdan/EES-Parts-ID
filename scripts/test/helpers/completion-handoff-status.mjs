/**
 * Regression Guard: `task-admission.mjs handoff-status` is strictly read-only
 * and never reports a fail-closed handoff as healthy.
 *
 * Uses a disposable fixture checkout and a disposable admitted identity; it
 * never touches the live task ledger or a live completion handoff.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DRAFT, FILES } from "./completion-handoff-ordering.mjs";

/** Every path, mode and byte under the fixture's ledger, for identity checks. */
function ledgerSnapshot(root) {
  const entries = [];
  const walk = (directory) => {
    if (!existsSync(directory)) return;
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const stat = lstatSync(path);
      if (stat.isDirectory()) { entries.push([path.slice(root.length), "dir", stat.mode]); walk(path); }
      else entries.push([path.slice(root.length), createHash("sha256").update(readFileSync(path)).digest("hex"), stat.mode]);
    }
  };
  walk(join(root, ".local/failure-gate"));
  return entries;
}

export function exerciseCompletionHandoffStatus() {
  const fixture = mkdtempSync(join(tmpdir(), "completion-handoff-status-"));
  const root = resolve(".");
  const env = {
    ...process.env, TASK_PLAN_FILE: "", TASK_LOCAL_ID: "", TASK_PLAN_REVISION: "", TASK_HANDOFF_CLAIM: "", TASK_TIER_RUN_PID: "",
    SERIAL_LOCK_HELD_PID: "", SERIAL_LOCK_HELD_RESOURCES: "", SERIAL_LOCK_FILE: "", SERIAL_LOCK_INHERITED_FILE: "",
  };
  const node = (args, extra = {}) => spawnSync(process.execPath, args, {
    cwd: fixture, encoding: "utf8", env: { ...env, ...extra }, timeout: 120_000,
  });
  const library = (body) => {
    const result = node(["--input-type=module", "-e",
      `import * as admission from "./scripts/lib/task-admission.mjs";\n${body}`]);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  const gate = (name) => join(fixture, ".local/failure-gate", name);
  /** Runs handoff-status and proves the ledger is byte-identical afterwards. */
  const status = (label) => {
    const before = ledgerSnapshot(fixture);
    const result = node(["scripts/task-admission.mjs", "handoff-status"]);
    assert.deepEqual(ledgerSnapshot(fixture), before, `${label}: handoff-status must not change any record`);
    assert.doesNotMatch(result.stdout + result.stderr, /serial-lock/, `${label}: status must not take the validation lock`);
    const report = JSON.parse(result.stdout);
    assert.equal(result.status, report.failClosed ? 3 : 0, `${label}: ${result.stderr}`);
    return { report, stderr: result.stderr };
  };
  const rejected = (label, pattern) => {
    const { report, stderr } = status(label);
    assert.equal(report.state, "rejected", `${label}: a fail-closed record must never be reported healthy`);
    assert.equal(report.failClosed, true, label);
    assert.match(report.reason, /^ADMISSION BLOCKED: /, label);
    assert.match(report.reason, pattern, label);
    assert.match(stderr, /Preserve every record/, label);
    return report;
  };
  let sleeper;
  try {
    for (const file of FILES) {
      mkdirSync(dirname(join(fixture, file)), { recursive: true });
      copyFileSync(join(root, file), join(fixture, file));
    }
    mkdirSync(join(fixture, ".local/tasks"), { recursive: true });
    writeFileSync(join(fixture, ".local/tasks/draft.md"), DRAFT);
    const provisioned = node(["scripts/task-admission.mjs", "provision", ".local/tasks/draft.md", "--key", "status"]);
    assert.equal(provisioned.status, 0, provisioned.stderr);
    const admitted = JSON.parse(provisioned.stdout.trim().split("\n").at(-1));
    const context = { TASK_LOCAL_ID: admitted.id, TASK_PLAN_REVISION: "1" };

    // Extra arguments are rejected rather than silently treated as a status read.
    const misuse = node(["scripts/task-admission.mjs", "handoff-status", admitted.planPath]);
    assert.equal(misuse.status, 2, misuse.stderr);

    // none
    assert.deepEqual(status("none").report, { state: "none", failClosed: false });
    assert.equal(existsSync(gate("completion-context.json")), false);

    // pending
    const produced = node(["scripts/task-admission.mjs", "completion", admitted.planPath], context);
    assert.equal(produced.status, 0, produced.stderr);
    const pending = status("pending").report;
    assert.equal(pending.state, "pending");
    assert.equal(pending.failClosed, false);
    assert.equal(pending.taskId, admitted.id);
    assert.equal(pending.revision, 1);
    assert.equal(pending.boundTier, "test-standard");
    assert.equal(pending.claimant, null);
    assert.equal(pending.outcome, null);
    const handoffId = pending.handoffId;
    const original = readFileSync(gate("completion-context.json"), "utf8");

    // claimed by a live claimant
    const ready = join(fixture, "claimant-ready");
    sleeper = spawn(process.execPath, ["--input-type=module", "-e",
      'import { writeFileSync } from "node:fs";' +
      'import { claimCompletionHandoff } from "./scripts/lib/task-admission.mjs";' +
      'claimCompletionHandoff("standard", { SERIAL_LOCK_HELD_RESOURCES: "validation" });' +
      `writeFileSync(${JSON.stringify(ready)}, "ready");` +
      "setTimeout(() => {}, 60000);"], { cwd: fixture, env, stdio: "ignore" });
    for (let i = 0; i < 500 && !existsSync(ready); i++) spawnSync("sleep", ["0.02"]);
    assert.equal(existsSync(ready), true, "claimant did not start");
    const live = status("claimed-live").report;
    assert.equal(live.state, "claimed");
    assert.equal(live.handoffId, handoffId);
    assert.equal(live.claimant.pid, sleeper.pid);
    assert.equal(live.claimant.liveness, "alive");
    assert.equal(live.outcome, null);

    // claimed, claimant killed without a result
    sleeper.kill("SIGKILL");
    for (let i = 0; i < 500 && existsSync(`/proc/${sleeper.pid}/stat`) &&
      !/\) Z /.test(readFileSync(`/proc/${sleeper.pid}/stat`, "utf8")); i++) spawnSync("sleep", ["0.02"]);
    const gone = status("claimed-gone").report;
    assert.equal(gone.state, "claimed");
    assert.equal(gone.claimant.liveness, "gone");
    assert.equal(gone.outcome, null);

    // finished with a recorded outcome (via the runner's own finish operation)
    library('admission.finishCompletionHandoff(admission.readCompletionHandoff().claim, "FAILED");');
    const finished = status("finished").report;
    assert.equal(finished.state, "finished");
    assert.equal(finished.failClosed, false);
    assert.equal(finished.outcome.result, "FAILED");
    assert.equal(finished.boundTier, "test-standard");

    // tampered: same runner reasons, never healthy
    const claim = readFileSync(gate("completion-context.claim.json"), "utf8");
    const result = readFileSync(gate("completion-context.result.json"), "utf8");
    const handoff = JSON.parse(original);
    writeFileSync(gate("completion-context.json"), JSON.stringify({ ...handoff, revision: 2 }));
    const stale = rejected("tampered-revision", /stale or no longer matches its sealed binding/);
    assert.equal(stale.lifecycle, "finished", "the structural lifecycle is still reported");
    writeFileSync(gate("completion-context.json"), JSON.stringify({ ...handoff, tier: "turbo" }));
    rejected("tampered-tier", /malformed or tampered/);
    writeFileSync(gate("completion-context.json"), "{");
    rejected("corrupt", /corrupt or incomplete/);
    writeFileSync(gate("completion-context.json"), JSON.stringify({ planPath: handoff.planPath, id: admitted.id, revision: 1, tier: "standard" }));
    rejected("retired-format", /retired one-shot format/);
    writeFileSync(gate("completion-context.json"), original);
    writeFileSync(gate("completion-context.claim.json"), JSON.stringify({ ...JSON.parse(claim), handoffId: "00000000-0000-4000-8000-000000000000" }));
    rejected("foreign-claim", /claim does not match its handoff/);
    writeFileSync(gate("completion-context.claim.json"), claim);
    writeFileSync(gate("completion-context.result.json"), JSON.stringify({ ...JSON.parse(result), outcome: "MAYBE" }));
    rejected("tampered-result", /result does not match its claim/);
    writeFileSync(gate("completion-context.result.json"), result);
    assert.equal(status("restored-finished").report.state, "finished");

    // orphaned: claim and result without their handoff (interrupted archival)
    renameSync(gate("completion-context.json"), join(fixture, "hidden-handoff.json"));
    rejected("orphaned", /without its handoff/);
    renameSync(join(fixture, "hidden-handoff.json"), gate("completion-context.json"));

    // The runner agrees: the status read neither claimed nor archived anything.
    library(`
      import("node:assert/strict").then(({ default: assert }) => {
        assert.equal(admission.readCompletionHandoff().state, "finished");
        assert.throws(() => admission.inspectCompletionHandoff("standard", { SERIAL_LOCK_HELD_RESOURCES: "validation" }),
          /terminal result .FAILED/);
      });`);
    assert.equal(existsSync(gate("completion-history")), false, "status must never archive");
  } finally {
    sleeper?.kill("SIGKILL");
    rmSync(fixture, { recursive: true, force: true });
  }
}
