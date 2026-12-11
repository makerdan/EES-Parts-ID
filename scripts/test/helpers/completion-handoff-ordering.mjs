/**
 * Regression Guard: completion handoff decisions are order-independent.
 *
 * Uses a disposable fixture checkout and a disposable admitted identity; it
 * never touches the live task ledger or a live completion handoff.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CONTRACT_FILES } from "../../lib/task-admission.mjs";

const TIERS = ["fast", "standard", "standard-plus", "heavy"];
export const FILES = [
  "scripts/task-admission.mjs", "scripts/lib/task-admission.mjs",
  "scripts/lib/tier-lock-check.mjs", "scripts/lib/failure-baseline.mjs",
  "scripts/check-failure-gate.mjs", "scripts/check-regression-guard.mjs",
  "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs", "scripts/validation-steps.mjs",
  "scripts/owned-command.mjs", "scripts/owned-worker.py", "scripts/lib/owned-worker.mjs",
  "scripts/lib/worker-proof.mjs", "scripts/lib/recovery-evidence.mjs",
  "scripts/lib/lease-recovery.mjs", "scripts/lib/proof-retention.mjs", "scripts/lib/serial-lock-owner-recovery.mjs",
  "scripts/run-tier.mjs", "scripts/lib/disposable-postgres.mjs", "scripts/lib/validation-attempts.mjs",
  "scripts/lib/validation-files.cjs",
  "docs/validation/admission-contracts.json", "docs/validation/failure-baseline.json",
  ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
  ...Object.values(CONTRACT_FILES).flat(),
];
export const DRAFT = `# Handoff ordering fixture
**Draft status:** UNADMITTED_NATIVE_DRAFT
## What & Why
Disposable identity for completion handoff ordering checks.
## Steps
1. Start every registered tier in every order against one handoff.
## Pre-existing failures to ignore
None known at plan time. Treat every failure as a potential regression.
## Validation
**Command:** \`test-standard\`
**Why:** The fixture binds the standard tier.
**Do not escalate:** Use only the bound standard tier.
## Validation tier
standard
## Regression Guard
**Self-satisfying** — this fixture is the handoff ordering contract itself.
`;

export function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]));
}

const CONCURRENT_ROUNDS = 4;

/**
 * Real-process race: all four registered tiers start at the same instant
 * through serial-lock against one pending handoff, repeated several rounds.
 * The workload is a stub first step that records which run dispatched it.
 */
