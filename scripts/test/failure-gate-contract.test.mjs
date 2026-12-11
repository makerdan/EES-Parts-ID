#!/usr/bin/env node
import "./private-fixture-root.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  assertTierLock,
  parsePlanTier,
  resolveTaskCompletionSelection,
  selectExplicitValidation,
  validateTaskCompletionEvidence,
} from "../lib/tier-lock-check.mjs";
import { baselineErrorsForPlan, validateCatalog } from "../lib/failure-baseline.mjs";
import { DISTRIBUTION_FILES, sync as syncDistribution, verify as verifyDistribution } from "../publish-failure-gate.mjs";
import { getTierSteps } from "../validation-steps.mjs";
import "./task-admission.test.mjs";
import "./task-admission-history.test.mjs";
import { contractSources, currentContracts, sha256 } from "../lib/task-admission.mjs";
import { exerciseGateOwnerIdentity } from "./helpers/gate-owner-identity.mjs";
import { exerciseCompletionHandoffOrdering } from "./helpers/completion-handoff-ordering.mjs";
import { exerciseCompletionHandoffStatus } from "./helpers/completion-handoff-status.mjs";

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}
for (const scenario of ["previous-boot", "same-boot", "legacy"]) {
  test(`per-task owner identity: ${scenario}`, () => exerciseGateOwnerIdentity(scenario));
}
test("completion handoff: every four-tier start order, including truly concurrent starts, accepts only the bound tier once; stale handoffs fail closed",
  () => exerciseCompletionHandoffOrdering());
test("handoff-status reports none, pending, claimed, finished and fail-closed records without changing any byte",
  () => exerciseCompletionHandoffStatus());
