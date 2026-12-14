#!/usr/bin/env node
import "./private-fixture-root.mjs";
/** Disposable maintenance fixtures; never allocate into the live task ledger. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CONTRACT_FILES, sha256 } from "../lib/task-admission.mjs";

const root = resolve(".");
const fixture = mkdtempSync(join(tmpdir(), "task-admission-"));
const workloadSentinel = join(fixture, "workload-dispatched");
const files = [
  "scripts/task-admission.mjs", "scripts/lib/task-admission.mjs",
  "scripts/lib/tier-lock-check.mjs", "scripts/lib/failure-baseline.mjs",
  "scripts/check-failure-gate.mjs", "scripts/check-regression-guard.mjs", "scripts/new-plan.mjs",
  "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs", "scripts/validation-steps.mjs",
  "scripts/owned-command.mjs", "scripts/owned-worker.py", "scripts/lib/owned-worker.mjs",
  "scripts/lib/worker-proof.mjs",
  "scripts/lib/recovery-evidence.mjs",
  "scripts/lib/lease-recovery.mjs", "scripts/lib/proof-retention.mjs", "scripts/lib/serial-lock-owner-recovery.mjs",
  "docs/validation/admission-contracts.json", "docs/validation/failure-baseline.json",
  ".agents/skills/failure-gate-unified/PACKAGE-MANIFEST.json",
  ...Object.values(CONTRACT_FILES).flat(),
];
function cli(args, env = {}) {
  return spawnSync(process.execPath, ["scripts/task-admission.mjs", ...args], {
    cwd: fixture, encoding: "utf8", env: {
      ...process.env, TASK_PLAN_FILE: "", TASK_LOCAL_ID: "", TASK_PLAN_REVISION: "",
      PATH: `${join(fixture, "bin")}:${process.env.PATH}`, ...env,
    },
    timeout: 45_000,
  });
}
function lastJson(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim().split("\n").at(-1));
}
function treeBytes(directory) {
  return readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => [entry.name, entry.isDirectory()
      ? treeBytes(join(directory, entry.name)) : readFileSync(join(directory, entry.name), "utf8")]);
}
function admissionState() {
  const directory = join(fixture, ".local/failure-gate");
  const transport = join(directory, "completion-context.json");
  return {
    claims: treeBytes(join(directory, "claims")),
    tasks: treeBytes(join(directory, "tasks")),
    contracts: treeBytes(join(directory, "contracts")),
    plans: treeBytes(join(fixture, ".local/tasks")),
    transport: existsSync(transport) ? readFileSync(transport, "utf8") : null,
  };
}
function rejectedUnchanged(args, env, error) {
  const before = admissionState();
  const result = cli(args, env);
  assert.equal(result.status, 2, `${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, error);
  assert.deepEqual(admissionState(), before, "rejection must preserve claims, reservations, history, publication and transport");
  assert.equal(existsSync(workloadSentinel), false, "rejection must not dispatch workloads");
}
const draft = `# Polling fixture
**Draft status:** UNADMITTED_NATIVE_DRAFT
## What & Why
Repair a delayed persistence observation in the owning integration test only.
## Steps
1. Retry empty results and assert eventual success and bounded absence.
## Pre-existing failures to ignore
None known at plan time. Treat every failure as a potential regression.
## Validation
**Command:** \`test-standard\`
**Why:** The standard workload exercises the changed integration test.
**Do not escalate:** Use only the bound standard tier.
## Validation tier
standard
## Regression Guard
**Self-satisfying** — the whole task repairs integration assertions; exercise empty then matching and always-empty observations in the owning suite.
`;
try {
  for (const file of files) {
    const destination = join(fixture, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(root, file), destination);
  }
  mkdirSync(join(fixture, ".local/tasks"), { recursive: true });
  mkdirSync(join(fixture, "bin"));
  const realPnpm = spawnSync("sh", ["-c", "command -v pnpm"], { encoding: "utf8" });
  assert.equal(realPnpm.status, 0, "the real pnpm must remain available to host preflight");
  writeFileSync(join(fixture, "bin/pnpm"), `#!/bin/sh
if [ "$1" = "--version" ]; then exec ${JSON.stringify(realPnpm.stdout.trim())} "$@"; fi
printf dispatched > "${workloadSentinel}"
exit 99
`);
  chmodSync(join(fixture, "bin/pnpm"), 0o755);
  writeFileSync(join(fixture, ".local/tasks/draft.md"), draft);
  const admitted = lastJson(cli(["provision", ".local/tasks/draft.md", "--key", "fixture"]));
  assert.match(admitted.id, /^[0-9a-f-]{36}$/);
  const context = { TASK_LOCAL_ID: admitted.id, TASK_PLAN_REVISION: "1" };
  const path = join(fixture, admitted.planPath);
  const sealed = readFileSync(path, "utf8");
  assert.equal(lastJson(cli(["provision", ".local/tasks/draft.md", "--key", "fixture"])).id, admitted.id);
   for (const invalidContext of [
     {}, { TASK_LOCAL_ID: admitted.id }, { TASK_PLAN_REVISION: "1" },
     { ...context, TASK_LOCAL_ID: "00000000-0000-0000-0000-000000000000" },
     { ...context, TASK_PLAN_REVISION: "2" },
   ]) {
     for (const operation of ["check", "completion", "focused"]) {
       rejectedUnchanged([operation, admitted.planPath], invalidContext, /TASK_LOCAL_ID \/ TASK_PLAN_REVISION/);
     }
   }
   assert.equal(lastJson(cli(["check", admitted.planPath], context)).revision, 1);
  const resolver = (env = {}) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { resolveTaskCompletionSelection, assertTierLock } from "./scripts/lib/tier-lock-check.mjs";
    const selected = resolveTaskCompletionSelection(${JSON.stringify(admitted.planPath)});
    if (!selected.ok) { console.error(selected.error); process.exit(2); }
    const wrong = assertTierLock({planFile:${JSON.stringify(admitted.planPath)},requestedTier:"heavy"});
    if (wrong.ok) process.exit(9);
    console.log(JSON.stringify(selected.commandIds));
   `], { cwd: fixture, encoding: "utf8", env: { ...process.env, TASK_LOCAL_ID: "", TASK_PLAN_REVISION: "", ...env }, timeout: 10_000 });
  assert.notEqual(resolver().status, 0, "missing context must deny dispatch");
  assert.equal(resolver(context).status, 0);
  assert.notEqual(resolver({ ...context, TASK_PLAN_REVISION: "2" }).status, 0);
  const resumeFixtureId = "11111111-1111-4111-8111-111111111111";
  rejectedUnchanged(["completion", admitted.planPath, "--retry-step", "test"], context, /diagnostics cannot/);
  rejectedUnchanged(["completion", admitted.planPath, "--resume"], context, /recorded attempt ID/);
  lastJson(cli(["completion", admitted.planPath, "--resume", resumeFixtureId], context));
   rejectedUnchanged(["completion", admitted.planPath], {}, /TASK_LOCAL_ID \/ TASK_PLAN_REVISION/);
   rejectedUnchanged(["completion", admitted.planPath], context, /EEXIST/);
  const transport = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { claimCompletionHandoff, finishCompletionHandoff, inspectCompletionHandoff } from "./scripts/lib/task-admission.mjs";
    const locked = { SERIAL_LOCK_HELD_RESOURCES: "validation" };
    assert.throws(()=>inspectCompletionHandoff("heavy"), /test-heavy is not bound to this task.*bound to test-standard/);
    assert.throws(()=>claimCompletionHandoff("standard", {}), /validation lock/);
    const accepted=claimCompletionHandoff("standard", locked);
    assert.equal(accepted.env.VALIDATION_RESUME_ATTEMPT, ${JSON.stringify(resumeFixtureId)});
    assert.equal(accepted.env.TASK_LOCAL_ID,${JSON.stringify(admitted.id)});
    assert.throws(()=>claimCompletionHandoff("standard", locked), /Duplicate start.*already claimed/);
    finishCompletionHandoff(accepted.claim, "FAILED");
    assert.throws(()=>claimCompletionHandoff("standard", locked), /terminal result .FAILED.*new completion request/);
  `], {cwd:fixture,encoding:"utf8",timeout:10_000,env:{...process.env,TASK_TIER_RUN_PID:"",TASK_HANDOFF_CLAIM:""}});
  assert.equal(transport.status, 0, transport.stderr);
   // Workload drift cannot turn an existing seal into a successful provision.
   const manifest = join(fixture, "scripts/validation-steps.mjs");
   const manifestBytes = readFileSync(manifest, "utf8");
   writeFileSync(manifest, manifestBytes + "\n// Fixture workload drift\n");
   rejectedUnchanged(["provision", ".local/tasks/draft.md", "--key", "fixture"], {}, /workload changed.*supported amendment/);
   writeFileSync(manifest, manifestBytes);
   // Simulate interruption between sealing, snapshots and publication. Reuse
   // must complete missing snapshots and publication without changing history.
   const pins = JSON.parse(readFileSync(join(fixture, "docs/validation/admission-contracts.json"), "utf8"));
   const snapshot = join(fixture, ".local/failure-gate/contracts", pins.failureGate, CONTRACT_FILES.failureGate[1]);
   const snapshotBytes = readFileSync(snapshot, "utf8");
   const beforeRecovery = admissionState();
   rmSync(snapshot);
   rmSync(path);
   const recoveredRetry = lastJson(cli(["provision", ".local/tasks/draft.md", "--key", "fixture"]));
   assert.equal(recoveredRetry.id, admitted.id);
   assert.equal(recoveredRetry.revision, 1);
   assert.equal(recoveredRetry.reused, true);
   assert.deepEqual(admissionState(), beforeRecovery);
   assert.equal(readFileSync(snapshot, "utf8"), snapshotBytes);
   // Existing conflicting evidence must never be overwritten as "recovery".
   writeFileSync(snapshot, snapshotBytes + "\nConflicting fixture snapshot\n");
   rejectedUnchanged(["provision", ".local/tasks/draft.md", "--key", "fixture"], {}, /snapshot differs.*recover the exact snapshot/);
   assert.equal(readFileSync(snapshot, "utf8"), snapshotBytes + "\nConflicting fixture snapshot\n");
   writeFileSync(snapshot, snapshotBytes);
  writeFileSync(path, sealed + "\nTampered\n");
   assert.notEqual(cli(["check", admitted.planPath], context).status, 0);
  assert.notEqual(resolver(context).status, 0);
  lastJson({ ...cli(["restore", admitted.planPath]), stdout: "{}" });
  assert.equal(readFileSync(path, "utf8"), sealed);
  // Both validation repair entrypoints must preserve even damaged sealed bytes;
  // complete plans alone cannot expose a misplaced repair-loop guard.
  const damaged = sealed.replace("## Pre-existing failures to ignore", "## Removed baseline");
  writeFileSync(path, damaged);
  for (const script of ["check-failure-gate.mjs", "check-regression-guard.mjs"]) {
    const result = spawnSync(process.execPath, [`scripts/${script}`, "--fix-stub"], {
      cwd: fixture, env: { ...process.env, TASK_PLAN_FILE: admitted.planPath }, encoding: "utf8",
    });
    assert.equal(result.status, 0);
    assert.equal(readFileSync(path, "utf8"), damaged);
  }
  assert.equal(cli(["restore", admitted.planPath]).status, 0);
  const candidate = join(fixture, ".local/tasks/candidate.md");
  writeFileSync(candidate, sealed.replace("**Self-satisfying**", "**Deferred**"));
  assert.notEqual(cli(["amend", admitted.planPath, "--candidate", candidate, "--reason", "invalid fixture"]).status, 0);
  assert.equal(readFileSync(path, "utf8"), sealed);
  assert.equal(readdirSync(join(fixture, ".local/tasks")).some((name) => name.endsWith(".candidate.md")), false);
  const records = join(fixture, ".local/failure-gate/tasks", admitted.id, "revisions");
  assert.deepEqual(readdirSync(records), ["1.json"]);
  const normal = [
    "**Covers:** Incomplete candidate metadata must reject before sealing.",
    "**Test location:** scripts/test/task-admission.test.mjs",
    "**What it checks:** Rejected candidates retain the old seal and reservation.",
  ];
  const guardPlan = (content, guard) => content.replace(/## Regression Guard[\s\S]*$/, `## Regression Guard\n${guard}\n`);
  const invalid = [];
  for (const suffix of [
    "**Command:** `test-heavy`\n",
    "**Why:** The command is deliberately repeated below.\n**Command:** `test-standard`\n",
    "**Command:**\n",
  ]) {
    invalid.push({
      name: `duplicate Validation command ${JSON.stringify(suffix)}`,
      content: draft.replace("**Command:** `test-standard`\n", "**Command:** `test-standard`\n" + suffix),
      error: /exactly one \*\*Command:\*\*/,
    });
  }
  for (const switchLabel of ["Do not escalate:", "Do not switch tiers:"]) {
    const content = draft.replace("Do not escalate:", switchLabel);
    for (const blank of ["", " \t ", "\n \t \n"]) {
      for (const label of ["Why:", switchLabel]) {
        invalid.push({
          name: `empty Validation ${label} ${JSON.stringify(blank)}`,
          content: content.replace(new RegExp(`(\\*\\*${label}\\*\\*)[^\\r\\n]*`), `$1${blank}`),
          error: /Validation requires non-empty, non-placeholder/,
        });
      }
    }
  }
  for (const blank of ["", " \t "]) {
    invalid.push({ name: `all fields blank ${JSON.stringify(blank)}`, content: guardPlan(draft, normal.map((line) => line.slice(0, line.indexOf("**", 2) + 2) + blank).join("\n")), error: /non-empty/ });
    for (const [index, field] of normal.entries()) {
      const fields = [...normal];
      fields[index] = field.slice(0, field.indexOf("**", 2) + 2) + blank;
      invalid.push({ name: `blank field ${index} ${JSON.stringify(blank)}`, content: guardPlan(draft, fields.join("\n")), error: /non-empty/ });
    }
  }
  for (const ownership of ["Ignored baseline", "Owned baseline repair"]) {
    for (const declaration of [
      `- **${ownership}:** BASE-FIXTURE — fixture-suite › exact test; match only this signature: expected signature.`,
      `- **${ownership}:** — fixture-suite › exact test; match only this signature: expected signature.`,
      `- **${ownership}:** \`\` — fixture-suite › exact test; match only this signature: expected signature.`,
      `- **${ownership}:** \`BASE-FIXTURE\``,
      `- **${ownership}:** \`BASE-FIXTURE\` — fixture-suite › exact test; expected signature.`,
      `**${ownership}:** BASE-FIXTURE — malformed declaration`,
      `+ **${ownership}:** BASE-FIXTURE — malformed declaration`,
      `- ${ownership}: BASE-FIXTURE — malformed declaration`,
    ]) {
      invalid.push({ name: declaration, content: draft.replace("None known at plan time. Treat every failure as a potential regression.", declaration), error: /without a valid/ });
    }
  }
  const rejectedDraft = join(fixture, ".local/tasks/rejected.md");
  const claimPath = join(fixture, ".local/failure-gate/claims", `${sha256("incomplete")}.json`);
  const taskRoot = join(fixture, ".local/failure-gate/tasks", admitted.id);
  const oldReservation = readFileSync(join(taskRoot, "reservation.json"), "utf8");
  const oldRevision = readFileSync(join(records, "1.json"), "utf8");
  let failedClaim;
  let failedReservation;
  for (const item of invalid) {
    writeFileSync(rejectedDraft, item.content);
    if (/duplicate Validation|empty Validation/.test(item.name)) {
      const strict = spawnSync(process.execPath, ["scripts/check-failure-gate.mjs"], {
        cwd: fixture, encoding: "utf8", timeout: 10_000,
        env: { ...process.env, TASK_PLAN_FILE: rejectedDraft },
      });
      assert.equal(strict.status, 1, `${item.name}\n${strict.stderr}`);
      assert.match(strict.stderr, item.error);
      assert.equal(readFileSync(rejectedDraft, "utf8"), item.content, "strict guard must be read-only");
    }
    const rejected = cli(["provision", ".local/tasks/rejected.md", "--key", "incomplete"]);
    assert.equal(rejected.status, 2, `${item.name}\n${rejected.stdout}\n${rejected.stderr}`);
    assert.match(rejected.stderr, item.error, item.name);
    const claim = readFileSync(claimPath, "utf8");
    failedClaim ??= claim;
    assert.equal(claim, failedClaim, "failed retry must retain its identity");
    const reservationRoot = join(fixture, ".local/failure-gate/tasks", JSON.parse(claim).id);
    const reservation = readFileSync(join(reservationRoot, "reservation.json"), "utf8");
    failedReservation ??= reservation;
    assert.equal(reservation, failedReservation);
    assert.deepEqual(readdirSync(join(reservationRoot, "revisions")), []);
    assert.equal(readdirSync(join(fixture, ".local/tasks")).includes(`${JSON.parse(claim).id}.md`), false);
    // A conflicting candidate tier must not alter the old standard binding.
    const amendment = item.content.replace(/^.*UNADMITTED_NATIVE_DRAFT.*\n/m, "")
      .replace("test-standard", "test-fast").replace("## Validation tier\nstandard", "## Validation tier\nfast");
    writeFileSync(candidate, `<!-- failure-gate-id: ${admitted.id} -->\n${amendment}`);
    const rejectedAmendment = cli(["amend", admitted.planPath, "--candidate", candidate, "--reason", item.name]);
    assert.equal(rejectedAmendment.status, 2, `${item.name}\n${rejectedAmendment.stderr}`);
    assert.match(rejectedAmendment.stderr, item.error);
    assert.equal(readFileSync(path, "utf8"), sealed);
    assert.equal(readFileSync(join(taskRoot, "reservation.json"), "utf8"), oldReservation);
    assert.deepEqual(readdirSync(records), ["1.json"]);
    assert.equal(readFileSync(join(records, "1.json"), "utf8"), oldRevision);
    assert.equal(JSON.parse(oldRevision).tier, "standard");
    assert.equal(existsSync(workloadSentinel), false, "rejected candidates must not dispatch workloads");
    assert.equal(readdirSync(join(fixture, ".local/tasks")).some((name) => name.endsWith(".candidate.md")), false);
  }
  // Correcting the draft reuses the consumed reservation rather than a new ID.
  writeFileSync(rejectedDraft, guardPlan(draft, normal.join("\n")));
  const fixed = lastJson(cli(["provision", ".local/tasks/rejected.md", "--key", "incomplete"]));
  assert.equal(fixed.id, JSON.parse(failedClaim).id);
  assert.equal(fixed.revision, 1);
  // Baseline positive controls use only this fixture's catalog.
  writeFileSync(join(fixture, "docs/validation/failure-baseline.json"), JSON.stringify({
    version: 1, records: [{
      id: "BASE-FIXTURE", suite: "fixture-suite", test: "exact test", signature: "expected signature",
      status: "active", authority: "authoritative", evidenceDate: "2020-01-01",
      owner: "fixture", reviewDeadline: "2099-12-31",
    }],
  }));
  const controls = [
    guardPlan(draft, normal.join("\n")),
    guardPlan(draft, normal.map((field) => field.replace("** ", "**\n  **Detail:** ")).join("\n")),
    draft,
    guardPlan(draft, "**N/A**\n**Why N/A:** The affected feature is entirely removed, leaving no recurrence path."),
    ...["Ignored baseline", "Owned baseline repair"].map((ownership) => draft.replace(
      "None known at plan time. Treat every failure as a potential regression.",
      `- **${ownership}:** \`BASE-FIXTURE\` — fixture-suite › exact test; match only this signature: expected signature.`,
    )),
    draft.replace("None known at plan time.", "The ignored baseline discussion is ordinary prose. An owned baseline repair is not declared here."),
  ];
  const validationFields = [
    "**Command:** `test-standard`",
    "**Why:** Standard exercises the plan guards.",
    "**Do not switch tiers:** Retain the standard binding.",
  ];
  // Every field order must survive strict checking, provisioning and amendment.
  for (const first of [0, 1, 2]) {
    for (const second of [0, 1, 2].filter((index) => index !== first)) {
      const third = 3 - first - second;
      controls.push(draft.replace(/## Validation\n[\s\S]*?(?=## Validation tier)/,
        `## Validation\n\n${[first, second, third].map((index) => validationFields[index]).join("\n")}\n\n`));
    }
  }
  controls.push(draft
    .replace("**Why:** ", "**Why:**\n  ")
    .replace("**Do not escalate:** ", "**Do not escalate:**\n  "));
  for (const [index, content] of controls.entries()) {
    const controlDraft = `.local/tasks/control-${index}.md`;
    writeFileSync(join(fixture, controlDraft), content);
    const provisioned = lastJson(cli(["provision", controlDraft, "--key", `control-${index}`]));
    const controlPath = join(fixture, provisioned.planPath);
    const controlSeal = readFileSync(controlPath, "utf8");
     const controlContext = { TASK_LOCAL_ID: provisioned.id, TASK_PLAN_REVISION: "1" };
     assert.equal(lastJson(cli(["check", provisioned.planPath], controlContext)).revision, 1);
     if (index === 4) {
       const catalogPath = join(fixture, "docs/validation/failure-baseline.json");
       const catalog = readFileSync(catalogPath, "utf8");
       const expired = JSON.parse(catalog);
       expired.records[0].reviewDeadline = "2020-01-02";
       for (const changed of [{ version: 1, records: [] }, expired]) {
         writeFileSync(catalogPath, JSON.stringify(changed));
         rejectedUnchanged(["provision", controlDraft, "--key", `control-${index}`], {}, /supported amendment/);
       }
       writeFileSync(catalogPath, catalog);
       assert.equal(lastJson(cli(["provision", controlDraft, "--key", `control-${index}`])).reused, true);
     }
    writeFileSync(candidate, controlSeal.replace("# Polling fixture", "# Amended polling fixture"));
    const roundTrip = lastJson(cli(["amend", provisioned.planPath, "--candidate", candidate, "--reason", "valid form round trip"]));
    assert.equal(roundTrip.id, provisioned.id);
    assert.equal(roundTrip.revision, 2);
    assert.equal(roundTrip.tier, "standard");
    assert.equal(readFileSync(controlPath, "utf8"), readFileSync(candidate, "utf8"));
     assert.equal(lastJson(cli(["check", provisioned.planPath], { ...controlContext, TASK_PLAN_REVISION: "2" })).revision, 2);
  }
  copyFileSync(join(root, "docs/validation/failure-baseline.json"), join(fixture, "docs/validation/failure-baseline.json"));
  console.log(`PASS incomplete declaration maintenance: ${invalid.length} provision/amend rejections; ${controls.length} valid form round trips; retained reservations, seals, tiers and history`);
  writeFileSync(candidate, sealed.replace("test-standard", "test-fast").replace("## Validation tier\nstandard", "## Validation tier\nfast"));
  const amended = lastJson(cli(["amend", admitted.planPath, "--candidate", candidate, "--reason", "Explicit fixture-only tier amendment"]));
  assert.equal(amended.id, admitted.id);
  assert.equal(amended.revision, 2);
  assert.equal(amended.tier, "fast");
  assert.equal(readdirSync(join(fixture, ".local/tasks")).some((name) => name.endsWith(".candidate.md")), false);
  assert.notEqual(resolver(context).status, 0, "old context must be rejected after amendment");
   for (const operation of ["check", "completion", "focused"]) {
     rejectedUnchanged([operation, admitted.planPath], context, /TASK_LOCAL_ID \/ TASK_PLAN_REVISION/);
   }
   const fresh = { ...context, TASK_PLAN_REVISION: "2" };
   assert.equal(lastJson(cli(["check", admitted.planPath], fresh)).revision, 2);
   const freshCompletion = lastJson(cli(["completion", admitted.planPath], fresh));
   assert.equal(freshCompletion.revision, 2);
   assert.equal(freshCompletion.boundTier, "fast");
   const pendingPath = join(fixture, ".local/failure-gate/completion-context.json");
   const pending = JSON.parse(readFileSync(pendingPath, "utf8"));
   assert.equal(pending.id, admitted.id);
   assert.equal(pending.revision, 2);
   assert.equal(pending.tier, "fast");
   rejectedUnchanged(["completion", admitted.planPath], context, /TASK_LOCAL_ID \/ TASK_PLAN_REVISION/);
  const normative = join(fixture, CONTRACT_FILES.failureGate[1]);
  writeFileSync(normative, readFileSync(normative, "utf8") + "\nChanged reference\n");
   assert.notEqual(cli(["check", admitted.planPath], fresh).status, 0, "reference-only contract drift must fail");
  // A rejected admission consumes its reservation and retries reuse it.
  writeFileSync(join(fixture, ".local/tasks/bad.md"), draft.replace("## Steps", "## Missing Steps"));
  assert.notEqual(cli(["provision", ".local/tasks/bad.md", "--key", "bad"]).status, 0);
  // Restore the pin input, then make an invalid candidate past reservation.
  copyFileSync(join(root, CONTRACT_FILES.failureGate[1]), normative);
  assert.notEqual(cli(["provision", ".local/tasks/bad.md", "--key", "bad"]).status, 0);
  const claims = join(fixture, ".local/failure-gate/claims");
  assert.equal(readdirSync(claims).length, 3 + controls.length);
  writeFileSync(join(fixture, ".local/tasks/bad.md"), draft);
  const recovered = lastJson(cli(["provision", ".local/tasks/bad.md", "--key", "bad"]));
  assert.notEqual(recovered.id, admitted.id);
  // Recovery is neither an admission amendment nor a validation completion.
  // A missing historical publisher must deny safety without touching the ledger.
  const beforeOwnerRecovery = admissionState();
  const recoveryLock = join(fixture, ".local/serial-validation.lock");
  const recoveryToken = "private-admission-recovery";
  const missingState = join(`${recoveryLock}.workers`, sha256(recoveryToken), "state.json");
  const recoveryLease = `987654321\n1\n5\n1\n${recoveryToken}\n987654322\n2\n${missingState}\nvalidation\n`;
  writeFileSync(recoveryLock, recoveryLease, { mode: 0o600 });
  const ownerResult = spawnSync(process.execPath, [
    "scripts/serial-lock.mjs", "--owner-recover", "--resource", "validation",
    "--lease-sha256", sha256(recoveryLease), "--task-reference", "#2400",
    "--reason", "Private admission invariant check",
    "--environment-evidence", "Owner-authorized private fixture only",
  ], { cwd: fixture, encoding: "utf8", timeout: 15_000,
    env: { PATH: process.env.PATH, HOME: fixture, TMPDIR: fixture } });
  assert.equal(ownerResult.status, 4, ownerResult.stdout + ownerResult.stderr);
  assert.equal(JSON.parse(ownerResult.stdout.trim()).status, "capability-denied");
  assert.equal(JSON.parse(ownerResult.stdout.trim()).validationPass, false);
  assert.deepEqual(admissionState(), beforeOwnerRecovery, "owner recovery mutated identities, seals, bindings or history");
  assert.equal(readFileSync(recoveryLock, "utf8"), recoveryLease);
  assert.equal(lastJson(cli(["check", admitted.planPath], fresh)).revision, 2,
    "read-only admission must remain usable without releasing resource exclusion");
  assert.equal(resolver(fresh).status, 0, "read-only bound selection and wrong-tier rejection must remain intact");
   // A second real scaffolder wins immediately before the first writer's
   // filesystem call. This deterministically exercises the old check/write race.
   const scaffold = (slug, why, extraArgs = [], env = {}) => spawnSync(process.execPath, [
     ...extraArgs, "scripts/new-plan.mjs", slug, "--why", why,
   ], { cwd: fixture, encoding: "utf8", timeout: 15_000, env: { ...process.env, ...env } });
   const existingPath = join(fixture, ".local/tasks/existing.md");
   const existingBytes = "# Existing plan must never be replaced\n";
   writeFileSync(existingPath, existingBytes);
   const existingResult = scaffold("existing", "Must not replace existing content");
   assert.equal(existingResult.status, 1, existingResult.stderr);
   assert.match(existingResult.stderr, /file already exists/);
   assert.equal(readFileSync(existingPath, "utf8"), existingBytes);
   const racePath = join(fixture, ".local/tasks/racing.md");
   const witness = join(fixture, "winner.md");
   const hook = join(fixture, "race-hook.cjs");
   writeFileSync(hook, `
     const fs = require("node:fs");
     const { spawnSync } = require("node:child_process");
     const original = fs.writeFileSync;
     fs.writeFileSync = function(path, ...args) {
       if (String(path) === ${JSON.stringify(racePath)}) {
         const winner = spawnSync(process.execPath, [
           "scripts/new-plan.mjs", "racing", "--why", "The competing writer wins"
         ], { cwd: ${JSON.stringify(fixture)}, encoding: "utf8", timeout: 10000,
           env: { ...process.env, NODE_OPTIONS: "" } });
         if (winner.status !== 0) throw new Error(winner.stdout + winner.stderr);
         original(${JSON.stringify(witness)}, fs.readFileSync(path));
       }
       return original.call(this, path, ...args);
     };
     require("node:module").syncBuiltinESMExports();
   `);
   const raced = scaffold("racing", "The delayed writer must lose", ["--require", hook]);
   assert.equal(raced.status, 1, raced.stdout + raced.stderr);
   assert.match(raced.stderr, /file already exists/);
   assert.doesNotMatch(raced.stdout, /Created:/);
   assert.equal(readFileSync(racePath, "utf8"), readFileSync(witness, "utf8"),
     "the losing writer must leave the winner's complete plan byte-for-byte unchanged");
   assert.match(readFileSync(racePath, "utf8"), /The competing writer wins/);
   console.log("PASS exclusive scaffold creation: existing plan retained; deterministic competing writer retained byte-for-byte");
  console.log("PASS owner recovery/admission separation: retained exclusion, unchanged ledger, false validation success");
   console.log("PASS stale admission maintenance: missing/wrong/stale context rejected; fresh preflight/completion accepted; workload/catalog retry drift rejected; missing snapshots/publication recovered; conflicting snapshots retained");
  console.log("PASS task admission maintenance: provision/retry, context/tier, tamper/restore, immutable guards, amendment, reference pin, failed reservation recovery");
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