function exerciseConcurrentFanOut({ fixture, node, admitted, baseEnv }) {
  // Race outputs live outside the fixture checkout so they never count as
  // validation source inputs of the accepted run.
  const scratch = mkdtempSync(join(tmpdir(), "completion-handoff-race-"));
  const workloads = join(scratch, "workloads");
  // Registered steps load the validation file bootstrap through NODE_OPTIONS.
  copyFileSync(resolve("scripts/validation-file-bootstrap.cjs"), join(fixture, "scripts/validation-file-bootstrap.cjs"));
  // The accepted run fingerprints its source inputs through Git and the
  // installed-dependency identity files.
  writeFileSync(join(fixture, ".gitignore"), ".local/\nnode_modules/\n");
  mkdirSync(join(fixture, "node_modules/.pnpm"), { recursive: true });
  writeFileSync(join(fixture, "node_modules/.modules.yaml"), "fixture: true\n");
  writeFileSync(join(fixture, "node_modules/.pnpm/lock.yaml"), "fixture: true\n");
  for (const args of [["init", "-q"], ["add", "-A"],
    ["-c", "user.name=fixture", "-c", "user.email=fixture@invalid", "commit", "-q", "--no-verify", "-m", "fixture"]]) {
    const git = spawnSync("git", args, { cwd: fixture, encoding: "utf8" });
    assert.equal(git.status, 0, `git ${args.join(" ")}: ${git.stderr}`);
  }
  // Stub for the first registered step: records the dispatching tier and the
  // handoff identity it received, then fails so the run can never pass.
  writeFileSync(join(fixture, "scripts/check-node-runtime.mjs"), `
    import { appendFileSync } from "node:fs";
    appendFileSync(${JSON.stringify(workloads)}, [process.env.FIXTURE_TIER, process.env.TASK_LOCAL_ID,
      process.env.TASK_PLAN_REVISION].join(" ") + "\\n");
    process.exit(1);
  `);
  const launcher = `
    out="$1"; go="$out/go"
    for tier in ${TIERS.join(" ")}; do
      (
        while [ ! -e "$go" ]; do sleep 0.005; done
        FIXTURE_TIER="$tier" "$NODE" scripts/serial-lock.mjs --resource validation --priority 2 -- \\
          "$NODE" scripts/run-tier.mjs "$tier" --allow-no-plan >"$out/$tier.out" 2>"$out/$tier.err"
        echo $? >"$out/$tier.status"
      ) &
    done
    sleep 0.3
    : >"$go"
    wait
  `;
  const failureGate = join(fixture, ".local/failure-gate");
  const context = { TASK_LOCAL_ID: admitted.id, TASK_PLAN_REVISION: "1" };
  for (let round = 1; round <= CONCURRENT_ROUNDS; round++) {
    const label = `concurrent round ${round}`;
    // A fresh pending handoff through the supported producer; the previous
    // terminal handoff is archived.
    const produced = node(["scripts/task-admission.mjs", "completion", admitted.planPath], context);
    assert.equal(produced.status, 0, `${label}: ${produced.stderr}`);
    const handoff = JSON.parse(readFileSync(join(failureGate, "completion-context.json"), "utf8"));
    assert.equal(existsSync(join(failureGate, "completion-context.claim.json")), false, `${label}: handoff must start pending`);
    rmSync(workloads, { force: true });
    const out = mkdtempSync(join(scratch, "round-"));
    const launched = spawnSync("sh", ["-c", launcher, "sh", out], {
      cwd: fixture, encoding: "utf8", timeout: 240_000,
      env: { ...baseEnv, NODE: process.execPath, SERIAL_LOCK_TIMEOUT_MS: "120000" },
    });
    assert.equal(launched.status, 0, `${label}: launcher ${launched.stderr}`);
    const runs = TIERS.map((tier) => ({
      tier,
      status: Number(readFileSync(join(out, `${tier}.status`), "utf8").trim()),
      stdout: readFileSync(join(out, `${tier}.out`), "utf8"),
      stderr: readFileSync(join(out, `${tier}.err`), "utf8"),
    }));
    const describe = runs.map((run) => `--- ${run.tier} (${run.status})\n${run.stdout}\n${run.stderr}`).join("\n");
    const claimLine = new RegExp(
      `claimed completion handoff for task ${admitted.id} revision 1 \\(test-standard\\)`);
    const claimants = runs.filter((run) => /claimed completion handoff/.test(run.stdout));
    assert.deepEqual(claimants.map((run) => run.tier), ["standard"], `${label}: exactly one claim\n${describe}`);
    assert.match(claimants[0].stdout, claimLine, `${label}\n${describe}`);
    for (const run of runs) {
      assert.notEqual(run.status, 0, `${label}: ${run.tier} must not succeed\n${describe}`);
      assert.doesNotMatch(run.stdout, /PASSED/, `${label}: ${run.tier}\n${describe}`);
      assert.doesNotMatch(run.stdout, /ad-hoc no-plan bypass/, `${label}: ${run.tier} fell back to ad-hoc\n${describe}`);
      if (run.tier === "standard") continue;
      assert.equal(run.status, 2, `${label}: ${run.tier}\n${describe}`);
      assert.match(run.stderr, /ADMISSION BLOCKED.*test-\S+ is not bound to this task.*bound to test-standard/,
        `${label}: ${run.tier}\n${describe}`);
    }
    // Only the claimant dispatched the workload, with the handoff identity.
    assert.equal(readFileSync(workloads, "utf8"), `standard ${admitted.id} 1\n`, `${label}\n${describe}`);
    const claim = JSON.parse(readFileSync(join(failureGate, "completion-context.claim.json"), "utf8"));
    const result = JSON.parse(readFileSync(join(failureGate, "completion-context.result.json"), "utf8"));
    assert.equal(claim.handoffId, handoff.handoffId, label);
    assert.equal(claim.tier, "standard", label);
    assert.equal(result.handoffId, handoff.handoffId, label);
    assert.equal(result.outcome, "FAILED", label);
  }
  rmSync(scratch, { recursive: true, force: true });
}