function run(script, args = [], env = {}) {
  const childEnv = { ...process.env, ...env };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete childEnv[key];
  }
  return spawnSync(process.execPath, [script, ...args], {
    cwd: resolve("."),
    env: childEnv,
    encoding: "utf8",
  });
}
const BASELINE_FINDING_KINDS = new Set(["expired", "review-due", "stale-evidence"]);
const BASELINE_RECORD_FIELDS = [
  "authority",
  "evidenceDate",
  "id",
  "owner",
  "reviewDeadline",
  "signature",
  "status",
  "suite",
  "test",
];
function assertBaselineFindingContract(finding) {
  assert.ok(finding && typeof finding === "object" && !Array.isArray(finding));
  assert.deepEqual(Object.keys(finding).sort(), ["kind", "message", "record"]);
  assert.ok(BASELINE_FINDING_KINDS.has(finding.kind));
  assert.equal(typeof finding.message, "string");
  assert.ok(finding.message.trim().length > 0);
  assert.ok(finding.record && typeof finding.record === "object" && !Array.isArray(finding.record));
  for (const field of BASELINE_RECORD_FIELDS) {
    assert.equal(typeof finding.record[field], "string", `finding.record.${field} must be a string`);
    assert.ok(finding.record[field].trim().length > 0, `finding.record.${field} must be non-empty`);
  }
  for (const field of ["evidenceDate", "reviewDeadline"]) {
    assert.match(finding.record[field], /^\d{4}-\d{2}-\d{2}$/, `finding.record.${field} must be a date`);
  }
  if (finding.record.verificationDate !== undefined) {
    assert.match(finding.record.verificationDate, /^\d{4}-\d{2}-\d{2}$/, "finding.record.verificationDate must be a date");
  }
}
function assertBaselineReportContract(report) {
  assert.deepEqual(Object.keys(report).sort(), ["catalog", "findings", "generated", "thresholds"]);
  assert.equal(typeof report.catalog, "string");
  assert.match(report.generated, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(Object.keys(report.thresholds).sort(), ["maxEvidenceDays", "warningDays"]);
  assert.ok(Number.isInteger(report.thresholds.warningDays));
  assert.ok(report.thresholds.warningDays >= 0);
  assert.ok(Number.isInteger(report.thresholds.maxEvidenceDays));
  assert.ok(report.thresholds.maxEvidenceDays >= 0);
  assert.ok(Array.isArray(report.findings));
  report.findings.forEach(assertBaselineFindingContract);
}
function assertConfigurationErrorContract(error) {
  assert.deepEqual(Object.keys(error).sort(), ["code", "error", "errors", "message"]);
  assert.equal(error.error, "invalid_configuration");
  assert.equal(error.code, "INVALID_CONFIGURATION");
  assert.equal(typeof error.message, "string");
  assert.ok(Array.isArray(error.errors));
  assert.ok(error.errors.length > 0);
  assert.ok(error.errors.every((entry) => typeof entry === "string"));
}

const temp = mkdtempSync(join(tmpdir(), "failure-gate-contract-"));
const taskDir = resolve(".local/tasks");
mkdirSync(taskDir, { recursive: true });
const nonce = `${process.pid}-${Date.now()}`;
const planPath = join(taskDir, `failure-gate-contract-${nonce}.md`);
const siblingPath = join(taskDir, `failure-gate-contract-sibling-${nonce}.md`);
const stubPath = join(taskDir, `failure-gate-contract-stub-${nonce}.md`);
const stubsOnlyPath = join(taskDir, `failure-gate-contract-stubs-only-${nonce}.md`);
const scaffoldSlug = `failure-gate-contract-scaffold-${nonce}`;
const scaffoldPath = join(taskDir, `${scaffoldSlug}.md`);
const catalogPath = join(temp, "catalog.json");
const record = {
  id: "BASE-CONTRACT-1",
  suite: "contract-suite",
  test: "exact test",
  signature: "expected signature",
  status: "active",
  authority: "authoritative",
  evidenceDate: "2026-08-01",
  owner: "validation-maintainers",
  reviewDeadline: "2099-12-31",
};
const catalog = { version: 1, records: [record] };
writeFileSync(catalogPath, JSON.stringify(catalog));

function dateOffset(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function createRecentEvidenceCatalog(filename) {
  const path = join(temp, filename);
  writeFileSync(path, JSON.stringify({
    version: 1,
    records: [{ ...record, evidenceDate: dateOffset(-2) }],
  }));
  return path;
}

function plan(declaration = "- **Ignored baseline:** `BASE-CONTRACT-1` — contract-suite › exact test; match only this signature: expected signature.") {
  return `# Contract

## Pre-existing failures to ignore
${declaration}

## Validation
**Command:** \`test-standard\`
**Why:** Contract coverage requires the standard tier.
**Do not escalate:** Run exactly this command.

## Validation tier
standard

## Regression Guard
**Covers:** Failure Gate contract behavior.
**Test location:** scripts/test/failure-gate-contract.test.mjs
**What it checks:** Exact baseline and tier-lock decisions.
`;
}
function planWithoutBaseline() {
  return plan("None known at plan time. Treat every failure as a potential regression.");
}
function planForTier(tier) {
  return planWithoutBaseline()
    .replace("`test-standard`", `\`test-${tier}\``)
    .replace("## Validation tier\nstandard", `## Validation tier\n${tier}`);
}

try {
  test("catalog accepts authoritative lifecycle records", () => assert.deepEqual(validateCatalog(catalog), []));
  test("catalog rejects impossible calendar dates", () => {
    assert.match(validateCatalog({ version: 1, records: [{ ...record, evidenceDate: "2026-02-30" }] }).join("\n"), /YYYY-MM-DD/);
  });
  test("exact ignored baseline matches", () => assert.deepEqual(baselineErrorsForPlan(plan(), catalog, "2026-08-31").errors, []));
  test("owned repair is a distinct valid ownership", () => {
    const content = plan("- **Owned baseline repair:** `BASE-CONTRACT-1` — contract-suite › exact test; match only this signature: expected signature.");
    assert.deepEqual(baselineErrorsForPlan(content, catalog, "2026-08-31").errors, []);
  });
  test("signature mismatch fails closed", () => {
    assert.match(baselineErrorsForPlan(plan().replace("expected signature.", "different signature."), catalog).errors.join("\n"), /exactly match/);
  });
  test("expired active record fails closed", () => {
    const expired = { version: 1, records: [{ ...record, reviewDeadline: "2026-08-01" }] };
    assert.match(baselineErrorsForPlan(plan(), expired, "2026-08-31").errors.join("\n"), /expired/);
  });
  test("non-active records cannot authorize an ignore", () => {
    const review = { version: 1, records: [{ ...record, status: "needs-review" }] };
    assert.match(baselineErrorsForPlan(plan(), review).errors.join("\n"), /not referenceable/);
  });
  test("missing ownership fails closed", () => {
    const content = plan("- **Baseline:** `BASE-CONTRACT-1` — contract-suite › exact test; expected signature.");
    assert.match(baselineErrorsForPlan(content, catalog).errors.join("\n"), /without a valid/);
  });
  test("malformed ignored and owned intent rejects independently of ID quotes", () => {
    for (const ownership of ["Ignored baseline", "Owned baseline repair"]) {
      for (const line of [
        `- **${ownership}:** BASE-CONTRACT-1 — contract-suite › exact test; match only this signature: expected signature.`,
        `- **${ownership}:** — contract-suite › exact test; match only this signature: expected signature.`,
        `- **${ownership}:** \`\` — contract-suite › exact test; match only this signature: expected signature.`,
        `- **${ownership}:** \`BASE-CONTRACT-1\``,
        `- **${ownership}:** \`BASE-CONTRACT-1\` — contract-suite › exact test; expected signature.`,
        `**${ownership}:** BASE-CONTRACT-1 — malformed declaration`,
        `+ **${ownership}:** BASE-CONTRACT-1 — malformed declaration`,
        `- ${ownership}: BASE-CONTRACT-1 — malformed declaration`,
      ]) {
        const result = baselineErrorsForPlan(plan(line), catalog);
        assert.deepEqual(result.declarations, [], line);
        assert.equal(result.errors.length, 1, line);
        assert.match(result.errors[0], /line 4: .*without a valid/, line);
      }
    }
  });
  test("ownership intent outside the baseline section also cannot disappear", () => {
    assert.match(baselineErrorsForPlan(
      `${planWithoutBaseline()}\n- **Owned baseline repair:** missing quotes and suffix`,
      catalog,
    ).errors.join("\n"), /without a valid/);
  });
  test("ordinary baseline prose is not a declaration", () => {
    for (const prose of [
      "None known at plan time. Treat every failure as a potential regression.",
      "An ignored baseline needs authoritative evidence; owned baseline repair is distinct.",
      "- No ignored baseline or owned baseline repair is requested.",
      "The **Ignored baseline:** label is discussed here, not declared.",
      "Use **Owned baseline repair:** only for an actual repair.",
    ]) {
      assert.deepEqual(baselineErrorsForPlan(plan(prose), catalog).errors, [], prose);
    }
  });
  test("both supported ownership forms retain exact catalog matching", () => {
    for (const ownership of ["Ignored baseline", "Owned baseline repair"]) {
      for (const [from, to] of [
        ["contract-suite", "other-suite"], ["exact test", "other test"],
        ["expected signature.", "other signature."],
      ]) {
        const content = plan().replace("Ignored baseline", ownership).replace(from, to);
        assert.match(baselineErrorsForPlan(content, catalog).errors.join("\n"), /exactly match/);
      }
    }
  });

  writeFileSync(planPath, planWithoutBaseline());
  writeFileSync(siblingPath, "# untouched sibling\n");
  const env = { TASK_PLAN_FILE: planPath };
  test("task-scoped Failure Gate accepts a valid plan", () => assert.equal(run("scripts/check-failure-gate.mjs", [], env).status, 0));
  test("task-scoped Regression Guard accepts a valid declaration", () => assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 0));
  test("fix-stub never mutates sibling archive plans", () => {
    const before = readFileSync(siblingPath, "utf8");
    assert.equal(run("scripts/check-failure-gate.mjs", ["--fix-stub"], env).status, 0);
    assert.equal(readFileSync(siblingPath, "utf8"), before);
  });
  test("fix-stub repairs only the task-scoped plan structure", () => {
    writeFileSync(stubPath, "# Incomplete plan\n");
    const stubEnv = { TASK_PLAN_FILE: stubPath };
    assert.equal(run("scripts/check-failure-gate.mjs", ["--fix-stub"], stubEnv).status, 0);
    const repaired = readFileSync(stubPath, "utf8");
    assert.match(repaired, /## Pre-existing failures to ignore/);
    assert.match(repaired, /## Validation/);
    assert.match(repaired, /\*\*Command:\*\* `test-standard`/);
  });
  test("stubs-only reports incomplete existing validation without rewriting it", () => {
    const content = "# Existing plan\n\n## Validation\n**Command:** `test-standard`\n";
    writeFileSync(stubsOnlyPath, content);
    const before = readFileSync(stubsOnlyPath, "utf8");
    const stubsOnlyEnv = { TASK_PLAN_FILE: stubsOnlyPath };
    assert.equal(run("scripts/check-failure-gate.mjs", ["--stubs-only"], stubsOnlyEnv).status, 0);
    assert.equal(readFileSync(stubsOnlyPath, "utf8"), before);
  });
  test("required sections reject aliases and single-level headings", () => {
    const malformed = planWithoutBaseline()
      .replace("## Validation\n", "## Validation notes\n")
      .replace("## Regression Guard\n", "# Regression Guard\n")
      .replace("## Validation tier\n", "## Validation tier notes\n");
    writeFileSync(planPath, malformed);
    assert.equal(run("scripts/check-failure-gate.mjs", [], env).status, 1);
    assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 1);
    assert.equal(spawnSync("bash", ["scripts/check-plan-tier.sh", planPath], { cwd: resolve("."), encoding: "utf8" }).status, 1);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Failure Gate rejects common placeholders", () => {
    for (const placeholder of ["TBD", "TODO", "FILL IN", "<FILL IN>"]) {
      const content = planWithoutBaseline().replace("Contract coverage requires the standard tier.", placeholder);
      writeFileSync(planPath, content);
      assert.equal(run("scripts/check-failure-gate.mjs", [], env).status, 1, placeholder);
    }
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Regression Guard rejects common placeholders", () => {
    for (const placeholder of ["TBD", "TODO", "FILL IN", "<FILL IN>"]) {
      const content = planWithoutBaseline().replace("Failure Gate contract behavior.", placeholder);
      writeFileSync(planPath, content);
      assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 1, placeholder);
    }
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Regression Guard rejects each empty normal field without borrowing the next label", () => {
    const fields = ["Covers:", "Test location:", "What it checks:"];
    for (const blank of ["", " \t ", "\n \t \n"]) {
      for (const field of [...fields, "all"]) {
        let content = planWithoutBaseline();
        for (const label of field === "all" ? fields : [field]) {
          content = content.replace(new RegExp(`(\\*\\*${label}\\*\\*)[^\\r\\n]*`), `$1${blank}`);
        }
        writeFileSync(planPath, content);
        const result = run("scripts/check-regression-guard.mjs", [], env);
        assert.equal(result.status, 1, `${field}: ${JSON.stringify(blank)}`);
        assert.match(result.stderr, /non-empty/);
      }
    }
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Regression Guard preserves non-empty multiline normal values", () => {
    const content = planWithoutBaseline()
      .replace("**Covers:** ", "**Covers:**\n  **Scenario:** ")
      .replace("**Test location:** ", "**Test location:**\n  ")
      .replace("**What it checks:** ", "**What it checks:**\n  ");
    writeFileSync(planPath, content);
    const result = run("scripts/check-regression-guard.mjs", [], env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(planPath, "utf8"), content, "strict check is read-only");
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Regression Guard accepts a complete N/A declaration", () => {
    const content = planWithoutBaseline().replace(
      /\n## Regression Guard[\s\S]*$/,
      "\n## Regression Guard\n**N/A**\n**Why N/A:** This task only changes validation guard contracts and has no separate runtime regression surface.\n",
    );
    writeFileSync(planPath, content);
    assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 0);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Regression Guard rejects incomplete or placeholder N/A declarations", () => {
    for (const declaration of [
      "**N/A**\n",
      "**Why N/A:** This reason is incomplete without the marker.\n",
      "**N/A**\n**Why N/A:** TBD\n",
    ]) {
      const content = planWithoutBaseline().replace(/\n## Regression Guard[\s\S]*$/, `\n## Regression Guard\n${declaration}`);
      writeFileSync(planPath, content);
      assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 1, declaration);
    }
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("Failure Gate repair preserves a legacy tier when exact Validation is absent", () => {
    const content = "# Existing plan\n\n## Validation tier\nstandard\n";
    writeFileSync(planPath, content);
    assert.equal(run("scripts/check-failure-gate.mjs", ["--fix-stub"], env).status, 0);
    const repaired = readFileSync(planPath, "utf8");
    assert.match(repaired, /^## Validation\n/m);
    assert.match(repaired, /^## Validation tier\nstandard$/m);
    assert.doesNotMatch(repaired, /^## Validation tier\n\*\*Command:/m);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("new-plan scaffold creates the required task sections", () => {
    const result = run("scripts/new-plan.mjs", [
      scaffoldSlug,
      "--why",
      "Verify the Failure Gate scaffold contract.",
      "--tier",
      "fast",
    ]);
    assert.equal(result.status, 0, result.stderr);
    const scaffold = readFileSync(scaffoldPath, "utf8");
    assert.match(scaffold, /## Pre-existing failures to ignore/);
    assert.match(scaffold, /\*\*Command:\*\* `test-fast`/);
    assert.match(scaffold, /## Validation tier\nfast/);
    assert.match(scaffold, /## Regression Guard/);
  });
  test("invalid task plan paths are rejected", () => {
    assert.equal(run("scripts/check-failure-gate.mjs", [], { TASK_PLAN_FILE: join(temp, "outside.md") }).status, 2);
  });
  test("normal runs cannot replace the tracked catalog through environment variables", () => {
    writeFileSync(planPath, plan());
    const result = run("scripts/check-failure-gate.mjs", [], {
      TASK_PLAN_FILE: planPath,
      NODE_ENV: "test",
      FAILURE_GATE_TEST_BASELINE_FILE: catalogPath,
      FAILURE_BASELINE_FILE: catalogPath,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unknown baseline ID/);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("malformed unknown baseline declarations fail closed", () => {
    writeFileSync(planPath, plan("- **Ignored baseline:** `BASE-UNKNOWN` — malformed declaration"));
    const result = run("scripts/check-failure-gate.mjs", [], env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /without a valid/);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("missing Regression Guard fails strict mode", () => {
    writeFileSync(planPath, planWithoutBaseline().replace(/\n## Regression Guard[\s\S]*$/, "\n"));
    assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 1);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("explicit self-satisfying Regression Guard is accepted", () => {
    const content = planWithoutBaseline().replace(
      /\n## Regression Guard[\s\S]*$/,
      "\n## Regression Guard\n**Self-satisfying** — this task is the integration verification and focused contract coverage.\n",
    );
    writeFileSync(planPath, content);
    assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 0);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("self-satisfying Regression Guard still rejects placeholder text", () => {
    const content = planWithoutBaseline().replace(
      /\n## Regression Guard[\s\S]*$/,
      "\n## Regression Guard\n**Self-satisfying** — <describe the regression contract here>\n",
    );
    writeFileSync(planPath, content);
    assert.equal(run("scripts/check-regression-guard.mjs", [], env).status, 1);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("no-plan tier use fails unless explicitly ad-hoc", () => {
    for (const tier of ["standard", "standard-plus", "heavy"]) {
      const rejected = assertTierLock({ planFile: "", requestedTier: tier });
      assert.equal(rejected.ok, false);
      assert.ok(rejected.error.includes(`pnpm run test-${tier}:adhoc`));
    }
    assert.equal(assertTierLock({ planFile: "", requestedTier: "fast" }).ok, false);
    assert.equal(assertTierLock({ planFile: "", requestedTier: "standard", allowNoPlan: true }).bypassed, true);
  });
  test("tier mismatch is rejected before runner steps", () => {
    assert.equal(assertTierLock({ planFile: planPath, requestedTier: "heavy" }).ok, false);
    assert.equal(run("scripts/run-tier.mjs", ["heavy"], { TASK_PLAN_FILE: planPath }).status, 2);
    assert.equal(
      run("scripts/run-tier.mjs", ["heavy", "--allow-no-plan"], { TASK_PLAN_FILE: planPath }).status,
      2,
      "the explicit ad-hoc flag must not let a task select a tier that conflicts with its plan",
    );
  });
  test("plan parser accepts the registered command", () => assert.equal(parsePlanTier(plan()).tier, "standard"));
  test("Validation parser reads through the final body line, not the first newline", () => {
    const content = planWithoutBaseline();
    for (const second of ["`test-heavy`", "`test-standard`", ""]) {
      const duplicate = content.replace("**Do not escalate:**", `**Command:** ${second}\n**Do not escalate:**`);
      assert.match(parsePlanTier(duplicate).error, /exactly one \*\*Command:\*\*/);
    }
    const reordered = content.replace(
      "**Command:** `test-standard`\n**Why:** Contract coverage requires the standard tier.",
      "**Why:** Contract coverage requires the standard tier.\n\n**Command:** `test-standard`",
    );
    assert.equal(parsePlanTier(reordered).tier, "standard");
    assert.equal(parsePlanTier(reordered.replaceAll("\n", "\r\n")).tier, "standard");
    // A Command outside Validation must not be counted, even at end of input.
    assert.equal(parsePlanTier(`${reordered}\n## Notes\n**Command:** \`test-heavy\``).tier, "standard");
    const validation = reordered.match(/## Validation\n[\s\S]*?(?=## Validation tier)/)[0];
    const atEnd = reordered.replace(validation, "") + validation.trimEnd();
    assert.equal(parsePlanTier(atEnd).tier, "standard", "true EOF terminates a final Validation section");
  });
  for (const tier of ["fast", "standard", "standard-plus", "heavy"]) {
    test(`completion selection chooses only test-${tier}`, () => {
      writeFileSync(planPath, planForTier(tier));
      assert.deepEqual(resolveTaskCompletionSelection(planPath).commandIds, [`test-${tier}`]);
    });
  }
  test("completion selection rejects missing plan context before launch", () => {
    assert.equal(resolveTaskCompletionSelection("").ok, false);
  });
  test("conflicting tier declarations fail closed", () => {
    assert.equal(parsePlanTier(plan().replace("## Validation tier\nstandard", "## Validation tier\nheavy")).ok, false);
  });
  test("duplicate tier declarations fail closed", () => {
    assert.equal(parsePlanTier(`${plan()}\n## Validation tier\nstandard\n`).ok, false);
  });
  test("only a terminal successful one-command run is completion evidence", () => {
    writeFileSync(planPath, planForTier("standard-plus"));
    const selection = resolveTaskCompletionSelection(planPath);
    const passedRun = {
      runId: "run-contract-pass",
      status: "PASSED",
      commands: [{ commandId: "test-standard-plus", status: "PASSED" }],
    };
    assert.deepEqual(validateTaskCompletionEvidence(selection, passedRun), {
      ok: true,
      runId: "run-contract-pass",
      command: "test-standard-plus",
      status: "PASSED",
    });
    for (const status of ["RUNNING", "FAILED", "STOPPED", "ERROR", "TIMED_OUT"]) {
      assert.equal(validateTaskCompletionEvidence(selection, { ...passedRun, status }).ok, false);
    }
    assert.equal(validateTaskCompletionEvidence(selection, {
      ...passedRun,
      commands: [{ commandId: "test-heavy", status: "PASSED" }],
    }).ok, false);
    assert.equal(validateTaskCompletionEvidence(selection, {
      ...passedRun, mode: "diagnostic",
    }).ok, false, "a passing diagnostic cannot masquerade as full-tier completion");
    assert.equal(validateTaskCompletionEvidence(selection, {
      ...passedRun,
      commands: [...passedRun.commands, { commandId: "test-fast", status: "PASSED" }],
    }).ok, false);
  });
  test("explicit ad-hoc selection cannot masquerade as task completion evidence", () => {
    const selection = selectExplicitValidation("test-fast");
    assert.equal(selection.commandIds.length, 1);
    assert.equal(selection.completionEligible, false);
    assert.equal(validateTaskCompletionEvidence(selection, {
      runId: "run-adhoc",
      status: "PASSED",
      commands: [{ commandId: "test-fast", status: "PASSED" }],
    }).ok, false);
  });
  test("task plan symlinks cannot escape scoped writes", () => {
    const outside = join(temp, "outside.md");
    const link = join(taskDir, `failure-gate-contract-link-${nonce}.md`);
    writeFileSync(outside, "# outside\n");
    symlinkSync(outside, link);
    try {
      assert.equal(run("scripts/check-failure-gate.mjs", ["--fix-stub"], { TASK_PLAN_FILE: link }).status, 2);
      assert.equal(readFileSync(outside, "utf8"), "# outside\n");
    } finally {
      rmSync(link, { force: true });
    }
  });
  test("runner orders scoped repair before strict checks", () => {
    const names = getTierSteps("fast").map(([name]) => name);
    assert.ok(names.indexOf("plan-gate-fix") < names.indexOf("plan-gate-check"));
    assert.ok(names.indexOf("regression-guard-fix") < names.indexOf("regression-guard"));
  });
  test("standard runner checks the package without changing fingerprinted inputs", () => {
    const names = getTierSteps("standard").map(([name]) => name);
    assert.ok(names.indexOf("failure-gate-package-sync") < names.indexOf("failure-gate-contract"));
    assert.equal(getTierSteps("standard").find(([name]) =>
      name === "failure-gate-package-sync")[1], "node scripts/publish-failure-gate.mjs --check");
  });
  test("distribution preserves the complete lease finalization dependency boundary", () => {
    for (const path of ["scripts/owned-worker.py", "scripts/owned-command.mjs",
      "scripts/lib/owned-worker.mjs", "scripts/lib/worker-proof.mjs",
      "scripts/lib/lease-recovery.mjs", "scripts/lib/serial-lock-owner-recovery.mjs",
      "scripts/lib/recovery-evidence.mjs",
      "scripts/lib/proof-retention.mjs", "scripts/test/proof-retention-fixtures.mjs",
      "scripts/test/owner-recovery-fixtures.mjs",
      "scripts/test-port-authority.mjs", "scripts/test/worker-finalization-fixtures.mjs",
      "scripts/test/fixture-proof-lifetime.mjs",
      "docs/validation/owner-authorized-lock-recovery.md",
      "scripts/lib/validation-attempts.mjs",
      "scripts/serial-lock.mjs", "scripts/serial-lock-critical.mjs"]) {
      assert.ok(DISTRIBUTION_FILES.includes(path), `missing retained-proof dependency: ${path}`);
    }
  });
  test("portable tier guidance defers project-specific advice to workspace documentation", () => {
    const standardPlus = new Set(getTierSteps("standard-plus").map(([name]) => name));
    const heavyOnly = getTierSteps("heavy").map(([name]) => name).filter((name) => !standardPlus.has(name));
    assert.deepEqual(heavyOnly, ["protected-map-concurrency"]);
    const canonical = readFileSync(".agents/skills/failure-gate-unified/SKILL.md", "utf8");
    assert.match(canonical, /Select the lightest registered tier that adequately covers the task/);
    assert.match(canonical, /Inspect the project's current tier definitions and actual check workloads/);

    const workspace = readFileSync("replit.md", "utf8");
    const advice = workspace.split("**Picking a tier (defaults unless the plan clearly implies otherwise):**\n")[1]?.split("\n### ")[0];
    assert.ok(advice, "replit.md must have project-specific tier selection advice");
    for (const tier of ["fast", "standard", "standard-plus", "heavy"]) {
      assert.match(advice, new RegExp(`\\btest-${tier}\\b|\\x60${tier}\\x60`), `replit.md must advise on ${tier}`);
    }
    assert.match(advice, /report-only/, "replit.md must allow static-only report audits");
    assert.match(advice, /test-bearing change/, "replit.md must distinguish test changes");
    assert.match(advice, /auth/, "replit.md must cover auth");
    assert.match(advice, /API/, "replit.md must cover API contracts");
    assert.match(advice, /protected-map-concurrency/, "replit.md must name the heavy-only step");
    assert.match(advice, /explicitly requires? full-tier verification/, "replit.md must allow justified heavy verification");
    assert.doesNotMatch(advice, /heavy\s*[—:-]\s*same as standard-plus|identical steps/i);
    assert.match(advice, /not (?:merely because|require heavy)/, "replit.md must not require heavy for unrelated changes");
  });
  test("standard Failure Gate contract runs plan-tier help and under-tier checks", () => {
    const result = spawnSync("bash", ["scripts/test/check-plan-tier.test.sh"], {
      cwd: resolve("."),
      encoding: "utf8",
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  });
  test("R1 authoring tier check agrees with the canonical tier parser", () => {
    const base = planWithoutBaseline();
    const variants = {
      lf: base,
      crlf: base.replaceAll("\n", "\r\n"),
      conflicting: base.replace("## Validation tier\nstandard", "## Validation tier\nheavy"),
      duplicateLegacy: `${base}\n## Validation tier\nstandard\n`,
      duplicateCommand: base.replace("**Do not escalate:**", "**Command:** `test-heavy`\n**Do not escalate:**"),
      duplicateValidation: `${base}\n## Validation\n**Command:** \`test-standard\`\n`,
      crlfConflicting: base.replace("## Validation tier\nstandard", "## Validation tier\nfast").replaceAll("\n", "\r\n"),
    };
    for (const [name, content] of Object.entries(variants)) {
      writeFileSync(planPath, content);
      const canonical = parsePlanTier(content).ok;
      const authoring = spawnSync("bash", ["scripts/check-plan-tier.sh", planPath], { cwd: resolve("."), encoding: "utf8" });
      assert.equal(authoring.status, canonical ? 0 : 1, `${name}: ${authoring.stdout}`);
    }
    assert.equal(parsePlanTier(variants.crlf).ok, true, "CRLF is a supported canonical form");
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("R2 authoring tier advice respects scope exclusions but keeps real schema work", () => {
    const docsOnly = planForTier("fast").replace(
      "## Validation\n",
      "## Out of scope\n- Any migration, drizzle push, or lib/db/drizzle/0042_add.sql change.\n\n## Validation\n",
    );
    writeFileSync(planPath, docsOnly);
    const excluded = spawnSync("bash", ["scripts/check-plan-tier.sh", planPath], { cwd: resolve("."), encoding: "utf8" });
    assert.equal(excluded.status, 0, excluded.stdout);
    assert.match(excluded.stdout, /SCHEMA-SCOPE WARNING/);
    const genuine = planForTier("fast").replace("# Contract\n", "# Contract\n\nAdd a hand-written migration for a new column.\n");
    writeFileSync(planPath, genuine);
    const real = spawnSync("bash", ["scripts/check-plan-tier.sh", planPath], { cwd: resolve("."), encoding: "utf8" });
    assert.equal(real.status, 1, real.stdout);
    assert.match(real.stdout, /UNDER-TIER ERROR/);
    // The sealed runner still rejects a wrong tier regardless of authoring advice.
    assert.equal(assertTierLock({ planFile: planPath, requestedTier: "standard" }).ok, false);
    writeFileSync(planPath, planWithoutBaseline());
  });
  test("maintenance reports findings without becoming a validation failure", () => {
    const expiredPath = join(temp, "expired.json");
    writeFileSync(expiredPath, JSON.stringify({ version: 1, records: [{ ...record, reviewDeadline: "2026-08-01" }] }));
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", expiredPath]);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /expired/);
  });
  test("maintenance defaults missing thresholds before reading the catalog", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", catalogPath], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: undefined,
    });
    assert.equal(result.status, 0, result.stderr);
  });
  test("maintenance rejects a missing CLI threshold before reading the catalog", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", join(temp, "missing.json"), "--warning-days"], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: undefined,
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--warning-days must be a finite, non-negative integer \(received missing\)/);
    assert.doesNotMatch(result.stderr, /ENOENT|missing\.json/);
  });
  test("maintenance rejects non-numeric environment thresholds before reading the catalog", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", join(temp, "missing.json")], {
      BASELINE_WARNING_DAYS: "soon",
      BASELINE_MAX_EVIDENCE_DAYS: undefined,
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /BASELINE_WARNING_DAYS must be a finite, non-negative integer/);
    assert.doesNotMatch(result.stderr, /ENOENT|missing\.json/);
  });
  test("maintenance rejects negative thresholds", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", catalogPath, "--warning-days", "-1"], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: "-1",
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--warning-days must be a finite, non-negative integer/);
    assert.match(result.stderr, /BASELINE_MAX_EVIDENCE_DAYS must be a finite, non-negative integer/);
  });
  test("maintenance rejects fractional thresholds", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", catalogPath, "--warning-days", "1.5"], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: "14",
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--warning-days must be a finite, non-negative integer/);
  });
  test("maintenance accepts zero and valid thresholds", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", catalogPath, "--warning-days", "0"], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: "14",
    });
    assert.equal(result.status, 0, result.stderr);
  });
  test("CLI maximum evidence threshold takes precedence over its environment value", () => {
    // Only this case reads the real clock. Keep its fixture recent and
    // independent from the fixed historical record used by admission tests.
    const thresholdCatalogPath = createRecentEvidenceCatalog("threshold-catalog.json");
    const result = run(
      "scripts/maintain-validation-baseline.mjs",
      ["--file", thresholdCatalogPath, "--max-evidence-days", "100", "--json"],
      {
        BASELINE_WARNING_DAYS: undefined,
        BASELINE_MAX_EVIDENCE_DAYS: "0",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.thresholds, { warningDays: 30, maxEvidenceDays: 100 });
    assert.doesNotMatch(JSON.stringify(report.findings), /stale-evidence/);
  });
  test("environment maximum evidence threshold is used when its CLI override is omitted", () => {
    const environmentCatalogPath = createRecentEvidenceCatalog("environment-threshold-catalog.json");
    const result = run(
      "scripts/maintain-validation-baseline.mjs",
      ["--file", environmentCatalogPath, "--json"],
      {
        BASELINE_WARNING_DAYS: undefined,
        BASELINE_MAX_EVIDENCE_DAYS: "0",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assertBaselineReportContract(report);
    assert.deepEqual(report.thresholds, { warningDays: 30, maxEvidenceDays: 0 });
    assert.equal(report.findings[0]?.kind, "stale-evidence");
  });
  test("JSON findings match the stable item schema and allowed kinds", () => {
    const findingCatalogPath = join(temp, "finding-shapes.json");
    const findingRecords = [
      { ...record, id: "BASE-EXPIRED", reviewDeadline: dateOffset(-1) },
      { ...record, id: "BASE-REVIEW-DUE", reviewDeadline: dateOffset(1) },
      { ...record, id: "BASE-STALE", evidenceDate: dateOffset(-91) },
    ];
    writeFileSync(findingCatalogPath, JSON.stringify({ version: 1, records: findingRecords }));
    const result = run(
      "scripts/maintain-validation-baseline.mjs",
      ["--file", findingCatalogPath, "--warning-days", "30", "--max-evidence-days", "90", "--json"],
    );
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assertBaselineReportContract(report);
    assert.deepEqual(new Set(report.findings.map((finding) => finding.kind)), BASELINE_FINDING_KINDS);
  });
  test("JSON report matches the stable schema and exposes default effective thresholds", () => {
    const result = run("scripts/maintain-validation-baseline.mjs", ["--file", catalogPath, "--json"], {
      BASELINE_WARNING_DAYS: undefined,
      BASELINE_MAX_EVIDENCE_DAYS: undefined,
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assertBaselineReportContract(report);
    assert.deepEqual(report.thresholds, { warningDays: 30, maxEvidenceDays: 90 });
  });
  test("maintenance rejects unsupported options before reading the catalog", () => {
    const missingCatalog = join(temp, "missing-unsupported-option.json");
    for (const args of [
      ["--file", missingCatalog, "--no-such-option"],
      ["--file", missingCatalog, "--no-such-option", "--json"],
    ]) {
      const result = run("scripts/maintain-validation-baseline.mjs", args, {
        BASELINE_WARNING_DAYS: undefined,
        BASELINE_MAX_EVIDENCE_DAYS: undefined,
      });
      assert.equal(result.status, 2);
      assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /missing-unsupported-option\.json|ENOENT/);
      if (args.includes("--json")) {
        const error = JSON.parse(result.stderr);
        assert.equal(error.error, "invalid_configuration");
        assert.match(error.message, /unsupported option/);
      } else {
        assert.match(result.stderr, /unsupported option/);
      }
    }
  });
  test("maintenance rejects duplicate threshold options in human and JSON modes", () => {
    for (const suffix of [[], ["--json"]]) {
      const result = run(
        "scripts/maintain-validation-baseline.mjs",
        ["--file", catalogPath, "--warning-days", "14", "--warning-days", "30", ...suffix],
        {
          BASELINE_WARNING_DAYS: undefined,
          BASELINE_MAX_EVIDENCE_DAYS: undefined,
        },
      );
      assert.equal(result.status, 2);
      assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /catalog\.json|ENOENT/);
      if (suffix.includes("--json")) {
        const error = JSON.parse(result.stderr);
        assert.equal(error.code, "INVALID_CONFIGURATION");
        assert.match(error.message, /--warning-days may only be specified once/);
      } else {
        assert.match(result.stderr, /--warning-days may only be specified once/);
      }
    }
  });
  test("CLI thresholds override environment values in the JSON report", () => {
    const result = run(
      "scripts/maintain-validation-baseline.mjs",
      ["--file", catalogPath, "--warning-days", "14", "--max-evidence-days", "60", "--json"],
      {
        BASELINE_WARNING_DAYS: "1",
        BASELINE_MAX_EVIDENCE_DAYS: "2",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).thresholds, { warningDays: 14, maxEvidenceDays: 60 });
  });
  test("invalid CLI configuration emits structured JSON before reading the catalog", () => {
    const missingCatalog = join(temp, "missing-json-config.json");
    const result = run(
      "scripts/maintain-validation-baseline.mjs",
      ["--file", missingCatalog, "--max-evidence-days", "soon", "--json"],
      {
        BASELINE_WARNING_DAYS: undefined,
        BASELINE_MAX_EVIDENCE_DAYS: undefined,
      },
    );
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    const error = JSON.parse(result.stderr);
    assertConfigurationErrorContract(error);
    assert.match(error.message, /--max-evidence-days must be a finite, non-negative integer/);
    assert.doesNotMatch(JSON.stringify(error), /missing-json-config\.json|ENOENT/);
  });
  test("generated mirrors and task archives are not tracked deliverables", () => {
    const names = spawnSync("git", ["diff", "--name-only"], { encoding: "utf8" }).stdout;
    assert.doesNotMatch(names, /^\.local\//m);
  });
  test("published package contains every durable component", () => {
    const output = spawnSync("unzip", ["-Z1", "artifacts/failure-gate-skill.zip"], { encoding: "utf8" }).stdout;
    for (const file of ["SKILL.md", ...DISTRIBUTION_FILES]) assert.match(output, new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
    assert.doesNotMatch(output, /^\.agents\/skills\/failure-gate\//m);
  });
  test("active discovery selects only the complete renamed package", () => {
    const canonical = ".agents/skills/failure-gate-unified";
    assert.equal(existsSync(".agents/skills/failure-gate"), false);
    const gates = readdirSync(".agents/skills").filter((name) => {
      const path = `.agents/skills/${name}/SKILL.md`;
      return existsSync(path) && /^name: failure-gate(?:-unified)?$/m.test(readFileSync(path, "utf8"));
    });
    assert.deepEqual(gates, ["failure-gate-unified"]);
    const files = readdirSync(canonical, { recursive: true }).filter((path) => path !== "references").sort();
    assert.deepEqual(files, ["PACKAGE-MANIFEST.json", "README.md", "REVISION-NOTES.md",
      "SKILL.md", "references/gate-maintenance.md", "references/planning-and-publication.md",
      "references/resumable-validation.md"].sort());
    const selected = JSON.parse(readFileSync(`${canonical}/PACKAGE-MANIFEST.json`));
    assert.equal(selected.revision, "observed-long-runs");
    const selectedFiles = JSON.parse(readFileSync(
      "scripts/test/fixtures/canonical-skill-bundle-manifest.json", "utf8")).packages["failure-gate-unified"];
    for (const path of files) {
      const entry = selected.files.find((entry) => entry.path === path);
      if (entry) assert.equal(sha256(readFileSync(`${canonical}/${path}`)), entry.sha256);
      assert.equal(createHash("sha256").update(readFileSync(`${canonical}/${path}`)).digest("hex"),
        selectedFiles[path], "current package must match the independently selected archive inventory");
    }
    for (const pin of [
      "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93",
      "3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a",
      "aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d",
      "a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93",
      "cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135",
      "16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a",
    ]) {
      const historical = `.agents/history/failure-gate/${pin}`;
      const saved = JSON.parse(readFileSync(`${historical}/PACKAGE-MANIFEST.json`, "utf8"));
      for (const entry of saved.files) {
        assert.equal(createHash("sha256").update(readFileSync(`${historical}/${entry.path}`)).digest("hex"),
          entry.sha256, "historical payload must remain exact, not be rewritten to the new package");
      }
    }
    const manifest = JSON.parse(spawnSync("unzip", ["-p", "artifacts/failure-gate-skill.zip",
      "manifest.json"], { encoding: "utf8" }).stdout);
    assert.equal(manifest.source, `${canonical}/SKILL.md`);
    assert.ok(readFileSync("replit.md", "utf8").includes(`${canonical}/`));
  });
  test("new reference is pinned while the exact previous contract remains resolvable", () => {
    const current = currentContracts();
    const previous = "cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135";
    const sources = contractSources({ ...current, failureGate: previous });
    assert.equal(sources.failureGate.length, 3);
    assert.equal(sha256(sources.failureGate.map(({ path, bytes }) =>
      `${path}\0${sha256(bytes)}\n`).join("")), previous);
    const path = ".agents/skills/failure-gate-unified/references/resumable-validation.md";
    assert.ok(contractSources(current).failureGate.some((entry) => entry.path === path));
  });
  test("distribution rejects a second active definition at the old path", () => {
    const staging = join(temp, "duplicate-package");
    const archive = join(temp, "duplicate.zip");
    mkdirSync(staging);
    assert.equal(spawnSync("unzip", ["-q", "artifacts/failure-gate-skill.zip", "-d", staging]).status, 0);
    mkdirSync(join(staging, ".agents/skills/failure-gate"), { recursive: true });
    copyFileSync(".agents/skills/failure-gate-unified/SKILL.md", join(staging, ".agents/skills/failure-gate/SKILL.md"));
    assert.equal(spawnSync("zip", ["-q", "-X", "-r", archive, "."], { cwd: staging }).status, 0);
    assert.equal(verifyDistribution(archive), false);
    assert.equal(syncDistribution(archive), true);
    assert.equal(verifyDistribution(archive), true);
  });
  test("published package matches every current durable component", () => {
    assert.equal(verifyDistribution(), true);
  });
  test("distribution verification rejects stale support-file bytes", () => {
    const staging = join(temp, "stale-package");
    const staleArchive = join(temp, "stale.zip");
    mkdirSync(staging);
    const unzip = spawnSync("unzip", ["-q", "artifacts/failure-gate-skill.zip", "-d", staging]);
    assert.equal(unzip.status, 0);
    writeFileSync(join(staging, "scripts/check-failure-gate.mjs"), "// stale\n");
    const zip = spawnSync("zip", ["-q", "-X", "-r", staleArchive, "."], { cwd: staging });
    assert.equal(zip.status, 0);
    assert.equal(verifyDistribution(staleArchive), false);
    assert.equal(syncDistribution(staleArchive), true);
    assert.equal(verifyDistribution(staleArchive), true);
  });
} finally {
  rmSync(planPath, { force: true });
  rmSync(siblingPath, { force: true });
  rmSync(stubPath, { force: true });
  rmSync(stubsOnlyPath, { force: true });
  rmSync(scaffoldPath, { force: true });
  rmSync(temp, { recursive: true, force: true });
}

console.log(`Failure Gate contract: ${passed} checks passed.`);