export function exerciseCompletionHandoffOrdering() {
  const fixture = mkdtempSync(join(tmpdir(), "completion-handoff-ordering-"));
  const sentinel = join(fixture, "workload-dispatched");
  const root = resolve(".");
  const baseEnv = {
    ...process.env, TASK_PLAN_FILE: "", TASK_LOCAL_ID: "", TASK_PLAN_REVISION: "", TASK_HANDOFF_CLAIM: "", TASK_TIER_RUN_PID: "",
    SERIAL_LOCK_HELD_PID: "", SERIAL_LOCK_HELD_RESOURCES: "", SERIAL_LOCK_FILE: "", SERIAL_LOCK_INHERITED_FILE: "",
    PATH: `${join(fixture, "bin")}:${process.env.PATH}`,
  };
  const node = (args, env = {}) => spawnSync(process.execPath, args, {
    cwd: fixture, encoding: "utf8", env: { ...baseEnv, ...env }, timeout: 120_000,
  });
  const handoffFiles = () => {
    const directory = join(fixture, ".local/failure-gate");
    return readdirSync(directory).filter((name) => name.startsWith("completion-context")).sort()
      .map((name) => [name, readFileSync(join(directory, name), "utf8")]);
  };
  try {
    for (const file of FILES) {
      mkdirSync(dirname(join(fixture, file)), { recursive: true });
      copyFileSync(join(root, file), join(fixture, file));
    }
    mkdirSync(join(fixture, ".local/tasks"), { recursive: true });
    mkdirSync(join(fixture, "bin"));
    const realPnpm = spawnSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" }).stdout.trim();
    // Any workload dispatch through pnpm is observable and never a pass.
    writeFileSync(join(fixture, "bin/pnpm"), `#!/bin/sh
if [ "$1" = "--version" ]; then exec ${JSON.stringify(realPnpm)} "$@"; fi
printf dispatched > "${sentinel}"
exit 99
`);
    chmodSync(join(fixture, "bin/pnpm"), 0o755);
    writeFileSync(join(fixture, ".local/tasks/draft.md"), DRAFT);
    const provisioned = node(["scripts/task-admission.mjs", "provision", ".local/tasks/draft.md", "--key", "ordering"]);
    assert.equal(provisioned.status, 0, provisioned.stderr);
    const admitted = JSON.parse(provisioned.stdout.trim().split("\n").at(-1));
    const context = { TASK_LOCAL_ID: admitted.id, TASK_PLAN_REVISION: "1" };

    // Producer through the supported CLI; the first handoff is pending.
    const produced = node(["scripts/task-admission.mjs", "completion", admitted.planPath], context);
    assert.equal(produced.status, 0, produced.stderr);
    const pending = handoffFiles();
    assert.deepEqual(pending.map(([name]) => name), ["completion-context.json"]);

    // Real processes: wrong tiers reject promptly before queueing (serial-lock)
    // and again under the lock (run-tier), naming the bound tier, with no claim
    // and no workload. A held validation lease proves no queue wait occurred.
    const heldLock = join(fixture, ".local/serial-validation.lock");
    writeFileSync(heldLock, `${process.pid}\n${Date.now()}\n1\n0\n\n\n\n\nvalidation\n`);
    for (const tier of ["fast", "standard-plus", "heavy"]) {
      const started = Date.now();
      const early = node(["scripts/serial-lock.mjs", "--resource", "validation", "--priority", "2", "--",
        process.execPath, "scripts/run-tier.mjs", tier, "--allow-no-plan"], { SERIAL_LOCK_TIMEOUT_MS: "60000" });
      assert.equal(early.status, 2, `${tier}: ${early.stdout}\n${early.stderr}`);
      assert.match(early.stderr, /before queueing: test-\S+ is not bound to this task.*bound to test-standard/);
      assert.doesNotMatch(early.stdout, /queued, waiting/);
      assert.ok(Date.now() - started < 30_000, "wrong-tier rejection must not wait behind the active run");
      const locked = node(["scripts/run-tier.mjs", tier, "--allow-no-plan"], { SERIAL_LOCK_HELD_RESOURCES: "validation" });
      assert.equal(locked.status, 2, `${tier}: ${locked.stderr}`);
      assert.match(locked.stderr, /ADMISSION BLOCKED: test-\S+ is not bound to this task.*bound to test-standard/);
      assert.doesNotMatch(locked.stdout, /PASSED/);
    }
    rmSync(heldLock, { force: true });
    assert.deepEqual(handoffFiles(), pending, "rejected starts must not alter the handoff");
    assert.equal(existsSync(sentinel), false, "rejected starts must not dispatch workloads");

    // Every permutation of the four-tier fan-out, with the accepted run either
    // still active or already terminal when later starts reach the lock.
    const orders = permutations(TIERS);
    assert.equal(orders.length, 24);
    const script = `
      import assert from "node:assert/strict";
      import { readdirSync, readFileSync } from "node:fs";
      import {
        claimCompletionHandoff, finishCompletionHandoff, inspectCompletionHandoff, publishCompletionHandoff,
      } from "./scripts/lib/task-admission.mjs";
      const orders = ${JSON.stringify(orders)};
      const admitted = ${JSON.stringify(admitted)};
      const planPath = ${JSON.stringify(join(fixture, admitted.planPath))};
      const locked = { SERIAL_LOCK_HELD_RESOURCES: "validation" };
      const snapshot = () => readdirSync(".local/failure-gate").filter((n) => n.startsWith("completion-context"))
        .sort().map((n) => [n, readFileSync(".local/failure-gate/" + n, "utf8")]);
      let first = true;
      for (const [index, order] of orders.entries()) {
        if (!first) publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" });
        first = false;
        const finishEarly = index % 2 === 1;
        let accepted = null;
        const outcomes = [];
        for (const tier of order) {
          // Read-only pre-check never changes records, then authoritative claim.
          const before = snapshot();
          let pre = null;
          try { pre = inspectCompletionHandoff(tier, locked).decision; } catch (error) { pre = "reject"; }
          assert.deepEqual(snapshot(), before, "pre-check must be read-only");
          try {
            const decision = claimCompletionHandoff(tier, locked);
            assert.equal(decision.decision, "accept", "no start may fall back to ad-hoc while a handoff exists");
            assert.equal(pre, "accept");
            assert.equal(accepted, null, "exactly one run may be accepted");
            assert.equal(tier, "standard");
            assert.equal(decision.env.TASK_LOCAL_ID, admitted.id);
            assert.equal(decision.env.TASK_PLAN_REVISION, "1");
            accepted = decision;
            outcomes.push([tier, "accept"]);
            if (finishEarly) finishCompletionHandoff(decision.claim, "PASSED");
          } catch (error) {
            if (error instanceof assert.AssertionError) throw error;
            assert.equal(pre, "reject", tier + ": pre-check and locked decision must agree");
            assert.match(error.message, tier === "standard" ? /Duplicate start/ :
              /is not bound to this task.*bound to test-standard/);
            outcomes.push([tier, "reject"]);
          }
        }
        assert.ok(accepted, order.join(",") + ": the bound tier must be accepted");
        assert.equal(outcomes.filter(([, d]) => d === "reject").length, 3, order.join(","));
        // A repeated bound-tier start is a duplicate while active or after its result.
        assert.throws(() => claimCompletionHandoff("standard", locked), /Duplicate start/);
        if (!finishEarly) {
          assert.throws(() => publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" }),
            /claimed by an active test-standard run/);
          finishCompletionHandoff(accepted.claim, "FAILED");
          assert.throws(() => claimCompletionHandoff("standard", locked), /terminal result .FAILED.*new completion request/);
        }
        for (const tier of ["fast", "standard-plus", "heavy"]) {
          assert.throws(() => claimCompletionHandoff(tier, locked), /not bound to this task/);
        }
      }
      console.log("ORDERINGS " + orders.length);
    `;
    const ordering = node(["--input-type=module", "-e", script]);
    assert.equal(ordering.status, 0, `${ordering.stdout}\n${ordering.stderr}`);
    assert.match(ordering.stdout, /ORDERINGS 24/);

    exerciseConcurrentFanOut({ fixture, node, admitted, baseEnv });

    // A repeated real bound-tier start after the terminal result is rejected
    // under the lock without running any workload.
    const repeated = node(["scripts/run-tier.mjs", "standard", "--allow-no-plan"], { SERIAL_LOCK_HELD_RESOURCES: "validation" });
    assert.equal(repeated.status, 2, repeated.stderr);
    assert.match(repeated.stderr, /Duplicate start: test-standard .*terminal result/);
    assert.equal(existsSync(sentinel), false);

    // Stale, tampered, unreadable and interrupted records fail closed for every tier.
    const failClosed = `
      import assert from "node:assert/strict";
      import { spawn, spawnSync } from "node:child_process";
      import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
      import {
        claimCompletionHandoff, COMPLETION_CLAIM, COMPLETION_CONTEXT, COMPLETION_RESULT,
        inspectCompletionHandoff, publishCompletionHandoff, readCompletionHandoff,
      } from "./scripts/lib/task-admission.mjs";
      const admitted = ${JSON.stringify(admitted)};
      const planPath = ${JSON.stringify(join(fixture, admitted.planPath))};
      const locked = { SERIAL_LOCK_HELD_RESOURCES: "validation" };
      const tiers = ${JSON.stringify(TIERS)};
      const rejectAll = (pattern) => {
        for (const tier of tiers) {
          assert.throws(() => inspectCompletionHandoff(tier, locked), tier === "standard" ? pattern : /./);
          assert.throws(() => claimCompletionHandoff(tier, locked));
        }
      };
      // Fresh pending handoff (previous one finished above).
      const handoff = publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" });
      assert.throws(() => publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" }), /EEXIST/);
      const original = readFileSync(COMPLETION_CONTEXT, "utf8");
      // Runners nested inside another supervised tier run (for example a
      // plan-bound run's ad-hoc fixture) neither claim nor get rejected, and
      // leave the handoff untouched. A forged runner reference does not.
      mkdirSync("scripts/fixture-bin", { recursive: true });
      writeFileSync("scripts/fixture-bin/run-tier.mjs", \`
        import { spawnSync } from "node:child_process";
        if (process.argv[2] === "sleep") setTimeout(() => {}, 20000);
        else {
          const child = spawnSync(process.execPath, ["--input-type=module", "-e",
            'import { claimCompletionHandoff, inspectCompletionHandoff } from "./scripts/lib/task-admission.mjs";' +
            'const env = { ...process.env, SERIAL_LOCK_HELD_RESOURCES: "validation" };' +
            'console.log(inspectCompletionHandoff("heavy", env).decision, claimCompletionHandoff("standard", env).decision);'],
            { encoding: "utf8", env: { ...process.env, TASK_TIER_RUN_PID: String(process.pid) } });
          process.stdout.write(child.stdout + child.stderr);
          process.exit(child.status ?? 1);
        }
      \`);
      const nested = spawnSync(process.execPath, ["scripts/fixture-bin/run-tier.mjs"], { encoding: "utf8" });
      assert.equal(nested.status, 0, nested.stdout);
      assert.match(nested.stdout, /^nested nested/);
      assert.equal(readFileSync(COMPLETION_CONTEXT, "utf8"), original);
      assert.equal(existsSync(COMPLETION_CLAIM), false, "nested runners must not claim the handoff");
      const unrelated = spawn(process.execPath, ["scripts/fixture-bin/run-tier.mjs", "sleep"], { stdio: "ignore" });
      try {
        for (let i = 0; i < 100 && !existsSync("/proc/" + unrelated.pid + "/cmdline"); i++) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 200));
        for (const forged of [String(unrelated.pid), String(process.pid), "1", "not-a-pid"]) {
          assert.throws(() => inspectCompletionHandoff("heavy", { ...locked, TASK_TIER_RUN_PID: forged }), /not bound to this task/);
          assert.equal(claimCompletionHandoff("standard", { ...locked, TASK_TIER_RUN_PID: forged }).decision, "accept");
          rmSync(COMPLETION_CLAIM);
        }
      } finally {
        unrelated.kill("SIGKILL");
      }
      // Tampered: revision no longer matches the seal.
      writeFileSync(COMPLETION_CONTEXT, JSON.stringify({ ...handoff, revision: 2 }));
      rejectAll(/stale or no longer matches its sealed binding/);
      // Tampered: plan path no longer matches the reservation.
      writeFileSync(COMPLETION_CONTEXT, JSON.stringify({ ...handoff, planPath: planPath + ".other" }));
      rejectAll(/stale/);
      // Corrupt / malformed / retired one-shot format.
      writeFileSync(COMPLETION_CONTEXT, "{");
      rejectAll(/corrupt/);
      writeFileSync(COMPLETION_CONTEXT, JSON.stringify({ ...handoff, tier: "turbo" }));
      rejectAll(/malformed or tampered/);
      writeFileSync(COMPLETION_CONTEXT, JSON.stringify({ planPath, id: admitted.id, revision: 1, tier: "standard" }));
      rejectAll(/retired one-shot format/);
      // Unreadable.
      writeFileSync(COMPLETION_CONTEXT, original);
      chmodSync(COMPLETION_CONTEXT, 0o000);
      let unreadable = true;
      try { readFileSync(COMPLETION_CONTEXT); unreadable = false; } catch {}
      if (unreadable) rejectAll(/unreadable/);
      chmodSync(COMPLETION_CONTEXT, 0o600);
      // Claim that does not belong to this handoff.
      writeFileSync(COMPLETION_CLAIM, JSON.stringify({ version: 2, handoffId: "00000000-0000-4000-8000-000000000000",
        runToken: "00000000-0000-4000-8000-000000000001", tier: "standard", pid: 1, ticks: "1" }));
      rejectAll(/claim does not match/);
      rmSync(COMPLETION_CLAIM);
      // Orphan result without its handoff (interrupted archival) fails closed.
      renameSync(COMPLETION_CONTEXT, COMPLETION_CONTEXT + ".hidden");
      writeFileSync(COMPLETION_RESULT, JSON.stringify({ handoffId: handoff.handoffId }));
      rejectAll(/without its handoff/);
      rmSync(COMPLETION_RESULT);
      renameSync(COMPLETION_CONTEXT + ".hidden", COMPLETION_CONTEXT);
      // A superseded unclaimed revision is archived by the producer; the newer
      // request then fails closed until it matches the current seal.
      const next = publishCompletionHandoff({ planPath, id: admitted.id, revision: 2, tier: "standard" });
      assert.equal(existsSync(".local/failure-gate/completion-history/" + handoff.handoffId + "/handoff.json"), true);
      assert.equal(readCompletionHandoff().handoff.handoffId, next.handoffId);
      rejectAll(/stale/);
      // A killed claimant leaves no result: duplicates stay rejected, and the
      // next request records a non-passing INTERRUPTED outcome before archival.
      rmSync(COMPLETION_CONTEXT);
      const live = publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" });
      const killed = spawnSync(process.execPath, ["--input-type=module", "-e",
        'import { claimCompletionHandoff } from "./scripts/lib/task-admission.mjs";' +
        'claimCompletionHandoff("standard", { SERIAL_LOCK_HELD_RESOURCES: "validation" });' +
        'process.kill(process.pid, "SIGKILL");'], { encoding: "utf8" });
      assert.equal(killed.signal, "SIGKILL", killed.stderr);
      assert.throws(() => claimCompletionHandoff("standard", locked), /already claimed/);
      publishCompletionHandoff({ planPath, id: admitted.id, revision: 1, tier: "standard" });
      const archived = JSON.parse(readFileSync(".local/failure-gate/completion-history/" + live.handoffId + "/result.json", "utf8"));
      assert.equal(archived.outcome, "INTERRUPTED");
      console.log("FAIL-CLOSED OK");
    `;
    const closed = node(["--input-type=module", "-e", failClosed]);
    assert.equal(closed.status, 0, `${closed.stdout}\n${closed.stderr}`);
    assert.match(closed.stdout, /FAIL-CLOSED OK/);
    assert.equal(existsSync(sentinel), false, "no handoff decision may dispatch a workload");
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}
