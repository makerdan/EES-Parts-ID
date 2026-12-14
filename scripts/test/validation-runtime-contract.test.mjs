#!/usr/bin/env node
/**
 * Contract coverage for the validation runner's database mode and Node
 * runtime declarations. Keep these checks side-effect free and portable so
 * they can run before the database-backed test step.
 */
import "./private-fixture-root.mjs";
import "./validation-evidence-integrity.test.mjs";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

import {
  ALL_VALIDATION_TIERS,
  assertValidationHostToolContract,
  getTierSteps,
  TIERS,
} from "../validation-steps.mjs";
import {
  cleanupExpiredRuns,
  MAX_WAIT_MS as OBSERVER_MAX_WAIT_MS,
  reportDeadlineResult,
  status,
  VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES,
  VALIDATION_RUN_MAX_LOG_BYTES,
  VALIDATION_RUN_RETENTION_MS,
  VALIDATION_TOTAL_LOG_BUDGET_BYTES,
} from "../observe-validation.mjs";
import {
  validateTestResultArtifact,
  withValidationSuiteIdentity,
} from "../test-result-artifact.mjs";
import {
  assertDisposableDatabaseUrl,
  assertSchemaSetupResult,
  createDisposableTestEnvironment,
} from "../lib/disposable-postgres.mjs";
import { stampApiServerResult } from "../../artifacts/api-server/scripts/run-tests.mjs";
import { stampPartsIdResult } from "../../artifacts/parts-id/scripts/run-tests.mjs";
import { exerciseValidationAttempts } from "./helpers/validation-attempt-fixtures.mjs";
import { inspectCompletionHandoff } from "../lib/task-admission.mjs";
import { selectExplicitValidation } from "../lib/tier-lock-check.mjs";

await exerciseValidationAttempts();

const root = resolve(".");
const validationSteps = readFileSync(resolve(root, "scripts/validation-steps.mjs"), "utf8");
const tierRunner = readFileSync(resolve(root, "scripts/run-tier.mjs"), "utf8");
const serialLock = readFileSync(resolve(root, "scripts/serial-lock.mjs"), "utf8");
const serialCritical = readFileSync(resolve(root, "scripts/serial-lock-critical.mjs"), "utf8");
const ownerRecovery = readFileSync(resolve(root, "scripts/lib/serial-lock-owner-recovery.mjs"), "utf8");
assert.match(serialCritical, /operation !== "owner-recover" && ownerRecoveryInhibited\(lockFile\)/,
  "all competing guarded transitions must respect uncertain owner claims");
assert.match(serialLock, /"attach-dispatch"/,
  "the actual outer go barrier must be published under the attachment guard");
assert.match(serialLock, /"dispatch-nested"/,
  "inherited reentry must use a guarded dispatch boundary, not a pre-spawn-only flag");
assert.doesNotMatch(ownerRecovery, /unlinkSync\(lockFile\)/,
  "owner authorization alone must not unlink a lease outside the existing safety verifier");
assert.match(ownerRecovery, /recoverLease\(lockFile, input.resource, ordinaryRequest\)/,
  "owner release must reuse complete workload proof and the exact guarded release");
const validationObserver = readFileSync(resolve(root, "scripts/observe-validation.mjs"), "utf8");
const packageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const apiPackageJson = JSON.parse(
  readFileSync(resolve(root, "artifacts/api-server/package.json"), "utf8"),
);
const nodeVersion = readFileSync(resolve(root, ".node-version"), "utf8").trim();
const replit = readFileSync(resolve(root, ".replit"), "utf8");
const workspaceGuide = readFileSync(resolve(root, "replit.md"), "utf8");
const githubSetup = readFileSync(
  resolve(root, ".github/actions/setup-node-pnpm/action.yml"),
  "utf8",
);
const parityReport = readFileSync(
  resolve(root, "docs/validation/ci-validation-parity.md"),
  "utf8",
);
const ciWorkflow = readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8");

assert.deepEqual(
  Object.keys(TIERS),
  ALL_VALIDATION_TIERS,
  "canonical tier registry must expose all four registered tiers in order",
);
const tierSteps = new Map(
  ALL_VALIDATION_TIERS.map((tier) => {
    const steps = getTierSteps(tier);
    assert.ok(steps?.length, `${tier} validation tier must not be empty`);
    const names = steps.map(([name]) => name);
    assert.equal(
      new Set(names).size,
      names.length,
      `${tier} validation tier must not contain duplicate step names`,
    );
    return [tier, steps];
  }),
);
for (let index = 1; index < ALL_VALIDATION_TIERS.length; index += 1) {
  const previousTier = ALL_VALIDATION_TIERS[index - 1];
  const tier = ALL_VALIDATION_TIERS[index];
  assert.deepEqual(
    tierSteps.get(tier).slice(0, tierSteps.get(previousTier).length),
    tierSteps.get(previousTier),
    `${tier} must include ${previousTier} as its ordered prefix`,
  );
}
const heavyOnlyNames = tierSteps
  .get("heavy")
  .map(([name]) => name)
  .filter((name) => !new Set(tierSteps.get("standard-plus").map(([step]) => step)).has(name));
assert.deepEqual(
  heavyOnlyNames,
  ["protected-map-concurrency"],
  "heavy must add only the documented protected-map concurrency check",
);

const standardSteps = tierSteps.get("standard");
const fastSteps = tierSteps.get("fast");
const validationRuntimeStep = fastSteps.find(
  ([name]) => name === "validation-runtime-contract",
);
const testStep = standardSteps.find(([name]) => name === "test");
assert.ok(
  testStep,
  "standard validation must define a database-backed test step",
);
assert.match(
  validationObserver,
  /const cleanup = cleanupExpiredRuns\(\);[\s\S]*const id = randomUUID\(\)/,
  "a new observed run must clean expired terminal output before allocating its run ID",
);
assert.deepEqual(
  validationRuntimeStep,
  [
    "validation-runtime-contract",
    "node scripts/test/validation-runtime-contract.test.mjs",
  ],
  "host-tool contract coverage must run in the fast validation tier",
);
assert.match(
  tierRunner,
  /name === "test"\s*\? \{ \.\.\.executionEnvironment, DATABASE_ENV: "test" \}/,
  "the runner must scope DATABASE_ENV=test to the test step",
);
assert.match(
  tierRunner,
  /if \(lock\.tier === "heavy"\)[\s\S]*createDisposablePostgres\(/,
  "heavy validation must provision its disposable database only after runner admission",
);
assert.match(
  tierRunner,
  /await disposableDatabase\.initializeSchema\(\)[\s\S]*executionEnvironment = disposableDatabase\.environment/,
  "schema setup and every heavy workload child must share the verified disposable target",
);
assert.ok(
  tierRunner.indexOf("await disposableDatabase.initializeSchema()") <
    tierRunner.indexOf("for (const [name, command] of selectedSteps)"),
  "disposable setup must precede early integration checks as well as the main test step",
);
assert.match(
  tierRunner,
  /await disposableDatabase\.stop\(\)/,
  "the heavy runner must stop and remove its owned disposable database",
);
assert.doesNotMatch(
  tierRunner,
  /process\.env\.DATABASE_ENV\s*=\s*"test"/,
  "the runner must not mutate the parent process database mode",
);
{
  const rootDir = join(tmpdir(), "validation-postgres-contract");
  const socketDir = join(rootDir, "socket");
  const connection = `postgresql://validation_runner@localhost:5432/validation_test?host=${encodeURIComponent(socketDir)}`;
  const ownership = { rootDir, socketDir };

  assert.equal(
    assertDisposableDatabaseUrl(connection, ownership),
    true,
    "the disposable route must accept an owned local socket target",
  );
  assert.throws(
    () => assertDisposableDatabaseUrl(undefined, ownership),
    /URL is required/,
    "the disposable route must reject a missing database target",
  );
  assert.throws(
    () => assertDisposableDatabaseUrl(
      "postgresql://validation_runner@db.example:5432/validation_test",
      ownership,
    ),
    /approved local socket endpoint/,
    "the disposable route must reject an unapproved remote database target",
  );
  assert.throws(
    () => assertDisposableDatabaseUrl(
      "postgresql://validation_runner@localhost:5432/validation_test",
      ownership,
    ),
    /owned Unix socket/,
    "the disposable route must reject TCP-style configuration without an owned socket",
  );

  const inherited = {
    PATH: "/bin",
    HOME: "/tmp",
    DATABASE_URL: "test-shared-database-connection",
    DATABASE_ENV: "development",
    REPLIT_DB_URL: "postgresql://shared.invalid/replit",
    PGHOST: "shared.invalid",
    PGPASSWORD: "test-not-for-child",
    SUPABASE_DB_URL: "postgresql://shared.invalid/supabase",
  };
  const isolated = createDisposableTestEnvironment(inherited, connection, ownership);
  assert.equal(isolated.DATABASE_URL, connection);
  assert.equal(isolated.DATABASE_ENV, "test");
  assert.equal(isolated.NODE_ENV, "test");
  assert.equal(isolated.PATH, inherited.PATH);
  for (const name of [
    "REPLIT_DB_URL",
    "PGHOST",
    "PGPASSWORD",
    "SUPABASE_DB_URL",
  ]) {
    assert.equal(isolated[name], undefined, `${name} must not reach disposable test children`);
  }
  const environmentChild = spawnSync(process.execPath, [
    "-e",
    'process.stdout.write(JSON.stringify(Object.keys(process.env).filter(name => /DATABASE|(?:^|_)DB(?:_|$)|^PG[A-Z0-9_]*$/i.test(name)).sort()))',
  ], { env: isolated, encoding: "utf8", timeout: 5_000 });
  assert.equal(environmentChild.status, 0);
  assert.deepEqual(
    JSON.parse(environmentChild.stdout),
    ["DATABASE_ENV", "DATABASE_URL"],
    "an actual child must receive only the disposable database configuration",
  );
  assert.throws(
    () => assertSchemaSetupResult({ status: 0, stderr: "error: required SQL function does not exist" }),
    /reported an error/,
    "a zero-exit Drizzle error must not count as schema readiness",
  );
  assert.throws(
    () => assertSchemaSetupResult({ status: 0, stdout: "Pulling schema from database..." }),
    /did not confirm/,
    "a missing schema completion marker must fail closed",
  );
  assert.doesNotThrow(
    () => assertSchemaSetupResult({ status: 0, stdout: "[✓] Changes applied" }),
  );
}
assert.equal(
  standardSteps.filter(([name]) => name === "test").length,
  1,
  "standard validation must have exactly one database-backed test step",
);
assert.match(
  validationSteps,
  /\["test",\s*"node scripts\/serial-lock\.mjs --resource shared-test-results/,
  "the canonical test step must remain the serialized workspace test command",
);
for (const scriptName of ["test", "test:coverage", "test:provider"]) {
  assert.match(
    apiPackageJson.scripts?.[scriptName] ?? "",
    /serial-lock\.mjs --resource shared-test-results --priority 2 --/,
    `${scriptName} must share the root test harness resource so nested validation is reentrant`,
  );
}
for (const tier of ALL_VALIDATION_TIERS) {
  assert.ok(
    getTierSteps(tier).length > 0 && getTierSteps(tier).every(([name]) => name),
    `${tier} must remain executable through the canonical registry`,
  );
  assert.ok(
    getTierSteps(tier).length <= getTierSteps("heavy").length,
    `${tier} must not exceed the heavy tier's registered scope`,
  );
  assert.doesNotThrow(
    () => assertValidationHostToolContract(tier),
    `${tier} validation commands must use only declared host tools`,
  );
}
assert.throws(
  () =>
    assertValidationHostToolContract("fast", [
      [
        "synthetic-unlisted-tool",
        "node scripts/example.mjs && missing-host-tool --check",
      ],
    ]),
  /step "synthetic-unlisted-tool" relies on unlisted host executable "missing-host-tool".*validation capability and setup source.*scripts\/validation-steps\.mjs/s,
  "an unlisted executable must identify the validation step and where its capability/setup contract belongs",
);
assert.deepEqual(
  fastSteps.find(([name]) => name === "port-authority-contract"),
  ["port-authority-contract", "node scripts/test-port-authority.mjs"],
  "test-fast must keep the focused Port Authority contract reachable",
);

const runnerContracts = {
  fast: { priority: 1, budgetMs: 900_000 },
  // A representative standard run used 660–723s after acquisition, including
  // ~300s of complete history scanning; 1800s leaves room for shared-host variance.
  standard: { priority: 2, budgetMs: 1_800_000 },
  "standard-plus": { priority: 2, budgetMs: 2_700_000 },
  heavy: { priority: 3, budgetMs: 2_700_000 },
};
assert.equal(
  OBSERVER_MAX_WAIT_MS,
  3 * 60 * 60 * 1000 + runnerContracts.standard.budgetMs + 30_000,
  "the observed standard run must allow its bounded lock queue plus a fresh post-acquisition budget and cleanup margin",
);
const registeredTierScripts = Object.keys(packageJson.scripts ?? {})
  .filter((name) => /^test-(fast|standard|standard-plus|heavy)$/.test(name))
  .map((name) => name.slice("test-".length));
assert.deepEqual(
  registeredTierScripts,
  ALL_VALIDATION_TIERS,
  "package scripts must register exactly the canonical four validation tiers",
);
assert.equal(
  packageJson.scripts?.["test-standard:observed"],
  "node scripts/observe-validation.mjs start -- pnpm run test-standard",
  "the service observer must execute the complete canonical standard tier rather than replacing its checks",
);
assert.match(
  tierRunner,
  /const planFlag = lock\.bypassed \? " --allow-no-plan" : "";/,
  "the no-plan bypass must affect plan checks only when the tier lock actually resolved an ad-hoc run",
);
const tierPlanFixtureContent = [
  "# Tier plan mode fixture",
  "",
  "## Validation",
  "**Command:** `test-standard`",
  "**Why:** Exercise task-scoped validation command construction.",
  "**Do not escalate:** Run exactly this command.",
  "",
  "## Validation tier",
  "standard",
  "",
].join("\n");
const createTierPlanFixture = (fixtureRoot, filename) => {
  const taskDir = resolve(fixtureRoot, ".local/tasks");
  mkdirSync(taskDir, { recursive: true });
  const taskPlanPath = resolve(taskDir, filename);
  writeFileSync(taskPlanPath, tierPlanFixtureContent);
  return taskPlanPath;
};
{
  const emptyWorkspace = mkdtempSync(join(tmpdir(), "tier-plan-no-archive-"));
  try {
    const taskPlanPath = createTierPlanFixture(emptyWorkspace, "fixture.md");
    assert.ok(
      existsSync(taskPlanPath),
      "task-plan fixtures must create the ignored task archive directory when CI has no local archive",
    );
  } finally {
    rmSync(emptyWorkspace, { recursive: true, force: true });
  }
}
{
  const fixtureDir = mkdtempSync(join(tmpdir(), "tier-plan-mode-"));
  const taskPlanPath = createTierPlanFixture(
    root,
    `tier-plan-mode-${process.pid}.md`,
  );
  const commandsPath = join(fixtureDir, "commands.log");
  const fakeBin = join(fixtureDir, "bin");
  mkdirSync(fakeBin);
  writeFileSync(
    join(fakeBin, "bash"),
    '#!/bin/sh\nprintf "%s\\n" "$2" >> "$TIER_PLAN_MODE_COMMANDS"\nexit 0\n',
    { mode: 0o755 },
  );
  const runTier = (args, planFile) => spawnSync(
    process.execPath,
    ["scripts/run-tier.mjs", "standard", ...args],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH}`,
        TASK_PLAN_FILE: planFile,
        TIER_PLAN_MODE_COMMANDS: commandsPath,
      },
    },
  );
  try {
    const taskRun = runTier(["--allow-no-plan"], taskPlanPath);
    assert.equal(taskRun.status, 0, `task-locked standard runner must finish: ${taskRun.stderr}`);
    const taskCommands = readFileSync(commandsPath, "utf8");
    for (const command of [
      "node scripts/check-failure-gate.mjs --fix-stub",
      "node scripts/check-failure-gate.mjs --declared-tier test-standard",
      "node scripts/check-failure-gate.mjs --stubs-only",
      "node scripts/check-regression-guard.mjs --fix-stub",
      "node scripts/check-regression-guard.mjs",
    ]) {
      assert.ok(taskCommands.includes(command), `task run must execute scoped command: ${command}`);
    }
    assert.doesNotMatch(
      taskCommands,
      /(?:check-failure-gate|check-regression-guard)\.mjs[^\n]*--allow-no-plan/,
      "a task plan must not receive the no-plan bypass, even via the standard package script",
    );

    writeFileSync(commandsPath, "");
    const adhocRun = runTier(["--allow-no-plan"], "");
    assert.equal(adhocRun.status, 0, `explicit ad-hoc standard runner must finish: ${adhocRun.stderr}`);
    const adhocCommands = readFileSync(commandsPath, "utf8");
    assert.match(adhocCommands, /check-failure-gate\.mjs[^\n]*--allow-no-plan/);
    assert.match(adhocCommands, /check-regression-guard\.mjs[^\n]*--allow-no-plan/);
  } finally {
    rmSync(taskPlanPath, { force: true });
    rmSync(fixtureDir, { recursive: true, force: true });
  }
}
for (const tier of ALL_VALIDATION_TIERS) {
  const { priority, budgetMs } = runnerContracts[tier];
  const budgetPrefix = budgetMs === null ? "" : `SERIAL_LOCK_BUDGET_MS=${budgetMs} `;
  const allowNoPlan = tier === "fast" ? " --allow-no-plan" : "";
  assert.equal(
    packageJson.scripts?.[`test-${tier}`],
    `${budgetPrefix}node scripts/serial-lock.mjs --resource validation --priority ${priority} -- node scripts/run-tier.mjs ${tier}${allowNoPlan}`,
    `test-${tier} must keep its documented lock priority and post-acquisition budget`,
  );
  if (tier !== "fast") {
    assert.equal(
      packageJson.scripts?.[`test-${tier}:adhoc`],
      `${budgetPrefix}node scripts/serial-lock.mjs --resource validation --priority ${priority} -- node scripts/run-tier.mjs ${tier} --allow-no-plan`,
      `test-${tier}:adhoc must preserve the registered tier's lock and workload settings`,
    );
  }
}
assert.equal(
  packageJson.scripts?.["test-fast"],
  "SERIAL_LOCK_BUDGET_MS=900000 node scripts/serial-lock.mjs --resource validation --priority 1 -- node scripts/run-tier.mjs fast --allow-no-plan",
  "test-fast must retain its Project-workflow ad-hoc fallback",
);
{
  const isolatedCwd = mkdtempSync(join(tmpdir(), "tier-no-context-"));
  try {
    for (const tier of ["standard", "standard-plus", "heavy"]) {
      const result = spawnSync(
        process.execPath,
        [resolve(root, "scripts/run-tier.mjs"), tier],
        {
          cwd: isolatedCwd,
          encoding: "utf8",
          env: {
            ...process.env,
            TASK_PLAN_FILE: "",
            TASK_LOCAL_ID: "",
            TASK_PLAN_REVISION: "",
          },
        },
      );
      assert.equal(result.status, 2, `test-${tier} without context must reject: ${result.stderr}`);
      assert.ok(
        result.stderr.includes(`pnpm run test-${tier}:adhoc`),
        `test-${tier} rejection must explain its explicit ad-hoc route`,
      );
      assert.doesNotMatch(
        `${result.stdout}\n${result.stderr}`,
        /━━━ \[run-tier\] step:/,
        `test-${tier} without context must reject before any workload step`,
      );
    }
  } finally {
    rmSync(isolatedCwd, { recursive: true, force: true });
  }
}
for (const tier of ["test-standard:adhoc", "test-standard-plus:adhoc", "test-heavy:adhoc"]) {
  assert.equal(
    selectExplicitValidation(tier).ok,
    false,
    `${tier} must not be selectable as completion evidence`,
  );
}
// A tier can time out before its summary is printed; the wrapper must still
// identify the interrupted step and release its lock after killing the worker.
{
  const fixtureDir = mkdtempSync(join(tmpdir(), "tier-budget-contract-"));
  const fixtureLock = join(fixtureDir, "lock");
  try {
    const result = spawnSync(
      process.execPath,
      [
        resolve(root, "scripts/serial-lock.mjs"),
        "--resource", "budget-fixture", "--priority", "2", "--",
        process.execPath, "-e",
        'const marker = Buffer.from("━━━ [run-tier] step: synthetic-slow-step ━━━\\n"); ' +
        'process.stdout.write(marker.subarray(0, 1)); ' +
        'setTimeout(() => process.stdout.write(marker.subarray(1)), 10); ' +
        'setInterval(() => {}, 1000)',
      ],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 8_000,
        env: {
          ...process.env,
          SERIAL_LOCK_FILE: fixtureLock,
          SERIAL_LOCK_BUDGET_MS: "600",
          SERIAL_LOCK_KILL_GRACE_MS: "250",
        },
      },
    );
    assert.equal(result.status, 124, `budget fixture must time out: ${result.stderr}`);
    assert.match(
      result.stderr,
      /budget of 600ms exceeded after acquisition .*active step "synthetic-slow-step".*(?:terminating owned workers|owned cleanup confirmed)/,
      "timeout diagnostics must name the interrupted tier step",
    );
    assert.equal(existsSync(fixtureLock), false, "timeout must release the serialized lock");
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
}
// The registered service cannot observe a command beyond its own window.
// Pending is never a pass: the detached worker must retain the real exit and log.
{
  const retentionFixtureDir = mkdtempSync(join(tmpdir(), "validation-retention-"));
  const now = Date.UTC(2026, 8, 29, 12);
  const expiredId = "00000000-0000-0000-0000-000000000001";
  const boundaryId = "00000000-0000-0000-0000-000000000002";
  const recentId = "00000000-0000-0000-0000-000000000003";
  const missingLogId = "00000000-0000-0000-0000-000000000004";
  const activeId = "00000000-0000-0000-0000-000000000005";
  const malformedId = "00000000-0000-0000-0000-000000000006";
  const newerLogId = "00000000-0000-0000-0000-000000000007";
  const fixtureStatePath = (id) => join(retentionFixtureDir, `${id}.json`);
  const fixtureLogPath = (id) => join(retentionFixtureDir, `${id}.log`);
  const setMtime = (path, timestamp) => {
    const seconds = timestamp / 1000;
    utimesSync(path, seconds, seconds);
  };
  const makeRun = (id, {
    status = "PASSED",
    ageMs,
    logAgeMs = ageMs,
    missingLog = false,
  }) => {
    const completedAt = new Date(now - ageMs).toISOString();
    writeFileSync(fixtureStatePath(id), JSON.stringify({
      id,
      status,
      completedAt: status === "RUNNING" ? undefined : completedAt,
      log: fixtureLogPath(id),
    }));
    setMtime(fixtureStatePath(id), now - ageMs);
    if (!missingLog) {
      writeFileSync(fixtureLogPath(id), `fixture output for ${id}`);
      setMtime(fixtureLogPath(id), now - logAgeMs);
    }
  };
  try {
    makeRun(expiredId, { ageMs: VALIDATION_RUN_RETENTION_MS + 1 });
    makeRun(boundaryId, { ageMs: VALIDATION_RUN_RETENTION_MS });
    makeRun(recentId, { ageMs: VALIDATION_RUN_RETENTION_MS - 1 });
    makeRun(missingLogId, {
      ageMs: VALIDATION_RUN_RETENTION_MS + 1,
      missingLog: true,
    });
    makeRun(activeId, {
      status: "RUNNING",
      ageMs: VALIDATION_RUN_RETENTION_MS + 1,
    });
    makeRun(newerLogId, {
      ageMs: VALIDATION_RUN_RETENTION_MS + 1,
      logAgeMs: 0,
    });
    writeFileSync(fixtureStatePath(malformedId), "{malformed");
    writeFileSync(fixtureLogPath(malformedId), "unclassified output");
    setMtime(fixtureStatePath(malformedId), now - VALIDATION_RUN_RETENTION_MS - 1);
    setMtime(fixtureLogPath(malformedId), now - VALIDATION_RUN_RETENTION_MS - 1);
    const unmatchedLog = join(retentionFixtureDir, "unmatched.log");
    writeFileSync(unmatchedLog, "no record proves this is terminal");
    setMtime(unmatchedLog, now - VALIDATION_RUN_RETENTION_MS - 1);

    const result = cleanupExpiredRuns(retentionFixtureDir, now);
    assert.deepEqual(result, { removedRecords: 2, removedLogs: 1 });
    assert.equal(existsSync(fixtureStatePath(expiredId)), false, "an expired terminal record must be removed");
    assert.equal(existsSync(fixtureLogPath(expiredId)), false, "its expired matching log must be removed");
    assert.equal(existsSync(fixtureStatePath(missingLogId)), false, "an expired terminal record is removable when its log is already missing");
    assert.equal(existsSync(fixtureStatePath(boundaryId)), true, "a record exactly at the retention boundary is not older than the limit");
    assert.equal(existsSync(fixtureLogPath(boundaryId)), true, "a boundary-age log must be preserved");
    assert.equal(existsSync(fixtureStatePath(recentId)), true, "a recent terminal record must be preserved");
    assert.equal(existsSync(fixtureStatePath(activeId)), true, "an old RUNNING record must be preserved");
    assert.equal(existsSync(fixtureLogPath(activeId)), true, "an old active run log must be preserved");
    assert.equal(existsSync(fixtureStatePath(newerLogId)), true, "a terminal record with a recent log must be preserved");
    assert.equal(existsSync(fixtureLogPath(newerLogId)), true, "a log newer than the retention period must be preserved");
    assert.equal(existsSync(fixtureStatePath(malformedId)), true, "an unreadable record must be preserved");
    assert.equal(existsSync(fixtureLogPath(malformedId)), true, "an unclassified log must be preserved");
    assert.equal(existsSync(unmatchedLog), true, "a log without a matching terminal record must be preserved");
  } finally {
    rmSync(retentionFixtureDir, { recursive: true, force: true });
  }

  // A terminal run can be compacted and later lose its raw log to the
  // aggregate budget, but its bounded failure evidence must remain queryable.
  {
    const budgetFixtureDir = mkdtempSync(join(tmpdir(), "validation-log-budget-"));
    const now = Date.now();
    const recordPathFor = (id) => join(budgetFixtureDir, `${id}.json`);
    const logPathForBudget = (id) => join(budgetFixtureDir, `${id}.log`);
    const setFixtureMtime = (path, timestamp) => {
      const seconds = timestamp / 1000;
      utimesSync(path, seconds, seconds);
    };
    const idFor = (index) => `00000000-0000-0000-0000-${String(index).padStart(12, "0")}`;
    const terminalIds = [];
    try {
      for (let index = 1; index <= 33; index += 1) {
        const id = idFor(index);
        terminalIds.push(id);
        const completedAt = now - (33 - index) * 1_000;
        const logPath = logPathForBudget(id);
        if (index === 2) {
          const diagnostic = Buffer.from(
            '\n[run-tier] FAILED at step "test" (exit 7)\n' +
            "Jest failure diagnostics:\n" +
            "FAIL artifacts/api-server/src/inventoryEdit.test.ts\n" +
            "  Test: inventory edit saves the updated description\n" +
            "  Error:\nError: expected updated description to be saved\n" +
            "    at inventoryEdit.test.ts:42:11\n",
          );
          writeFileSync(logPath, Buffer.concat([
            Buffer.alloc(VALIDATION_RUN_MAX_LOG_BYTES + 128, 0x78),
            diagnostic,
          ]));
        } else {
          writeFileSync(logPath, Buffer.alloc(0));
          truncateSync(logPath, VALIDATION_RUN_MAX_LOG_BYTES + 1);
        }
        writeFileSync(recordPathFor(id), JSON.stringify({
          id,
          status: index === 2 ? "FAILED" : "PASSED",
          exitCode: index === 2 ? 1 : 0,
          command: ["synthetic-validation"],
          completedAt: new Date(completedAt).toISOString(),
          log: logPath,
        }));
        setFixtureMtime(logPath, completedAt);
        setFixtureMtime(recordPathFor(id), completedAt);
      }

      const activeId = idFor(999);
      const activeLog = logPathForBudget(activeId);
      writeFileSync(activeLog, Buffer.alloc(0));
      truncateSync(activeLog, VALIDATION_TOTAL_LOG_BUDGET_BYTES + 1);
      writeFileSync(recordPathFor(activeId), JSON.stringify({
        id: activeId,
        status: "RUNNING",
        pid: process.pid,
        startedAt: new Date(now - VALIDATION_RUN_RETENTION_MS - 1).toISOString(),
        log: activeLog,
      }));
      setFixtureMtime(activeLog, now - VALIDATION_RUN_RETENTION_MS - 1);
      setFixtureMtime(recordPathFor(activeId), now - VALIDATION_RUN_RETENTION_MS - 1);

      const currentRunId = terminalIds[0];
      const result = cleanupExpiredRuns(budgetFixtureDir, now, currentRunId);
      assert.deepEqual(
        result,
        { removedRecords: 0, removedLogs: 1 },
        "aggregate pressure should evict only the oldest eligible terminal log",
      );

      const failedId = terminalIds[1];
      const failedRecordPath = recordPathFor(failedId);
      const failedLogPath = logPathForBudget(failedId);
      assert.equal(existsSync(failedRecordPath), true, "budget eviction must retain the failed status record");
      assert.equal(existsSync(failedLogPath), false, "the oldest terminal log should be evicted first");
      const failedState = JSON.parse(readFileSync(failedRecordPath, "utf8"));
      assert.equal(failedState.failureStep, "test", "the failed step must survive log eviction");
      assert.equal(failedState.failureStepExitCode, 7, "the failed step exit status must survive log eviction");
      assert.ok(
        Buffer.byteLength(failedState.failureDiagnostics, "utf8") <= VALIDATION_FAILURE_DIAGNOSTIC_MAX_BYTES,
        "persisted failure diagnostics must stay within their byte cap",
      );

      let statusStdout = "";
      let statusStderr = "";
      const originalLog = console.log;
      const originalError = console.error;
      let statusCode;
      try {
        console.log = (...parts) => { statusStdout += `${parts.join(" ")}\n`; };
        console.error = (...parts) => { statusStderr += `${parts.join(" ")}\n`; };
        statusCode = status(failedId, budgetFixtureDir);
      } finally {
        console.log = originalLog;
        console.error = originalError;
      }
      assert.equal(statusCode, 1, "status must preserve the failed overall exit code");
      assert.match(statusStdout, /log: .* \(not retained\)/, "status must disclose raw-log eviction");
      assert.match(statusStderr, /failure-step=test \(step exit=7\)/);
      assert.match(statusStderr, /inventoryEdit\.test\.ts/);
      assert.match(statusStderr, /inventory edit saves the updated description/);
      assert.match(statusStderr, /expected updated description to be saved/);
      assert.match(statusStderr, /inventoryEdit\.test\.ts:42:11/);

      const newestId = terminalIds.at(-1);
      assert.equal(
        existsSync(logPathForBudget(currentRunId)),
        true,
        "the explicitly protected current run's log must survive cleanup",
      );
      assert.equal(
        existsSync(recordPathFor(currentRunId)),
        true,
        "the explicitly protected current run's record must survive cleanup",
      );
      assert.ok(
        terminalIds.every((id) => existsSync(recordPathFor(id))),
        "aggregate log eviction must retain every terminal status record until age expiry",
      );
      assert.equal(
        existsSync(logPathForBudget(newestId)),
        true,
        "the newest terminal run's log must be protected during aggregate cleanup",
      );
      assert.equal(
        statSync(logPathForBudget(newestId)).size,
        VALIDATION_RUN_MAX_LOG_BYTES,
        "oversized terminal logs must be compacted to the per-run cap",
      );
      const remainingTerminalBytes = terminalIds
        .filter((id) => existsSync(logPathForBudget(id)))
        .reduce((sum, id) => sum + statSync(logPathForBudget(id)).size, 0);
      assert.equal(
        remainingTerminalBytes,
        VALIDATION_TOTAL_LOG_BUDGET_BYTES,
        "eligible terminal logs must fit the aggregate byte budget",
      );
      assert.equal(
        statSync(activeLog).size,
        VALIDATION_TOTAL_LOG_BUDGET_BYTES + 1,
        "cleanup must not truncate or count an active run log",
      );
      assert.equal(existsSync(recordPathFor(activeId)), true, "cleanup must preserve the active run record");
    } finally {
      rmSync(budgetFixtureDir, { recursive: true, force: true });
    }
  }

  const observer = resolve(root, "scripts/observe-validation.mjs");
  const start = (command, env = process.env) => spawnSync(
    process.execPath,
    [observer, "start", "--wait-ms", "0", "--", ...command],
    { cwd: root, encoding: "utf8", timeout: 5_000, env },
  );
  const readStatus = (id) => spawnSync(
    process.execPath,
    [observer, "status", id],
    { cwd: root, encoding: "utf8", timeout: 5_000 },
  );
  const statePath = (id) => resolve(root, "validation-runs", `${id}.json`);
  const logPathFor = (id) => JSON.parse(readFileSync(statePath(id), "utf8")).log;
  // The deadline finalizer uses the same state/liveness reconciliation as a
  // later status query. Fixture state makes the boundary deterministic.
  {
    const deadlineFixtureDir = mkdtempSync(join(tmpdir(), "observer-deadline-"));
    const makeDeadlineRun = (id, state, logContents = "") => {
      const log = join(deadlineFixtureDir, `${id}.log`);
      const record = join(deadlineFixtureDir, `${id}.json`);
      writeFileSync(log, logContents);
      writeFileSync(record, JSON.stringify({ id, log, command: ["fixture"], ...state }));
      return record;
    };
    const currentStat = readFileSync(`/proc/${process.pid}/stat`, "utf8");
    const currentStartTicks = currentStat
      .slice(currentStat.lastIndexOf(")") + 2)
      .trim()
      .split(/\s+/)[19];
    const completedId = "00000000-0000-0000-0000-000000000101";
    const vanishedId = "00000000-0000-0000-0000-000000000102";
    const activeId = "00000000-0000-0000-0000-000000000103";
    const passedId = "00000000-0000-0000-0000-000000000104";
    const reusedId = "00000000-0000-0000-0000-000000000105";
    try {
      const passedRecord = makeDeadlineRun(passedId, {
        status: "PASSED",
        exitCode: 0,
        signal: null,
        error: null,
        completedAt: new Date().toISOString(),
      });
      assert.equal(
        reportDeadlineResult(passedId, deadlineFixtureDir),
        0,
        "a worker that persisted a pass at the deadline must return its terminal outcome",
      );
      assert.equal(JSON.parse(readFileSync(passedRecord, "utf8")).status, "PASSED");

      const completedRecord = makeDeadlineRun(completedId, {
        status: "FAILED",
        exitCode: 7,
        signal: null,
        failureStep: "synthetic-validation",
        lastStep: "synthetic-validation",
        error: "fixture failure",
        completedAt: new Date().toISOString(),
      });
      assert.equal(
        reportDeadlineResult(completedId, deadlineFixtureDir),
        7,
        "a worker that persisted its terminal outcome at the deadline must return that outcome",
      );
      assert.equal(JSON.parse(readFileSync(completedRecord, "utf8")).status, "FAILED");

      const vanishedRecord = makeDeadlineRun(
        vanishedId,
        {
          pid: 2_147_483_647,
          startTicks: "1",
          status: "RUNNING",
        },
        "━━━ [run-tier] step: synthetic-last-step ━━━\nFAIL [phase=parallel] fixture.test.ts\n",
      );
      assert.equal(
        reportDeadlineResult(vanishedId, deadlineFixtureDir),
        1,
        "a worker that exited before the deadline check must become a failure, not pending",
      );
      const vanished = JSON.parse(readFileSync(vanishedRecord, "utf8"));
      assert.equal(vanished.status, "FAILED");
      assert.equal(vanished.exitCode, 1);
      assert.equal(vanished.failureStep, "observer-worker");
      assert.deepEqual(
        vanished.failurePhases,
        ["parallel"],
        "phase attribution must survive an observer worker loss",
      );
      assert.equal(vanished.lastStep, "synthetic-last-step");
      assert.match(vanished.error, /exited without recording a terminal result; last validation step: synthetic-last-step/);
      assert.ok(vanished.completedAt, "deadline worker-loss failure must be persisted as terminal");

      const reusedRecord = makeDeadlineRun(reusedId, {
        pid: process.pid,
        startTicks: currentStartTicks === "1" ? "2" : "1",
        status: "RUNNING",
      });
      const reusedExitCode = reportDeadlineResult(reusedId, deadlineFixtureDir);
      assert.notEqual(
        reusedExitCode,
        75,
        "a live PID reused by a different process must not remain pending",
      );
      assert.equal(reusedExitCode, 1, "a reused PID must return worker-loss failure");
      const reused = JSON.parse(readFileSync(reusedRecord, "utf8"));
      assert.equal(reused.status, "FAILED", "a reused PID must be persisted as failed");
      assert.equal(reused.exitCode, 1);
      assert.equal(reused.failureStep, "observer-worker");
      assert.match(reused.error, /exited without recording a terminal result/);
      assert.ok(reused.completedAt, "reused-PID worker loss must be persisted as terminal");

      const activeRecord = makeDeadlineRun(activeId, {
        pid: process.pid,
        startTicks: currentStartTicks,
        status: "RUNNING",
      });
      assert.equal(
        reportDeadlineResult(activeId, deadlineFixtureDir),
        75,
        "a verifiably active worker must remain pending at the deadline",
      );
      const active = JSON.parse(readFileSync(activeRecord, "utf8"));
      assert.equal(active.status, "RUNNING", "an active worker's missing result must not be classified as a pass");
      assert.equal(active.completedAt, undefined);
    } finally {
      rmSync(deadlineFixtureDir, { recursive: true, force: true });
    }
  }
  for (const [name, script, expected] of [
    ["pass", 'setTimeout(() => console.log("fixture complete"), 300)', 0],
    ["failure", 'setTimeout(() => process.exit(7), 300)', 7],
  ]) {
    let id;
    try {
      const launch = start([process.execPath, "-e", script]);
      id = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
      assert.equal(launch.status, 75, `${name}: pending must be nonzero: ${launch.stderr}`);
      assert.ok(id, `${name}: missing observation ID: ${launch.stdout}`);
      let terminal;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        terminal = readStatus(id);
        if (terminal.status !== 75) break;
        await new Promise((done) => setTimeout(done, 100));
      }
      assert.equal(terminal.status, expected, `${name}: terminal status not retained: ${terminal.stderr}`);
      assert.match(terminal.stdout, new RegExp(expected === 0 ? "PASSED" : "FAILED"));
      assert.match(terminal.stdout, new RegExp(`exit=${expected}`));
    } finally {
      if (id) {
        rmSync(resolve(root, "validation-runs", `${id}.log`), { force: true });
        rmSync(statePath(id), { force: true });
      }
    }
  }
  for (const [name, script, expectedProcessExit, expectedStep, expectedStepExit, expectedPhases] of [
    [
      "named tier failure",
      'console.log("━━━ [run-tier] step: test ━━━"); console.error("[run-tier] FAILED at step \\"test\\" (exit 7) — tier heavy did not pass."); process.exit(1)',
      1,
      "test",
      7,
    ],
    [
      "host-tool preflight failure",
      'console.error("[validation-preflight] ERROR: node is unavailable"); process.exit(2)',
      2,
      "validation-preflight",
      2,
    ],
    [
      "API Jest phase failure",
      'console.log("━━━ [run-tier] step: test ━━━"); console.error("FAIL [phase=db-serial] fixture.test.ts"); console.error("[run-tier] FAILED at step \\"test\\" (exit 1)"); process.exit(1)',
      1,
      "test",
      1,
      ["db-serial"],
    ],
  ]) {
    let id;
    try {
      const launch = start([process.execPath, "-e", script]);
      id = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
      assert.equal(launch.status, 75, `${name}: run must begin pending: ${launch.stderr}`);
      assert.ok(id, `${name}: missing observation ID`);
      let terminal;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        terminal = readStatus(id);
        if (terminal.status !== 75) break;
        await new Promise((done) => setTimeout(done, 100));
      }
      const persisted = JSON.parse(readFileSync(statePath(id), "utf8"));
      assert.equal(persisted.status, "FAILED", `${name}: failed status must be retained`);
      assert.equal(
        persisted.exitCode,
        expectedProcessExit,
        `${name}: overall process status must be retained`,
      );
      assert.equal(persisted.failureStep, expectedStep, `${name}: failed validation step must be retained`);
      assert.equal(
        persisted.failureStepExitCode,
        expectedStepExit,
        `${name}: failed step exit status must be retained`,
      );
      if (expectedPhases) {
        assert.deepEqual(
          persisted.failurePhases,
          expectedPhases,
          `${name}: failed Jest phases must be retained in the run record`,
        );
        assert.match(
          terminal.stderr,
          /failure-phases=db-serial/,
          `${name}: status output must display retained Jest phases`,
        );
      }
      assert.ok(
        terminal.stderr.includes(
          `[observe-validation] failure-step=${expectedStep} (step exit=${expectedStepExit})`,
        ),
        `${name}: status output must display the failed step exit status`,
      );
      assert.match(readFileSync(persisted.log, "utf8"), /FAILED|validation-preflight/);
    } finally {
      if (id) {
        const log = logPathFor(id);
        rmSync(statePath(id), { force: true });
        rmSync(log, { force: true });
      }
    }
  }
  const waitUntil = async (predicate, message, attempts = 100) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (predicate()) return;
      await new Promise((done) => setTimeout(done, 50));
    }
    assert.fail(message);
  };

  // Exercise the actual detached worker, not only terminal housekeeping. Hold
  // the verbose child open to prove its live log is bounded before it exits.
  for (const expectedExit of [0, 7]) {
    const fixture = mkdtempSync(join(tmpdir(), "observer-log-bound-"));
    const ready = join(fixture, "ready");
    const release = join(fixture, "release");
    let id;
    try {
      const script = `
        const fs = require("node:fs");
        (async () => {
          const deadline = setTimeout(() => process.exit(99), 15000);
          const write = (stream, bytes) => new Promise((done, reject) =>
            stream.write(bytes, error => error ? reject(error) : done()));
          await write(process.stdout, "LOG_BOUND_BEGIN\\n");
          const bytes = Buffer.alloc(65536, "x");
          for (let index = 0; index < ${2 * VALIDATION_RUN_MAX_LOG_BYTES / 65536}; index++)
            await write(index % 2 ? process.stderr : process.stdout, bytes);
          fs.writeFileSync(${JSON.stringify(ready)}, "");
          while (!fs.existsSync(${JSON.stringify(release)}))
            await new Promise(done => setTimeout(done, 20));
          await write(process.stderr, "\\nLOG_BOUND_END\\n");
          await write(process.stderr, '[run-tier] FAILED at step "verbose-fixture" (exit 7)\\n');
          clearTimeout(deadline);
          process.exitCode = ${expectedExit};
        })().catch(() => process.exit(98));
      `;
      const launch = start([process.execPath, "-e", script]);
      id = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
      assert.equal(launch.status, 75, launch.stderr);
      assert.ok(id, "verbose fixture must publish an observation ID");
      await waitUntil(() => {
        assert.ok(statSync(logPathFor(id)).size <= VALIDATION_RUN_MAX_LOG_BYTES,
          "live output must never exceed the per-run disk cap");
        return existsSync(ready)
          && readFileSync(logPathFor(id), "utf8").includes("[observe-validation] log truncated:");
      }, "verbose child did not reach the live truncation boundary");
      assert.equal(JSON.parse(readFileSync(statePath(id), "utf8")).status, "RUNNING",
        "truncating live output must not publish a terminal success");
      writeFileSync(release, "");
      await waitUntil(() => JSON.parse(readFileSync(statePath(id), "utf8")).status !== "RUNNING",
        "verbose child did not publish its terminal result");
      const persisted = JSON.parse(readFileSync(statePath(id), "utf8"));
      assert.equal(persisted.status, expectedExit === 0 ? "PASSED" : "FAILED");
      assert.equal(persisted.exitCode, expectedExit, "truncation must preserve the actual child exit code");
      assert.equal(persisted.logTruncated, true, "terminal metadata must disclose truncation");
      assert.ok(statSync(persisted.log).size <= VALIDATION_RUN_MAX_LOG_BYTES);
      const retained = readFileSync(persisted.log, "utf8");
      assert.match(retained, /^LOG_BOUND_BEGIN\n/);
      assert.match(retained, /\[observe-validation\] log truncated:/);
      assert.match(retained, /LOG_BOUND_END/);
      assert.equal(readStatus(id).status, expectedExit,
        "status must use terminal evidence, not success or failure-looking log text");
      if (expectedExit !== 0) {
        assert.equal(persisted.failureStep, "verbose-fixture");
        assert.equal(persisted.failureStepExitCode, 7);
      }
    } finally {
      // Unblock the child even if a live-log assertion fails.
      writeFileSync(release, "");
      if (id) {
        await waitUntil(() => JSON.parse(readFileSync(statePath(id), "utf8")).status !== "RUNNING",
          "verbose fixture cleanup did not settle", 400);
        const retainedLog = logPathFor(id);
        rmSync(statePath(id), { force: true });
        rmSync(retainedLog, { force: true });
      }
      rmSync(fixture, { recursive: true, force: true });
    }
  }

  // A waiter must remain alive after the launcher returns pending, survive
  // successive lock owners, and retain the actual terminal result.
  const queueFixtureDir = mkdtempSync(join(tmpdir(), "observed-queue-"));
  const queueEnv = {
    ...process.env,
    SERIAL_LOCK_FILE: join(queueFixtureDir, "lock"),
    SERIAL_LOCK_QUEUE_DIR: join(queueFixtureDir, "queue"),
    SERIAL_LOCK_POLL_MS: "25",
    SERIAL_LOCK_BUDGET_MS: "30000",
    SERIAL_LOCK_KILL_GRACE_MS: "1000",
    SERIAL_LOCK_HELPER_TIMEOUT_MS: "1000",
  };
  let holder;
  let successor;
  let holderOutput = "";
  let successorOutput = "";
  let queuedRunId;
  try {
    const startHolder = async (label, onOutput) => {
      const processHandle = spawn(process.execPath, [
        resolve(root, "scripts/serial-lock.mjs"),
        "--resource", "observed-queue", "--priority", "2", "--",
        process.execPath, "-e",
        `console.log(${JSON.stringify(`${label} ready`)}); setInterval(() => {}, 1000)`,
      ], { cwd: root, env: queueEnv, stdio: ["ignore", "pipe", "pipe"] });
      processHandle.stdout.setEncoding("utf8");
      processHandle.stderr.setEncoding("utf8");
      processHandle.stdout.on("data", (chunk) => { onOutput(chunk); });
      processHandle.stderr.on("data", (chunk) => { onOutput(chunk); });
      return processHandle;
    };
    const stopHolder = async (processHandle, label) => {
      if (processHandle.exitCode !== null || processHandle.signalCode !== null) return;
      await new Promise((done, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} did not stop`)), 5_000);
        processHandle.once("close", () => { clearTimeout(timer); done(); });
        processHandle.kill("SIGTERM");
      });
    };

    holder = await startHolder("first queue holder", (chunk) => { holderOutput += chunk; });
    await waitUntil(
      () => holderOutput.includes("lock acquired"),
      `first queue fixture holder failed to acquire lock: ${holderOutput}`,
    );

    // Queue a successor before the observed run so this fixture proves that
    // ownership can pass through another holder without losing the waiter.
    successor = await startHolder("successor queue holder", (chunk) => { successorOutput += chunk; });
    await waitUntil(
      () => successorOutput.includes("queued, waiting"),
      `successor did not queue behind the first holder: ${successorOutput}`,
    );

    const launch = spawnSync(process.execPath, [
      observer, "start", "--wait-ms", "150", "--",
      process.execPath, resolve(root, "scripts/serial-lock.mjs"),
      "--resource", "observed-queue", "--priority", "2", "--",
      process.execPath, "-e",
      'setTimeout(() => console.log("queued validation completed"), 250)',
    ], {
      cwd: root,
      encoding: "utf8",
      timeout: 5_000,
      env: queueEnv,
    });
    queuedRunId = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
    assert.equal(launch.status, 75, `queued run must return pending, not pass: ${launch.stderr}`);
    assert.ok(queuedRunId, `queued run must expose its observation ID: ${launch.stdout}`);
    assert.equal(
      JSON.parse(readFileSync(statePath(queuedRunId), "utf8")).status,
      "RUNNING",
      "a run whose observer window ends during lock wait must remain visibly active",
    );
    await waitUntil(
      () => readFileSync(logPathFor(queuedRunId), "utf8").includes("queued, waiting"),
      "detached worker did not reach the serialized queue",
    );
    assert.equal(readStatus(queuedRunId).status, 75, "queued run must remain pending before lock release");

    await stopHolder(holder, "first queue fixture holder");
    await waitUntil(
      () => successorOutput.includes("lock acquired"),
      `successor did not acquire ownership after the first holder exited: ${successorOutput}`,
    );
    assert.equal(
      readStatus(queuedRunId).status,
      75,
      "observed run must remain pending while the successor owns the lock",
    );
    assert.doesNotMatch(
      readFileSync(logPathFor(queuedRunId), "utf8"),
      /queued validation completed/,
      "observed command must not start while a successor owns the lock",
    );

    await stopHolder(successor, "successor queue fixture holder");
    await waitUntil(
      () => readStatus(queuedRunId).status !== 75,
      "queued validation did not record a terminal result after lock release",
    );
    const terminal = readStatus(queuedRunId);
    assert.equal(terminal.status, 0, `queued validation should pass: ${terminal.stderr}`);
    assert.match(terminal.stdout, /PASSED/);
    const queuedLog = readFileSync(logPathFor(queuedRunId), "utf8");
    assert.match(queuedLog, /lock acquired after \d+(?:\.\d+)?s wait/);
    assert.match(queuedLog, /queued validation completed/);
  } finally {
    // Early assertion failures reach here with holders or the queued worker
    // still live. Confirm they stopped before removing their lock/queue
    // directory, and never delete a record whose worker is still running.
    const stopFixtureProcess = (processHandle) => new Promise((done) => {
      if (!processHandle || processHandle.exitCode !== null || processHandle.signalCode !== null) {
        done(true);
        return;
      }
      const timer = setTimeout(() => done(false), 5_000);
      processHandle.once("close", () => { clearTimeout(timer); done(true); });
      processHandle.kill("SIGTERM");
    });
    const holdersStopped = (await stopFixtureProcess(holder)) && (await stopFixtureProcess(successor));
    let queuedTerminal = true;
    if (queuedRunId) {
      let state = JSON.parse(readFileSync(statePath(queuedRunId), "utf8"));
      if (state.status === "RUNNING") {
        try { process.kill(state.pid, "SIGTERM"); } catch (error) { if (error.code !== "ESRCH") throw error; }
        const deadline = Date.now() + 5_000;
        while (state.status === "RUNNING" && Date.now() < deadline) {
          await new Promise((done) => setTimeout(done, 50));
          state = JSON.parse(readFileSync(statePath(queuedRunId), "utf8"));
        }
      }
      queuedTerminal = state.status !== "RUNNING";
      if (queuedTerminal) {
        rmSync(statePath(queuedRunId), { force: true });
        rmSync(state.log, { force: true });
      } else {
        console.error(`Retained running queue-fixture observation: ${queuedRunId}`);
      }
    }
    if (holdersStopped && queuedTerminal) {
      rmSync(queueFixtureDir, { recursive: true, force: true });
    } else {
      console.error(`Retained uncertain queue fixture: ${queueFixtureDir}`);
    }
  }

  // A killed observer worker cannot leave a RUNNING record that callers might
  // mistake for success; status converts the missing result into durable failure.
  let vanishedRunId;
  const orphanFixtureDir = mkdtempSync(join(tmpdir(), "observer-orphan-"));
  const orphanFinished = join(orphanFixtureDir, "finished");
  try {
    const launch = start([
      process.execPath, "-e",
      'console.log("━━━ [run-tier] step: synthetic-first-step ━━━"); ' +
      'console.log("━━━ [run-tier] step: synthetic-last-step ━━━"); ' +
      'console.log("vanished-worker fixture started"); ' +
      `setTimeout(() => require("node:fs").writeFileSync(${JSON.stringify(orphanFinished)}, "finished"), 700)`,
    ]);
    vanishedRunId = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
    assert.equal(launch.status, 75, `vanished-worker fixture must begin pending: ${launch.stderr}`);
    assert.ok(vanishedRunId, "vanished-worker fixture must provide an observation ID");
    await waitUntil(
      () => readFileSync(logPathFor(vanishedRunId), "utf8").includes("vanished-worker fixture started"),
      "fixture command did not start before terminating its observer worker",
    );
    const runState = JSON.parse(readFileSync(statePath(vanishedRunId), "utf8"));
    process.kill(runState.pid, "SIGKILL");

    const failed = readStatus(vanishedRunId);
    assert.equal(failed.status, 1, "vanished worker must produce a failing status");
    assert.match(failed.stdout, /FAILED/);
    assert.match(failed.stderr, /failure-step=observer-worker/);
    const persisted = JSON.parse(readFileSync(statePath(vanishedRunId), "utf8"));
    assert.equal(persisted.status, "FAILED");
    assert.equal(persisted.exitCode, 1);
    assert.equal(persisted.failureStep, "observer-worker");
    assert.equal(persisted.lastStep, "synthetic-last-step");
    assert.match(persisted.error, /exited without recording a terminal result; last validation step: synthetic-last-step/);
    assert.match(failed.stderr, /failure-step=observer-worker: .*last validation step: synthetic-last-step/);
    assert.ok(persisted.completedAt, "worker-loss failure must include a terminal timestamp");

    const repeated = readStatus(vanishedRunId);
    assert.equal(repeated.status, 1, "a repeated status check must preserve the failure");
    assert.equal(JSON.parse(readFileSync(statePath(vanishedRunId), "utf8")).error, persisted.error);
    // Output now belongs to the bounded worker pipe. After killing that owner,
    // observe command settlement independently rather than expecting more logs.
    await waitUntil(
      () => existsSync(orphanFinished),
      "orphaned fixture command did not finish cleanly",
    );
    assert.equal(readStatus(vanishedRunId).status, 1,
      "command completion after worker loss must not repair missing terminal evidence");
  } finally {
    if (vanishedRunId) {
      const log = logPathFor(vanishedRunId);
      rmSync(statePath(vanishedRunId), { force: true });
      rmSync(log, { force: true });
    }
    rmSync(orphanFixtureDir, { recursive: true, force: true });
  }

  // A log without a run-tier marker still reports the original observer-worker failure.
  let noStepRunId;
  const noStepFixtureDir = mkdtempSync(join(tmpdir(), "observer-orphan-no-step-"));
  const noStepFinished = join(noStepFixtureDir, "finished");
  try {
    const launch = start([
      process.execPath, "-e",
      'console.log("worker-loss fixture without a tier marker"); ' +
      `setTimeout(() => require("node:fs").writeFileSync(${JSON.stringify(noStepFinished)}, "finished"), 700)`,
    ]);
    noStepRunId = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
    assert.equal(launch.status, 75, `no-step fixture must begin pending: ${launch.stderr}`);
    assert.ok(noStepRunId, "no-step fixture must provide an observation ID");
    await waitUntil(
      () => readFileSync(logPathFor(noStepRunId), "utf8").includes("worker-loss fixture without a tier marker"),
      "no-step fixture command did not start before terminating its observer worker",
    );
    const runState = JSON.parse(readFileSync(statePath(noStepRunId), "utf8"));
    process.kill(runState.pid, "SIGKILL");

    const failed = readStatus(noStepRunId);
    assert.equal(failed.status, 1, "a missing step marker must not change the worker-loss status");
    assert.match(failed.stderr, /failure-step=observer-worker: .*exited without recording a terminal result/);
    assert.doesNotMatch(failed.stderr, /last validation step:/);
    const persisted = JSON.parse(readFileSync(statePath(noStepRunId), "utf8"));
    assert.equal(persisted.failureStep, "observer-worker");
    assert.equal(persisted.lastStep, null);
    assert.match(persisted.error, /exited without recording a terminal result/);
    assert.doesNotMatch(persisted.error, /last validation step:/);
    await waitUntil(
      () => existsSync(noStepFinished),
      "no-step orphaned fixture command did not finish cleanly",
    );
    assert.equal(readStatus(noStepRunId).status, 1);
  } finally {
    if (noStepRunId) {
      const log = logPathFor(noStepRunId);
      rmSync(statePath(noStepRunId), { force: true });
      rmSync(log, { force: true });
    }
    rmSync(noStepFixtureDir, { recursive: true, force: true });
  }

  {
    const selectedPlan = ".local/tasks/observer-plan-handoff-fixture.md";
    const launch = start(
      [process.execPath, "-e", 'process.stdout.write(process.env.TASK_PLAN_FILE ?? "<unset>")'],
      { ...process.env, TASK_PLAN_FILE: selectedPlan },
    );
    const id = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
    try {
      assert.equal(launch.status, 75, `task-plan handoff must remain pending: ${launch.stderr}`);
      assert.ok(id, "task-plan handoff must provide an observation ID");
      let terminal;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        terminal = readStatus(id);
        if (terminal.status !== 75) break;
        await new Promise((done) => setTimeout(done, 100));
      }
      assert.equal(terminal.status, 0, `task-plan handoff worker must pass: ${terminal.stderr}`);
      const logPath = terminal.stdout.match(/log: ([^\n;]+)/)?.[1];
      assert.ok(logPath, "task-plan handoff log path must be visible");
      assert.equal(
        readFileSync(logPath, "utf8"),
        selectedPlan,
        "the detached observed worker must receive the plan selected by the launcher",
      );
    } finally {
      // This fixture runs in the live observer directory. Remove only its own
      // terminal record; a still-running record is ownership evidence.
      if (id) {
        let state = null;
        try {
          state = JSON.parse(readFileSync(statePath(id), "utf8"));
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        if (state && state.status !== "RUNNING") {
          rmSync(state.log, { force: true });
          rmSync(statePath(id), { force: true });
        }
      }
    }
    // Regression guard: fixture observations must not accumulate in the live
    // retention directory, where they consume the shared log budget.
    assert.equal(existsSync(statePath(id)), false, "task-plan handoff fixture must remove its terminal record");
    assert.equal(
      existsSync(resolve(root, "validation-runs", `${id}.log`)),
      false,
      "task-plan handoff fixture must remove its terminal log",
    );
  }
  const fixtureDir = mkdtempSync(join(tmpdir(), "observed-budget-"));
  let budgetRunId;
  try {
    const launch = spawnSync(process.execPath, [
      observer, "start", "--wait-ms", "0", "--",
      process.execPath, resolve(root, "scripts/serial-lock.mjs"),
      "--resource", "observed-budget", "--",
      process.execPath, "-e",
      'console.log("━━━ [run-tier] step: synthetic-timeout ━━━"); setInterval(() => {}, 1000)',
    ], {
      cwd: root,
      encoding: "utf8",
      timeout: 5_000,
      env: {
        ...process.env,
        SERIAL_LOCK_FILE: join(fixtureDir, "lock"),
        SERIAL_LOCK_BUDGET_MS: "500",
        SERIAL_LOCK_KILL_GRACE_MS: "250",
      },
    });
    budgetRunId = launch.stdout.match(/started ([0-9a-f-]{36})/)?.[1];
    assert.equal(launch.status, 75, launch.stderr);
    assert.ok(budgetRunId, "timeout fixture must provide an observation ID");
    let terminal;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      terminal = readStatus(budgetRunId);
      if (terminal.status !== 75) break;
      await new Promise((done) => setTimeout(done, 100));
    }
    assert.equal(terminal.status, 124, `true execution timeout must stay nonzero: ${terminal.stderr}`);
    const logPath = terminal.stdout.match(/log: ([^\n;]+)/)?.[1];
    assert.ok(logPath, "timeout log path must be visible");
    assert.match(readFileSync(logPath, "utf8"), /active step "synthetic-timeout"/);
  } finally {
    if (budgetRunId) {
      let state;
      try {
        state = JSON.parse(readFileSync(statePath(budgetRunId), "utf8"));
      } catch {
        state = null;
      }
      if (state && state.status !== "RUNNING") {
        rmSync(statePath(budgetRunId), { force: true });
        rmSync(state.log, { force: true });
      }
    }
    rmSync(fixtureDir, { recursive: true, force: true });
  }
}
// Regression guard: a transported completion resume ID is consumed by the
// top-level runner and must not reach step environments, where nested ad-hoc
// runners (including this contract's canonical-tier fixture) would otherwise
// block with "recovery requires a current sealed task context".
{
  const resumeRead = tierRunner.indexOf("process.env.VALIDATION_RESUME_ATTEMPT;");
  const resumeDelete = tierRunner.indexOf("delete process.env.VALIDATION_RESUME_ATTEMPT;");
  const firstStepEnv = tierRunner.indexOf("let executionEnvironment = process.env;");
  assert.ok(resumeRead > 0, "run-tier must read the transported resume ID");
  assert.ok(
    resumeDelete > resumeRead && resumeDelete < firstStepEnv,
    "run-tier must remove the transported resume ID before step environments are derived",
  );
}
assert.match(
  tierRunner,
  /assertTierLock\(\{ requestedTier: tier, allowNoPlan \}\)/,
  "the real tier runner must enforce task-plan locking before resolving steps",
);
assert.match(
  readFileSync(resolve(root, "scripts/run-locked-tier.mjs"), "utf8"),
  /resolveTaskCompletionSelection\(planFile\)[\s\S]*TASK_PLAN_FILE: plan\.path/,
  "the locked runner must resolve one plan-selected tier and pass its plan context to the real runner",
);
assert.match(
  serialLock,
  /MAX_TIMER_DELAY_MS = 2_147_483_647[\s\S]*budgetMs > MAX_TIMER_DELAY_MS[\s\S]*or omit the variable for no execution budget/,
  "the serial lock must distinguish an omitted execution budget from an explicitly invalid value",
);
assert.match(
  serialLock,
  /SERIAL_LOCK_INHERITED_FILE[\s\S]*inheritedPathIsCurrent[\s\S]*explicitLockFile === inheritedLockFile[\s\S]*inheritedHeldResources\.has\(lockResource\)[\s\S]*defaultLockFile[\s\S]*explicitLockFile \|\| defaultLockFile/,
  "nested serial locks must derive a new resource lock path instead of inheriting a parent resource's lock file",
);
for (const setting of [
  "SERIAL_LOCK_POLL_MS",
  "SERIAL_LOCK_TIMEOUT_MS",
  "SERIAL_LOCK_HEARTBEAT_MS",
  "SERIAL_LOCK_STALE_HEARTBEAT_MS",
  "SERIAL_LOCK_PRIORITY_GRACE_MS",
  "SERIAL_LOCK_MAX_HOLD_MS",
  "SERIAL_LOCK_KILL_GRACE_MS",
  "SERIAL_LOCK_GROUP_POLL_MS",
]) {
  assert.match(
    serialLock,
    new RegExp(`positiveIntegerSetting\\(\\s*"${setting}"`),
    `${setting} must use the fail-closed timing parser`,
  );
}
const heartbeatStaleGuardIndex = serialLock.indexOf(
  "if (STALE_HEARTBEAT_MS <= HEARTBEAT_MS)",
);
assert.ok(
  heartbeatStaleGuardIndex >= 0 &&
    heartbeatStaleGuardIndex < serialLock.indexOf("function enqueue()") &&
    heartbeatStaleGuardIndex < serialLock.indexOf("function tryAcquire()"),
  "the heartbeat/stale relationship must be rejected before queue publication or lease acquisition",
);
assert.match(
  serialLock,
  /SERIAL_LOCK_STALE_HEARTBEAT_MS[\s\S]*must be greater than[\s\S]*SERIAL_LOCK_HEARTBEAT_MS/,
  "the unsafe heartbeat/stale relationship must name both conflicting settings and the required relation",
);

assert.match(
  tierRunner,
  /queue-wait before start:/,
  "the tier report must report queue wait separately from execution time",
);
assert.match(
  tierRunner,
  /tier execution after lock:/,
  "the tier report must keep execution time separate from queue wait time",
);
assert.match(
  tierRunner,
  /execution budget after lock:[\s\S]*headroom at report:/,
  "budgeted tiers must report their bounded post-lock budget and remaining headroom",
);
assert.match(
  parityReport,
  /`CI` → `Portable validation` →\s*`pnpm run test-standard-plus:adhoc`/,
  "the parity report must name the explicit standard-plus ad-hoc command as the single remote validation path",
);
assert.match(
  parityReport,
  /`protected-map-concurrency`[\s\S]*\*\*absent from remote CI\*\*/,
  "the parity report must keep heavy-only coverage explicitly local",
);
assert.match(
  workspaceGuide,
  /`standard-plus`[\s\S]*standard \+ `schema-check`[\s\S]*`heavy`[\s\S]*`protected-map-concurrency`/,
  "workspace documentation must describe cumulative local tier scope",
);
{
  // Active guidance must describe the real initial order and must not promise
  // repair of sealed plans: admitted runs strip --fix-stub, so those steps fail.
  const assertTierGuidance = (text) => {
    const prose = text.replace(/\s+/g, " ");
    const [first, second] = fastSteps.map(([name]) => name);
    assert.deepEqual([first, second], ["node-runtime", "gate-guard"],
      "fast must begin with node-runtime then gate-guard");
    assert.doesNotMatch(prose, new RegExp(`\`${second}\`[^|]{0,80}?\\bfirst step`),
      `guidance must not call ${second} the first step`);
    assert.match(prose, new RegExp(`\`${first}\`[^|]*\\|[^|]*first step in every tier`),
      `guidance must name ${first} as the first step`);
    assert.match(prose, new RegExp(`\`${second}\`[^|]{0,80}?(?:second|after \`${first}\`)`),
      `guidance must place ${second} after ${first}`);
    const fixRow = /\| `plan-gate-fix` \|([^|]*)\|/.exec(prose)?.[1] ?? "";
    assert.ok(fixRow, "guidance must describe plan-gate-fix");
    assert.doesNotMatch(fixRow, /auto-remediat|always exits 0/i,
      "plan-gate-fix guidance must not promise sealed-plan repair or unconditional success");
    assert.match(fixRow, /sealed[^;]*strict[^;]*can fail/i,
      "plan-gate-fix guidance must state sealed plans run a strict check that can fail");
    assert.match(fixRow, /no-plan[^;]*no-op/i, "ad-hoc no-plan plan-gate-fix must be described as a no-op");
  };
  assertTierGuidance(workspaceGuide);
  assert.throws(() => assertTierGuidance(workspaceGuide.replace(
    "runs second in every tier, immediately after `node-runtime`", "is the first step in every tier")),
  /must not call gate-guard the first step/);
  assert.throws(() => assertTierGuidance(workspaceGuide.replace(
    /\| `plan-gate-fix` \|[^\n]*/, "| `plan-gate-fix` | fast (auto-remediate; always exits 0) |")),
  /must not promise sealed-plan repair/);
  assert.match(tierRunner,
    /if \(lock\.id && \(name === "plan-gate-fix" \|\| name === "regression-guard-fix"\)\)[\s\S]*?command\.replace\(" --fix-stub", ""\)/,
    "sealed task runs must replace fix-stub commands with strict checks");
}
assert.equal(
  ciWorkflow.split("pnpm run test-standard-plus:adhoc").length - 1,
  1,
  "CI must invoke the explicit standard-plus ad-hoc command exactly once",
);
assert.doesNotMatch(
  ciWorkflow,
  /pnpm run test-standard-plus(?:\s|$)/m,
  "CI must not invoke the registered standard-plus command without task context",
);

assert.match(
  packageJson.engines?.node ?? "",
  /^>=24\.12\.0 <25$/,
  "package.json must accept the Replit pnpm launcher while staying within Node 24",
);
assert.equal(nodeVersion, "24.13.0", ".node-version must keep the pinned Node patch");
assert.match(replit, /modules = \["nodejs-24"/, "Replit must use the Node 24 module");
assert.match(
  githubSetup,
  /node-version-file:\s*\.node-version/,
  "GitHub Actions must install the pinned repository Node version",
);

const runtimeCheck = spawnSync(process.execPath, ["scripts/check-node-runtime.mjs"], {
  cwd: root,
  encoding: "utf8",
});
assert.equal(runtimeCheck.status, 0, runtimeCheck.stderr);
assert.match(
  runtimeCheck.stdout,
  /Node runtime contract OK: 24\.13\.0/,
  "runtime diagnostics must confirm the active pinned version",
);
assert.doesNotMatch(
  `${runtimeCheck.stdout}\n${runtimeCheck.stderr}`,
  /Unsupported engine|does not match/,
  "runtime diagnostics must not report a stale engine mismatch",
);

const timeoutReportScript = resolve(root, "scripts/test-timeout-report.mjs");
const resultPublisherScript = resolve(root, "scripts/publish-test-result.mjs");
const timeoutFixtureDir = mkdtempSync(join(tmpdir(), "timeout-report-contract-"));
const testAllScript = resolve(root, "scripts/test-all.sh");
const testAllSource = readFileSync(testAllScript, "utf8");

// Synthetic test-all workloads write only fixture-private outputs. Admit them
// through the real shared-results wrapper, but on a fixture-local lease:
// a bare SERIAL_LOCK_HELD_RESOURCES label is rejected by test-all, which
// would otherwise queue the fixture behind (or strand it on) the live
// workspace lease and turn unrelated contention into a false failure.
const INHERITED_LOCK_CONTEXT = [
  "SERIAL_LOCK_HELD_PID",
  "SERIAL_LOCK_HELD_RESOURCES",
  "SERIAL_LOCK_HELD_TOKEN",
  "SERIAL_LOCK_FILE",
  "SERIAL_LOCK_INHERITED_FILE",
  "SERIAL_LOCK_QUEUE_DIR",
  "SERIAL_LOCK_WAIT_SECS",
  "SERIAL_LOCK_ACQUIRED_AT",
  "SERIAL_LOCK_RESOURCE",
  "SERIAL_LOCK_PRIORITY",
  "SERIAL_LOCK_BUDGET_MS",
  "OWNED_WORKER_LEASE",
  "OWNED_WORKER_TOKEN",
  "OWNED_WORKER_STALE_MS",
];

function isolatedTestAllLock(fixtureDir) {
  return join(fixtureDir, "shared-test-results.lock");
}

function runIsolatedTestAll(fixtureDir, { env, timeout, script = testAllScript }) {
  const fixtureEnv = { ...env };
  for (const name of INHERITED_LOCK_CONTEXT) delete fixtureEnv[name];
  const lockFile = isolatedTestAllLock(fixtureDir);
  const result = spawnSync(process.execPath, [
    resolve(root, "scripts/serial-lock.mjs"),
    "--resource", "shared-test-results", "--priority", "2", "--",
    "bash", script,
  ], {
    cwd: root,
    encoding: "utf8",
    timeout,
    env: {
      ...fixtureEnv,
      SERIAL_LOCK_FILE: lockFile,
      SERIAL_LOCK_QUEUE_DIR: join(fixtureDir, "shared-test-results.queue"),
    },
  });
  // Regression guard: the fixture must have used its private lease, not the
  // live workspace lease, and must have been admitted without queueing.
  assert.ok(
    existsSync(`${lockFile}.guard`),
    `synthetic test-all fixture did not use its isolated lease:\n${result.stdout}\n${result.stderr}`,
  );
  assert.doesNotMatch(
    `${result.stdout}\n${result.stderr}`,
    /queued, waiting/,
    "a synthetic test-all fixture must never queue behind another lease holder",
  );
  return result;
}

function removeTestAllFixture(fixtureDir) {
  // A remaining fixture lease means its owned work was not confirmed finished.
  if (existsSync(isolatedTestAllLock(fixtureDir))) {
    console.error(`Retained uncertain test-all fixture: ${fixtureDir}`);
    return;
  }
  rmSync(fixtureDir, { recursive: true, force: true });
}
const apiTestRunnerSource = readFileSync(
  resolve(root, "artifacts/api-server/scripts/run-tests.mjs"),
  "utf8",
);
const partsTestRunnerSource = readFileSync(
  resolve(root, "artifacts/parts-id/scripts/run-tests.mjs"),
  "utf8",
);

assert.match(
  apiTestRunnerSource,
  /data = stampApiServerResult\(data\);[\s\S]*writeFileSync\(RESULTS_FILE, JSON\.stringify\(data\), "utf8"\)/,
  "API server runner must stamp its suite identity before publishing its result file",
);
assert.match(
  partsTestRunnerSource,
  /data = stampPartsIdResult\(data\);[\s\S]*writeFileSync\((?:RESULTS_FILE|resultsFile), JSON\.stringify\(data\), "utf8"\)/,
  "Parts ID runner must stamp its suite identity before publishing its result file",
);

for (const [suite, stamp] of [
  ["api-server", stampApiServerResult],
  ["parts-id", stampPartsIdResult],
]) {
  const resultFile = join(timeoutFixtureDir, `${suite}-identity.json`);
  writeFileSync(resultFile, JSON.stringify(stamp({ payload: suite })));
  assert.equal(
    JSON.parse(readFileSync(resultFile, "utf8")).validationSuite,
    suite,
    `${suite} runner must persist its own suite identity`,
  );
}
assert.throws(
  () => withValidationSuiteIdentity({ validationSuite: "api-server" }, "parts-id"),
  /does not match publisher suite/,
  "a publisher must reject a conflicting pre-existing suite identity",
);

{
  const sourcePath = join(timeoutFixtureDir, "conflicting-suite-source.json");
  const destinationPath = join(timeoutFixtureDir, "conflicting-suite-result.json");
  writeFileSync(sourcePath, JSON.stringify({
    validationSuite: "api-server",
    numTotalTestSuites: 1,
    numPassedTestSuites: 1,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numTotalTests: 1,
    numPassedTests: 1,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    testResults: [{ testFilePath: "suite.test.js", testResults: [{ status: "passed" }] }],
  }));
  const conflict = spawnSync(
    process.execPath,
    [resultPublisherScript, sourcePath, destinationPath, "run-conflict", "parts-id"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(conflict.status, 1, "root publisher must reject another suite's identity");
  assert.equal(existsSync(destinationPath), false, "conflicting suite evidence must not be stored");
}

function assertSharedPreflightSourceContract(source) {
  const helperStart = source.indexOf("run_preflight_phase() {");
  assert.notEqual(helperStart, -1, "test-all must define the canonical preflight helper");
  const helperEndMatch = /\n\s*# Ensure generated API clients/.exec(source.slice(helperStart));
  assert.ok(helperEndMatch, "preflight helper must end before setup phase declarations");
  const helperEnd = helperStart + helperEndMatch.index;
  const helperBody = source.slice(helperStart, helperEnd);
  const outsideHelper = source.slice(0, helperStart) + source.slice(helperEnd);

  assert.match(
    helperBody,
    /run_owned "\$phase" "\$@"/,
    "the canonical preflight helper must own the child invocation",
  );
  assert.doesNotMatch(
    outsideHelper,
    /run_owned\s+"[^"]*preflight"/,
    "setup phases must not invoke run_owned directly outside the shared helper",
  );
  for (const phase of ["codegen:ensure preflight", "API suite-floor preflight"]) {
    assert.match(
      source,
      new RegExp(`run_preflight_phase[\\s\\\\n]*"${phase.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}"`),
      `setup phase "${phase}" must use the canonical preflight helper`,
    );
  }
}

assertSharedPreflightSourceContract(testAllSource);
assert.throws(
  () =>
    assertSharedPreflightSourceContract(`
      run_preflight_phase() {
        run_owned "$phase" "$@"
      }
      # Ensure generated API clients
      run_owned "future setup preflight" pnpm --filter @workspace/api-spec run codegen:ensure
    `),
  /must not invoke run_owned directly outside the shared helper/,
  "a direct setup invocation must be rejected by the source contract",
);

assert.match(
  testAllSource,
  /run_preflight_phase\(\)[\s\S]*PREFLIGHT_REPORT phase=.*status=.*exit-status=.*timeout=.*suite-started=false child-status=/,
  "all preflight phases must share structured fail-closed reporting",
);

assert.match(
  testAllSource,
  /RUNTIME_DIR="\$\(mktemp -d "\$\{TMPDIR:-\/tmp\}\/test-all-\$\{BASHPID\}\.XXXXXX"\)"/,
  "each test-all invocation must create an isolated runtime directory",
);
assert.match(
  testAllSource,
  /publish-test-result\.mjs/,
  "test-all must publish parsed, run-stamped result evidence",
);
assert.match(
  testAllSource,
  /runId.*RUN_ID/,
  "the manifest must identify the validation run for every suite",
);

// Lock admission is supported through verified serial-lock ownership context,
// not through callers manually supplying SERIAL_LOCK_HELD_RESOURCES. Keep this
// fixture bounded: the private test-all copy exits immediately after the
// admission message, and every real serial-lock run is redirected to temporary
// paths.
assert.equal(
  packageJson.scripts.test,
  "bash scripts/test-all.sh",
  "the root test command must continue to enter through test-all",
);
assert.ok(
  getTierSteps("standard").some(
    ([name, command]) =>
      name === "test" &&
      command ===
        "node scripts/serial-lock.mjs --resource shared-test-results --priority 2 -- pnpm test",
  ),
  "the standard test step must enter through the shared-test-results serial-lock wrapper",
);
assert.match(
  serialLock,
  /SERIAL_LOCK_HELD_PID:\s*String\(process\.pid\)[\s\S]*SERIAL_LOCK_HELD_RESOURCES:\s*\[\.\.\.heldResources,\s*lockResource\]/,
  "the serial-lock wrapper must produce the held PID and resource labels after acquiring the lock",
);
assert.match(
  serialLock,
  /SERIAL_LOCK_HELD_TOKEN:\s*lockToken[\s\S]*SERIAL_LOCK_FILE:\s*lockFile/,
  "the serial-lock wrapper must also supply ownership-specific context",
);

{
  const dir = mkdtempSync(join(tmpdir(), "test-all-lock-admission-"));
  const binDir = join(dir, "bin");
  const lockCallLog = join(dir, "lock-wrapper-calls.txt");
  const contextCapture = join(dir, "live-context.txt");
  const admissionHarness = join(dir, "test-all-admission.sh");
  const serialLockScript = resolve(root, "scripts/serial-lock.mjs");
  mkdirSync(binDir);

  const admissionMarker = /^echo "\[test-all\] serialized run.*$/m;
  assert.equal((testAllSource.match(admissionMarker) ?? []).length, 1);
  const harnessSource = testAllSource
    .replace(
      /^SCRIPT_DIR=.*$/m,
      `SCRIPT_DIR=${JSON.stringify(resolve(root, "scripts"))}`,
    )
    .replace(
      admissionMarker,
      (line) =>
        `${line}\nprintf '%s\\n' "\${SERIAL_LOCK_HELD_PID:-}|\${SERIAL_LOCK_HELD_RESOURCES:-}|\${SERIAL_LOCK_HELD_TOKEN:-}|\${SERIAL_LOCK_FILE:-}" > "$TEST_ALL_CONTEXT_CAPTURE"\nexit 0`,
    );
  writeFileSync(admissionHarness, harnessSource, { mode: 0o700 });
  writeFileSync(
    join(binDir, "node"),
    [
      "#!/usr/bin/env bash",
      'if [[ "${1:-}" == "$TEST_ALL_SERIAL_LOCK_SCRIPT" ]]; then',
      '  printf "%s\\n" "$*" >> "$TEST_ALL_LOCK_CALL_LOG"',
      "  exit 71",
      "fi",
      'exec "$TEST_ALL_REAL_NODE" "$@"',
      "",
    ].join("\n"),
    { mode: 0o700 },
  );

  // The fast tier itself runs under a validation lock. Remove that inherited
  // context so the negative cases model direct callers and the positive cases
  // acquire their own isolated lock below.
  const cleanEnv = { ...process.env };
  for (const name of [
    "SERIAL_LOCK_HELD_PID",
    "SERIAL_LOCK_HELD_RESOURCES",
    "SERIAL_LOCK_HELD_TOKEN",
    "SERIAL_LOCK_FILE",
    "SERIAL_LOCK_INHERITED_FILE",
    "SERIAL_LOCK_WAIT_SECS",
    "SERIAL_LOCK_ACQUIRED_AT",
    "SERIAL_LOCK_RESOURCE",
    "SERIAL_LOCK_PRIORITY",
    "SERIAL_LOCK_BUDGET_MS",
    "OWNED_WORKER_LEASE",
    "OWNED_WORKER_TOKEN",
    "OWNED_WORKER_STALE_MS",
  ]) {
    delete cleanEnv[name];
  }
  Object.assign(cleanEnv, {
    PATH: `${binDir}:${process.env.PATH}`,
    TEST_ALL_CONTEXT_CAPTURE: contextCapture,
    TEST_ALL_LOCK_CALL_LOG: lockCallLog,
    TEST_ALL_SERIAL_LOCK_SCRIPT: serialLockScript,
    TEST_ALL_REAL_NODE: process.execPath,
  });

  function runAdmissionCase(overrides = {}) {
    rmSync(lockCallLog, { force: true });
    rmSync(contextCapture, { force: true });
    const result = spawnSync("bash", [admissionHarness], {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...cleanEnv, ...overrides },
    });
    assert.equal(result.error, undefined, "admission fixture must finish within its bound");
    assert.equal(result.signal, null, "admission fixture must not be externally terminated");
    return {
      ...result,
      wrapperCalls: existsSync(lockCallLog)
        ? readFileSync(lockCallLog, "utf8").trim().split("\n").filter(Boolean)
        : [],
    };
  }

  const missingContext = runAdmissionCase();
  assert.equal(missingContext.status, 71, "missing lock context must invoke the wrapper");
  assert.equal(missingContext.wrapperCalls.length, 1);
  assert.match(missingContext.wrapperCalls[0], /--resource shared-test-results/);

  const stalePid = process.pid + 1_000_000_000;
  assert.throws(() => process.kill(stalePid, 0), { code: "ESRCH" });
  const staleContext = runAdmissionCase({
    SERIAL_LOCK_HELD_PID: String(stalePid),
    SERIAL_LOCK_HELD_RESOURCES: "shared-test-results",
  });
  assert.equal(
    staleContext.status,
    71,
    "a stale owner PID must invoke the serial-lock wrapper",
  );
  assert.equal(
    staleContext.wrapperCalls.length,
    1,
    "a stale PID plus a matching label must not bypass test-all's wrapper",
  );

  const reusedPidLockFile = join(dir, "reused-pid.lock");
  writeFileSync(
    reusedPidLockFile,
    `${process.pid}\n0\n2\n0\nreused-owner-token\n\n\n@reserved-v1\n`,
  );
  const reusedPidContext = runAdmissionCase({
    SERIAL_LOCK_HELD_PID: String(process.pid),
    SERIAL_LOCK_HELD_RESOURCES: "shared-test-results",
    SERIAL_LOCK_HELD_TOKEN: "reused-owner-token",
    SERIAL_LOCK_FILE: reusedPidLockFile,
  });
  assert.equal(reusedPidContext.status, 71, "a reused live PID with mismatched start time must invoke the wrapper");
  assert.equal(reusedPidContext.wrapperCalls.length, 1);
  assert.match(reusedPidContext.wrapperCalls[0], /--resource shared-test-results/);

  const wrongResourceContext = runAdmissionCase({
    SERIAL_LOCK_HELD_PID: String(process.pid),
    SERIAL_LOCK_HELD_RESOURCES: "validation",
  });
  assert.equal(wrongResourceContext.status, 71, "a live PID holding another resource must invoke the wrapper");
  assert.equal(wrongResourceContext.wrapperCalls.length, 1);
  assert.match(wrongResourceContext.wrapperCalls[0], /--resource shared-test-results/);

  // A genuine live wrapper for an unrelated resource must also be rejected.
  const wrongResourceLockFile = join(dir, "validation.lock");
  const wrongResourceOwner = spawnSync(
    process.execPath,
    [
      serialLockScript,
      "--resource",
      "validation",
      "--priority",
      "2",
      "--",
      "bash",
      admissionHarness,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...cleanEnv,
        SERIAL_LOCK_FILE: wrongResourceLockFile,
        SERIAL_LOCK_QUEUE_DIR: join(dir, "validation-queue"),
      },
    },
  );
  assert.equal(
    wrongResourceOwner.status,
    71,
    `a live wrapper for validation must not admit test-all: ${wrongResourceOwner.stdout}\n${wrongResourceOwner.stderr}`,
  );
  assert.equal(wrongResourceOwner.signal, null);
  assert.equal(existsSync(lockCallLog), true, "wrong-resource ownership must invoke the shared lock wrapper");
  assert.match(readFileSync(lockCallLog, "utf8"), /--resource shared-test-results/);

  const tokenTamperingHarness = join(dir, "tamper-owner-token.sh");
  writeFileSync(
    tokenTamperingHarness,
    `#!/usr/bin/env bash\nSERIAL_LOCK_HELD_TOKEN=unverified-token exec bash ${JSON.stringify(admissionHarness)}\n`,
    { mode: 0o700 },
  );
  rmSync(lockCallLog, { force: true });
  const tokenTamperingOwner = spawnSync(
    process.execPath,
    [
      serialLockScript,
      "--resource",
      "shared-test-results",
      "--priority",
      "2",
      "--",
      "bash",
      tokenTamperingHarness,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...cleanEnv,
        SERIAL_LOCK_FILE: join(dir, "tampered-token.lock"),
        SERIAL_LOCK_QUEUE_DIR: join(dir, "tampered-token-queue"),
      },
    },
  );
  assert.equal(
    tokenTamperingOwner.status,
    71,
    `a mismatched token from a live matching owner must invoke the wrapper: ${tokenTamperingOwner.stdout}\n${tokenTamperingOwner.stderr}`,
  );
  assert.equal(tokenTamperingOwner.signal, null);
  assert.equal(existsSync(lockCallLog), true, "a mismatched owner token must not enter test-all");
  assert.match(readFileSync(lockCallLog, "utf8"), /--resource shared-test-results/);

  const resourceTamperingHarness = join(dir, "tamper-owner-resource.sh");
  writeFileSync(
    resourceTamperingHarness,
    `#!/usr/bin/env bash\nSERIAL_LOCK_HELD_RESOURCES=shared-test-results exec bash ${JSON.stringify(admissionHarness)}\n`,
    { mode: 0o700 },
  );
  rmSync(lockCallLog, { force: true });
  const resourceTamperingOwner = spawnSync(
    process.execPath,
    [
      serialLockScript,
      "--resource",
      "validation",
      "--priority",
      "2",
      "--",
      "bash",
      resourceTamperingHarness,
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...cleanEnv,
        SERIAL_LOCK_FILE: join(dir, "tampered-resource.lock"),
        SERIAL_LOCK_QUEUE_DIR: join(dir, "tampered-resource-queue"),
      },
    },
  );
  assert.equal(
    resourceTamperingOwner.status,
    71,
    `a resource label not recorded by the live owner must invoke the wrapper: ${resourceTamperingOwner.stdout}\n${resourceTamperingOwner.stderr}`,
  );
  assert.equal(resourceTamperingOwner.signal, null);
  assert.equal(existsSync(lockCallLog), true, "a mismatched owner resource must not enter test-all");
  assert.match(readFileSync(lockCallLog, "utf8"), /--resource shared-test-results/);

  for (const resource of ["shared-test-results", "global"]) {
    rmSync(lockCallLog, { force: true });
    rmSync(contextCapture, { force: true });
    const lockFile = join(dir, `${resource}.lock`);
    const result = spawnSync(
      process.execPath,
      [
        serialLockScript,
        "--resource",
        resource,
        "--priority",
        "2",
        "--",
        "bash",
        admissionHarness,
      ],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 20_000,
        env: {
          ...cleanEnv,
          SERIAL_LOCK_FILE: lockFile,
          SERIAL_LOCK_QUEUE_DIR: join(dir, `${resource}-queue`),
        },
      },
    );
    assert.equal(
      result.status,
      0,
      `a live ${resource} wrapper must admit the private harness: ${result.stdout}\n${result.stderr}`,
    );
    assert.equal(result.signal, null);
    assert.match(result.stdout, new RegExp(`\\[serial-lock\\] ${resource} lock acquired`));
    assert.match(result.stdout, /\[test-all\] serialized run — lock held/);
    assert.equal(existsSync(lockCallLog), false, "a live matching wrapper must not be reacquired");
    assert.ok(existsSync(contextCapture), "the admitted child must capture wrapper-produced context");
    const [pid, resources, token, inheritedLockFile] = readFileSync(contextCapture, "utf8")
      .trim()
      .split("|");
    assert.match(pid, /^[1-9]\d*$/, "a live wrapper must supply its owner PID");
    assert.ok(resources.split(",").includes(resource), "a live wrapper must supply its held resource");
    assert.ok(token.length > 0, "a live wrapper must supply its ownership token");
    assert.equal(inheritedLockFile, lockFile, "the wrapper must supply its isolated lock-file path");
  }
}

// Exercise the complete harness with two files and three assertions per runner.
// Capture the published files just before the report (the harness removes its
// private runtime directory on exit) and compare them to the runner payloads.
{
  const dir = mkdtempSync(join(tmpdir(), "test-all-complete-results-"));
  const bin = join(dir, "bin");
  const captured = join(dir, "captured");
  mkdirSync(bin);
  mkdirSync(captured);
  const expectedSuites = ["mockup-sandbox", "parts-id", "api-server"];
  const expectedArg = `--expected-suites=${expectedSuites.join(",")}`;
  try {
    writeFileSync(join(bin, "pnpm"), [
      "#!/usr/bin/env bash",
      "set -e",
      'if [[ " $* " == *" codegen:ensure "* ]]; then exit 0; fi',
      'suite=api-server; [[ " $* " == *"mockup-sandbox"* ]] && suite=mockup-sandbox',
      '[[ " $* " == *"parts-id"* ]] && suite=parts-id',
      'for arg in "$@"; do [[ "$arg" == --outputFile=* ]] && output="${arg#--outputFile=}"; done',
       '[[ -n "${output:-}" ]] || exit 9',
       'if [[ "${TEST_ALL_OMIT_SUITE:-}" == "$suite" ]]; then exit 0; fi',
       'if [[ "${TEST_ALL_CORRUPT_SUITE:-}" == "$suite" ]]; then printf "{broken" > "$output"; exit 0; fi',
      '"$TEST_ALL_REAL_NODE" - "$suite" "$output" "$TEST_ALL_FIXTURE_DIR" <<\'JS\'',
      'const fs = require("node:fs");',
      'const [suite, output, dir] = process.argv.slice(2);',
      'const testResults = [0, 1].map((i) => {',
      '  const assertions = (i === 0 ? ["passed", "pending"] : ["passed"]).map((status, j) => ({',
      '    title: `case-${i}-${j}`, status, duration: status === "passed" ? 1 : undefined',
      '  }));',
      '  return suite === "mockup-sandbox"',
      '    ? { name: `${suite}/file-${i}.test.ts`, assertionResults: assertions }',
      '    : { testFilePath: `${suite}/file-${i}.test.ts`, testResults: assertions };',
      '});',
      'const data = { numTotalTestSuites: 2, numPassedTestSuites: 2,',
      '  numFailedTestSuites: 0, numPendingTestSuites: 0, numTotalTests: 3,',
      '  numPassedTests: 2, numFailedTests: 0, numPendingTests: 1,',
      '  numTodoTests: 0, testResults };',
       'if (process.env.TEST_ALL_FAIL_METADATA_SUITE === suite) {',
       '  data.numPassedTestSuites = 1; data.numFailedTestSuites = 1;',
       '  data.numPassedTests = 1; data.numFailedTests = 1;',
       '  data.testResults[0].testResults[0].status = "failed";',
       '}',
      'fs.writeFileSync(output, JSON.stringify(data));',
      'fs.writeFileSync(`${dir}/${suite}.source.json`, JSON.stringify(data));',
      'JS',
      'if [[ -n "${TEST_ALL_CLOCK:-}" ]]; then',
      '  echo $(( $(cat "$TEST_ALL_CLOCK") + ${TEST_ALL_RUNNER_MS:-179000} )) > "$TEST_ALL_CLOCK"',
      'fi',
      'exit "${TEST_ALL_RUNNER_EXIT:-0}"',
    ].join("\n"), { mode: 0o755 });
    writeFileSync(join(bin, "node"), [
      "#!/usr/bin/env bash",
      'if [[ "${1:-}" == */publish-test-result.mjs && -n "${TEST_ALL_CLOCK:-}" ]]; then',
      '  echo $(( $(cat "$TEST_ALL_CLOCK") + 2000 )) > "$TEST_ALL_CLOCK"',
      '  if [[ "${TEST_ALL_PUBLICATION_FAIL:-0}" == 1 ]]; then exit 1; fi',
      'fi',
      'if [[ "${1:-}" == "scripts/test-timeout-report.mjs" ]]; then',
      '  cp "$2" "$TEST_ALL_CAPTURE_DIR/manifest.json"',
      '  cp "$(dirname "$2")"/jest-results-*.json "$TEST_ALL_CAPTURE_DIR/"',
      'fi',
      'exec "$TEST_ALL_REAL_NODE" "$@"',
    ].join("\n"), { mode: 0o755 });
    const run = runIsolatedTestAll(dir, {
      cwd: root, encoding: "utf8", timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TEST_ALL_REAL_NODE: process.execPath,
        TEST_ALL_FIXTURE_DIR: dir,
        TEST_ALL_CAPTURE_DIR: captured,
      },
    });
    assert.equal(run.status, 0, `complete three-package fixture: ${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /RESULT: All suites passed within their budgets/);
    const manifest = JSON.parse(readFileSync(join(captured, "manifest.json"), "utf8"));
    assert.deepEqual(manifest.map(({ suite }) => suite), expectedSuites);
    for (const entry of manifest) {
      entry.jsonPath = join(captured, `jest-results-${entry.suite}.json`);
    }
    writeFileSync(join(captured, "manifest.json"), JSON.stringify(manifest));
    for (const { suite, runId, exitCode } of manifest) {
      const source = JSON.parse(readFileSync(join(dir, `${suite}.source.json`), "utf8"));
      const published = JSON.parse(readFileSync(join(captured, `jest-results-${suite}.json`), "utf8"));
      assert.equal(exitCode, 0);
      assert.equal(published.validationRunId, runId);
      assert.equal(published.validationSuite, suite);
      assert.deepEqual(published.testResults, source.testResults, `${suite}: files and nested assertions survive publication`);
      assert.equal(published.numTotalTests, 3);
      assert.match(run.stdout, new RegExp(`${suite}.*[\\s\\S]*Test files: 2; executed assertions: 2`));
    }
    const manifestPath = join(captured, "manifest.json");
    const report = () => spawnSync(process.execPath, [timeoutReportScript, manifestPath, expectedArg], {
      cwd: root, encoding: "utf8",
    });
    const original = readFileSync(manifestPath, "utf8");
    writeFileSync(manifestPath, JSON.stringify(manifest.slice(0, 2)));
    assert.notEqual(report().status, 0, "omitted suite must fail closed");
    writeFileSync(manifestPath, original);
    const resultPath = join(captured, "jest-results-parts-id.json");
    const current = readFileSync(resultPath, "utf8");
    for (const mutate of [
      (data) => { data.testResults.pop(); },
      (data) => { data.validationRunId = "prior-run"; },
      (data) => { data.validationSuite = "api-server"; },
      (data) => { data.numFailedTests = 1; },
    ]) {
      const data = JSON.parse(current);
      mutate(data);
      writeFileSync(resultPath, JSON.stringify(data));
      assert.notEqual(report().status, 0, "partial, stale, or contradictory evidence must fail closed");
    }
    writeFileSync(resultPath, current);
    const restored = report();
    assert.equal(restored.status, 0, `restored complete evidence must pass: ${restored.stdout}\n${restored.stderr}`);

    const unpublished = runIsolatedTestAll(dir, {
      cwd: root, encoding: "utf8", timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TEST_ALL_REAL_NODE: process.execPath,
        TEST_ALL_FIXTURE_DIR: dir,
        TEST_ALL_CAPTURE_DIR: captured,
        TEST_ALL_OMIT_SUITE: "parts-id",
      },
    });
    assert.equal(unpublished.status, 1, `unpublished result must fail: ${unpublished.stderr}`);
    const earlySummary = unpublished.stdout.split("Generating timeout diagnostic report")[0];
    assert.match(earlySummary, /FAILED\s+parts-id/);
    assert.doesNotMatch(earlySummary, /PASSED\s+parts-id/);
    assert.match(unpublished.stdout, /UNAVAILABLE\s+parts-id/);

    const corruptPublication = runIsolatedTestAll(dir, {
      cwd: root, encoding: "utf8", timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TEST_ALL_REAL_NODE: process.execPath,
        TEST_ALL_FIXTURE_DIR: dir,
        TEST_ALL_CAPTURE_DIR: captured,
        TEST_ALL_CORRUPT_SUITE: "parts-id",
      },
    });
    assert.equal(corruptPublication.status, 1, `invalid publication must fail: ${corruptPublication.stderr}`);
    assert.match(corruptPublication.stdout.split("Generating timeout diagnostic report")[0], /FAILED\s+parts-id/);
    assert.doesNotMatch(corruptPublication.stdout.split("Generating timeout diagnostic report")[0], /PASSED\s+parts-id/);

    const contradictory = runIsolatedTestAll(dir, {
      cwd: root, encoding: "utf8", timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TEST_ALL_REAL_NODE: process.execPath,
        TEST_ALL_FIXTURE_DIR: dir,
        TEST_ALL_CAPTURE_DIR: captured,
        TEST_ALL_FAIL_METADATA_SUITE: "parts-id",
      },
    });
    assert.equal(contradictory.status, 1, `contradictory evidence must fail: ${contradictory.stderr}`);
    assert.match(contradictory.stdout.split("Generating timeout diagnostic report")[0], /FAILED\s+parts-id/);
    assert.doesNotMatch(contradictory.stdout.split("Generating timeout diagnostic report")[0], /PASSED\s+parts-id/);

    // Exercise the real shell timing boundary with a deterministic clock.
    // The manifest measures runner time only: 179s of runner work plus 2s of
    // publication advances the fixture clock by 181s without exceeding the
    // unchanged 180s runner budget.
    const clockPath = join(dir, "clock");
    const realDate = spawnSync("which", ["date"], { encoding: "utf8" }).stdout.trim();
    assert.ok(realDate);
    writeFileSync(join(bin, "date"), [
      "#!/usr/bin/env bash",
      'if [[ "${1:-}" == "+%s%3N" && -n "${TEST_ALL_CLOCK:-}" ]]; then',
      '  cat "$TEST_ALL_CLOCK"; exit 0',
      'fi',
      `exec ${JSON.stringify(realDate)} "$@"`,
    ].join("\n"), { mode: 0o755 });
    for (const [caseName, overrides, expectedExit, runnerMs] of [
      ["publication overhead excluded", {}, 0, 179000],
      ["real runner overrun rejected", { TEST_ALL_RUNNER_MS: "181000" }, 1, 181000],
      ["runner timeout rejected", { TEST_ALL_RUNNER_EXIT: "124" }, 1, 179000],
      ["failed runner rejected", { TEST_ALL_RUNNER_EXIT: "7" }, 1, 179000],
      ["publication failure rejected", { TEST_ALL_PUBLICATION_FAIL: "1" }, 1, 179000],
      ["missing evidence rejected", { TEST_ALL_OMIT_SUITE: "parts-id" }, 1, 179000],
      ["invalid evidence rejected", { TEST_ALL_CORRUPT_SUITE: "parts-id" }, 1, 179000],
    ]) {
      writeFileSync(clockPath, "1000000\n");
      const timed = runIsolatedTestAll(dir, {
        cwd: root, encoding: "utf8", timeout: 60_000,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          TEST_ALL_REAL_NODE: process.execPath,
          TEST_ALL_FIXTURE_DIR: dir,
          TEST_ALL_CAPTURE_DIR: captured,
          TEST_ALL_CLOCK: clockPath,
          ...overrides,
        },
      });
      assert.equal(timed.status, expectedExit, `${caseName}: ${timed.stdout}\n${timed.stderr}`);
      const timedManifest = JSON.parse(readFileSync(join(captured, "manifest.json"), "utf8"));
      assert.equal(timedManifest[0].wallClockMs, runnerMs, `${caseName}: runner-only duration`);
      assert.equal(timedManifest[0].budgetMs, 180000, "production suite budget stays unchanged");
      if (expectedExit !== 0) {
        assert.doesNotMatch(
          timed.stdout,
          /RESULT: All suites passed within their budgets/,
          `${caseName}: a failed runner or evidence path must not report success`,
        );
      }
      if (expectedExit === 0) {
        assert.equal(Number(readFileSync(clockPath, "utf8")), 1000000 + 3 * 181000);
        assert.match(timed.stdout, /RESULT: All suites passed within their budgets/);
      }
      console.log(`[publication-timing] ${caseName}`);
    }

    // Control the clock at the report boundary in a private harness copy.
    // Preflights/publication must not consume the reporter's startup window.
    // Production deadlines and the actual run_owned/containment code stay intact.
    const reportDispatch = 'run_owned "aggregate report" bash -o pipefail -c';
    assert.equal(testAllSource.split(reportDispatch).length, 2);
    const reportHarness = join(dir, "report-harness.sh");
    const reportHarnessSource = testAllSource.replace(
      /^SCRIPT_DIR=.*$/m,
      `SCRIPT_DIR=${JSON.stringify(resolve(root, "scripts"))}`,
    );
    const prepareReportHarness = (remainingSeconds) => writeFileSync(
      reportHarness,
      reportHarnessSource.replace(
        reportDispatch,
        `HARNESS_DEADLINE=$(( SECONDS + ${remainingSeconds} ))\n${reportDispatch}`,
      ),
    );
    const reportPids = join(dir, "report-pids");
    const reporter = join(dir, "stalled-reporter.cjs");
    writeFileSync(reporter, [
      'const { spawn } = require("node:child_process");',
      'const { writeFileSync } = require("node:fs");',
      'process.on("SIGTERM", () => {});',
      'const child = spawn(process.execPath, ["-e",',
      '  \'process.on("SIGTERM", () => {}); process.send("ready"); setInterval(() => {}, 1000)\'],',
      '  { stdio: ["ignore", "ignore", "ignore", "ipc"] });',
      'child.once("message", (message) => {',
      '  if (message !== "ready") process.exit(2);',
      '  writeFileSync(process.env.TEST_ALL_REPORT_PIDS, JSON.stringify({',
      '    reporterReady: true, childReady: true, reporter: process.pid, child: child.pid,',
      '  }));',
      '});',
      'setInterval(() => {}, 1000);',
    ].join("\n"));
    writeFileSync(join(bin, "node"), [
      "#!/usr/bin/env bash",
      'if [[ "${1:-}" == "scripts/test-timeout-report.mjs" ]]; then',
      '  exec "$TEST_ALL_REAL_NODE" "$TEST_ALL_STALLED_REPORTER"',
      'fi',
      'exec "$TEST_ALL_REAL_NODE" "$@"',
    ].join("\n"), { mode: 0o755 });
    const reportEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      TEST_ALL_REAL_NODE: process.execPath,
      TEST_ALL_FIXTURE_DIR: dir,
      TEST_ALL_REPORT_PIDS: reportPids,
      TEST_ALL_STALLED_REPORTER: reporter,
      TEST_ALL_TOTAL_BUDGET_SECONDS: "60",
      TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
    };
    function assertReporterCleanedUp(path) {
      assert.ok(existsSync(path), "reporter/child readiness is required for cleanup evidence");
      const ready = JSON.parse(readFileSync(path, "utf8"));
      assert.equal(ready.reporterReady, true, "reporter must acknowledge startup");
      assert.equal(ready.childReady, true, "child must acknowledge startup");
      assert.notEqual(ready.reporter, ready.child, "readiness must identify two distinct processes");
      for (const pid of [ready.reporter, ready.child]) {
        assert.ok(Number.isSafeInteger(pid) && pid > 0, "readiness must contain valid PIDs");
        assert.throws(() => process.kill(pid, 0), { code: "ESRCH" }, `report descendant ${pid} survived timeout`);
      }
    }

    prepareReportHarness(10);
    const reportStartedAt = Date.now();
    const hungReport = runIsolatedTestAll(dir, { script: reportHarness,
      cwd: root, encoding: "utf8", timeout: 30_000,
      env: reportEnv,
    });
    assert.equal(hungReport.error, undefined, "the fixture transport must not enforce the timeout");
    assert.equal(hungReport.signal, null);
    assert.equal(hungReport.status, 124, `hung report must time out: ${hungReport.stderr}`);
    assert.ok(Date.now() - reportStartedAt < 30_000, "report cleanup must finish within its finite bound");
    assert.match(hungReport.stderr, /outer wall-clock cap expired during aggregate report/);
    assertReporterCleanedUp(reportPids);

    // The same cleanup assertion must reject missing/partial readiness and
    // either a live reporter or a live descendant (this test process is live).
    const negativeReadiness = join(dir, "negative-readiness");
    assert.throws(() => assertReporterCleanedUp(negativeReadiness), /readiness is required/);
    const ready = JSON.parse(readFileSync(reportPids, "utf8"));
    writeFileSync(negativeReadiness, JSON.stringify({ ...ready, reporterReady: false }));
    assert.throws(() => assertReporterCleanedUp(negativeReadiness), /reporter must acknowledge startup/);
    writeFileSync(negativeReadiness, JSON.stringify({ ...ready, childReady: false }));
    assert.throws(() => assertReporterCleanedUp(negativeReadiness), /child must acknowledge startup/);
    for (const role of ["reporter", "child"]) {
      writeFileSync(negativeReadiness, JSON.stringify({ ...ready, [role]: process.pid }));
      assert.throws(() => assertReporterCleanedUp(negativeReadiness), /survived timeout/);
    }

    // Zero remaining budget returns the same status/message without dispatch.
    // It must never satisfy the launched-reporter cleanup case.
    rmSync(reportPids);
    prepareReportHarness(0);
    const expiredBeforeDispatch = runIsolatedTestAll(dir, { script: reportHarness,
      cwd: root, encoding: "utf8", timeout: 20_000,
      env: reportEnv,
    });
    assert.equal(expiredBeforeDispatch.error, undefined);
    assert.equal(expiredBeforeDispatch.status, 124, `pre-dispatch expiry must stay non-passing: ${expiredBeforeDispatch.stderr}`);
    assert.match(expiredBeforeDispatch.stderr, /outer wall-clock cap expired during aggregate report/);
    assert.equal(existsSync(reportPids), false, "pre-dispatch expiry must not start the reporter");
    assert.throws(
      () => assertReporterCleanedUp(reportPids),
      /readiness is required/,
      "pre-dispatch expiry cannot count as reporter cleanup",
    );
  } finally {
    removeTestAllFixture(dir);
  }
}

function runTimeoutReport({
  file,
  testName,
  duration,
  evidenceMode = "current",
  manifestSuite = "contract-fixture",
  resultSuite = "contract-fixture",
  omitManifestSuite = false,
  omitResultSuite = false,
  omitStartedAtMs = false,
  omitWallClockMs = false,
  omitBudgetMs = false,
  startedAtMs = Date.now() - 1_000,
  wallClockMs = duration,
  budgetMs = 60_000,
  statuses = ["passed"],
  success,
  reporter = "jest",
  suiteCount = 1,
  runtimeErrorSuiteCount,
}) {
  const resultPath = join(timeoutFixtureDir, `${file.replaceAll("/", "_")}.json`);
  const manifestPath = join(timeoutFixtureDir, `${file.replaceAll("/", "_")}.manifest.json`);
  const runId = `run-${file.replaceAll("/", "-")}`;
  const passedCount = statuses.filter((status) => status === "passed").length;
  const failedCount = statuses.filter((status) => status === "failed").length;
  const todoCount = statuses.filter((status) => status === "todo").length;
  const pendingCount = statuses.filter(
    (status) => status === "pending" || status === "skipped",
  ).length;
  writeFileSync(
    resultPath,
    JSON.stringify({
      validationRunId: evidenceMode === "stale" ? `${runId}-old` : runId,
      ...(omitResultSuite ? {} : { validationSuite: resultSuite }),
      ...(success === undefined ? {} : { success }),
      ...(runtimeErrorSuiteCount === undefined
        ? {}
        : { numRuntimeErrorTestSuites: runtimeErrorSuiteCount }),
      numTotalTestSuites: suiteCount,
      numPassedTestSuites: passedCount > 0 ? suiteCount : 0,
      numFailedTestSuites: failedCount > 0 ? 1 : 0,
      numPendingTestSuites: 0,
      numTotalTests: statuses.length,
      numPassedTests: passedCount,
      numFailedTests: failedCount,
      numPendingTests: pendingCount,
      numTodoTests: todoCount,
      testResults: [
        {
          [reporter === "vitest" ? "name" : "testFilePath"]: file,
          [reporter === "vitest" ? "assertionResults" : "testResults"]: statuses.map((status) => ({
            status,
            title: `${testName} (${status})`,
            fullName: `${testName} (${status})`,
            ...(status === "passed" || status === "failed" ? { duration } : {}),
          })),
        },
      ],
    }),
  );
  writeFileSync(
    manifestPath,
    JSON.stringify([
      {
        ...(omitManifestSuite ? {} : { suite: manifestSuite }),
        runId,
        jsonPath: resultPath,
        ...(omitStartedAtMs ? {} : { startedAtMs }),
        ...(omitWallClockMs ? {} : { wallClockMs }),
        ...(omitBudgetMs ? {} : { budgetMs }),
        exitCode: 0,
      },
    ]),
  );
  if (evidenceMode === "missing") rmSync(resultPath, { force: true });
  if (evidenceMode === "corrupt") writeFileSync(resultPath, "{not-json");
  return spawnSync(process.execPath, [timeoutReportScript, manifestPath], {
    cwd: root,
    encoding: "utf8",
  });
}

try {
  const boundary = runTimeoutReport({
    file: "boundary.test.js",
    testName: "normal test at the exact budget boundary",
    duration: 10_000,
  });
  assert.equal(boundary.status, 0, boundary.stderr);
  assert.match(
    boundary.stdout,
    /RESULT: All suites passed within their budgets\./,
    "an exact-boundary normal test must remain within budget",
  );
  assert.match(
    boundary.stdout,
    /TEST BUDGET VIOLATIONS \(completed tests\)[\s\S]*None\./,
    "the exact boundary must not be reported as a budget violation",
  );
  assert.match(
    boundary.stdout,
    /RESULT EVIDENCE[\s\S]*All suite results belong to the current validation run\./,
    "a current result must be accepted as report evidence",
  );

  for (const reporter of ["jest", "vitest"]) {
    for (const success of [undefined, true, false]) {
      const report = runTimeoutReport({
        file: `${reporter}-success-${String(success)}.test.js`,
        testName: `${reporter} explicit failure metadata with passing counters`,
        duration: 1_000,
        reporter,
        success,
        // Vitest counts nested suites, not just per-file entries, and may
        // omit the runtime-error count; Jest supplies that optional count.
        suiteCount: reporter === "vitest" ? 3 : 1,
        runtimeErrorSuiteCount: reporter === "jest" ? 0 : undefined,
      });
      assert.equal(
        report.status,
        success === false ? 1 : 0,
        `${reporter} success=${String(success)}: ${report.stderr}`,
      );
      if (success === false) {
        assert.match(
          report.stdout,
          /RESULT EVIDENCE[\s\S]*CONTRADICTORY: package exit status disagrees with result metadata/,
          "explicit failure metadata must produce a contradiction diagnostic",
        );
        assert.doesNotMatch(
          report.stdout,
          /RESULT: All suites passed within their budgets\./,
          "explicit failure metadata must never produce a green final statement",
        );
        assert.doesNotMatch(
          report.stdout,
          /PASSED\s+contract-fixture/,
          "the contradictory suite must not have a passing summary",
        );
      } else {
        assert.match(
          report.stdout,
          /RESULT: All suites passed within their budgets\./,
          "valid reports with true or omitted success must remain accepted",
        );
      }
    }
  }
  for (const [label, options, expectedReason] of [
    ["negative wall clock", { wallClockMs: -1 }, "wallClockMs"],
    ["non-number wall clock", { wallClockMs: "1000" }, "wallClockMs"],
    ["missing wall clock", { omitWallClockMs: true }, "wallClockMs"],
    ["zero budget", { budgetMs: 0 }, "budgetMs"],
    ["negative budget", { budgetMs: -1 }, "budgetMs"],
    ["non-number budget", { budgetMs: "60000" }, "budgetMs"],
    ["missing budget", { omitBudgetMs: true }, "budgetMs"],
    ["negative start time", { startedAtMs: -1 }, "startedAtMs"],
    ["non-number start time", { startedAtMs: "123" }, "startedAtMs"],
    ["missing start time", { omitStartedAtMs: true }, "startedAtMs"],
  ]) {
    const invalidTiming = runTimeoutReport({
      file: `${label.replaceAll(" ", "-")}.test.js`,
      testName: `${label} must be invalid`,
      duration: 1_000,
      ...options,
    });
    assert.equal(invalidTiming.status, 1, `${label} must fail validation`);
    assert.match(
      invalidTiming.stdout,
      new RegExp(`INVALID[\\s\\S]*manifest ${expectedReason}`),
      `${label} must be classified as invalid evidence`,
    );
    assert.doesNotMatch(
      invalidTiming.stdout,
      /RESULT: All suites passed within their budgets\\./,
      `${label} must never produce a green report`,
    );
  }

  for (const [label, duration] of [
    ["negative", -1],
    ["non-finite", Infinity],
    ["malformed", "1000"],
    ["null", null],
  ]) {
    const invalidDuration = runTimeoutReport({
      file: `invalid-duration-${label}.test.js`,
      testName: `invalid ${label} test duration`,
      duration,
      wallClockMs: 1_000,
    });
    assert.equal(invalidDuration.status, 1, `${label} duration must fail`);
    assert.match(
      invalidDuration.stdout,
      /INVALID[\s\S]*assertion duration must be a finite non-negative number/,
      `${label} duration must be explicitly rejected`,
    );
    assert.doesNotMatch(
      invalidDuration.stdout,
      /RESULT: All suites passed within their budgets\./,
      `${label} duration must never produce a green report`,
    );
  }

  const invalidAssertionDuration = validateTestResultArtifact({
    numTotalTestSuites: 1,
    numPassedTestSuites: 1,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numTotalTests: 1,
    numPassedTests: 1,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    testResults: [{
      testFilePath: "/private/workspace/__tests__/phaseFixture.test.ts",
      assertionResults: [{
        status: "passed",
        title: "rejects malformed timing",
        duration: "RAW_INVALID_DURATION_DETAIL",
      }],
    }],
  });
  assert.equal(invalidAssertionDuration.ok, false);
  assert.match(
    invalidAssertionDuration.reason,
    /source=phaseFixture\.test\.ts[\s\S]*assertion="rejects malformed timing"[\s\S]*duration-shape=string/,
    "invalid assertion timing must retain safe, bounded source context",
  );
  assert.doesNotMatch(
    invalidAssertionDuration.reason,
    /RAW_INVALID_DURATION_DETAIL|private\/workspace/,
    "timing diagnostics must not expose raw duration values or absolute paths",
  );

  for (const [evidenceMode, expectedStatus, expectedReason] of [
    ["stale", "STALE", "run ID does not match"],
    ["missing", "UNAVAILABLE", "result file is missing"],
    ["corrupt", "UNAVAILABLE", "result JSON is corrupt"],
  ]) {
    const invalidEvidence = runTimeoutReport({
      file: `${evidenceMode}.test.js`,
      testName: `${evidenceMode} result evidence`,
      duration: 1_000,
      evidenceMode,
    });
    assert.equal(invalidEvidence.status, 1, `${evidenceMode} evidence must fail`);
    assert.match(
      invalidEvidence.stdout,
      new RegExp(`RESULT EVIDENCE[\\s\\S]*${expectedStatus}[\\s\\S]*${expectedReason}`),
      `${evidenceMode} evidence must be explicitly classified`,
    );
    assert.doesNotMatch(
      invalidEvidence.stdout,
      /RESULT: All suites passed within their budgets\./,
      `${evidenceMode} evidence must not report a green result`,
    );
  }

  const wrongSuite = runTimeoutReport({
    file: "wrong-suite.test.js",
    testName: "wrong suite result evidence",
    duration: 1_000,
  });
  const wrongSuiteManifest = join(
    timeoutFixtureDir,
    "wrong-suite.test.js.manifest.json",
  );
  const wrongSuiteResult = join(timeoutFixtureDir, "wrong-suite.test.js.json");
  writeFileSync(
    wrongSuiteResult,
    JSON.stringify({
      validationRunId: "run-wrong-suite.test.js",
      validationSuite: "different-suite",
      numTotalTestSuites: 1,
      numPassedTestSuites: 1,
      numFailedTestSuites: 0,
      numPendingTestSuites: 0,
      numTotalTests: 1,
      numPassedTests: 1,
      numFailedTests: 0,
      numPendingTests: 0,
      numTodoTests: 0,
      testResults: [
        {
          testFilePath: "wrong-suite.test.js",
          testResults: [{ status: "passed", title: "wrong suite" }],
        },
      ],
    }),
  );
  writeFileSync(
    wrongSuiteManifest,
    JSON.stringify([
      {
        suite: "contract-fixture",
        runId: "run-wrong-suite.test.js",
        jsonPath: wrongSuiteResult,
        startedAtMs: Date.now() - 1_000,
        wallClockMs: 1_000,
        budgetMs: 60_000,
        exitCode: 0,
      },
    ]),
  );
  const wrongSuiteReport = spawnSync(
    process.execPath,
    [timeoutReportScript, wrongSuiteManifest],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(wrongSuiteReport.status, 1, wrongSuiteReport.stderr);
  assert.match(
    wrongSuiteReport.stdout,
    /CONTRADICTORY[\s\S]*result suite does not match the manifest suite/,
    "result evidence from another suite must not be accepted as current",
  );

  const metadataFailurePath = join(timeoutFixtureDir, "metadata-failure.json");
  const metadataFailureManifest = join(
    timeoutFixtureDir,
    "metadata-failure.manifest.json",
  );
  writeFileSync(
    metadataFailurePath,
    JSON.stringify({
      validationRunId: "run-metadata-failure",
      validationSuite: "contract-fixture",
      numTotalTestSuites: 1,
      numPassedTestSuites: 0,
      numFailedTestSuites: 1,
      numPendingTestSuites: 0,
      numTotalTests: 1,
      numPassedTests: 0,
      numFailedTests: 1,
      numPendingTests: 0,
      numTodoTests: 0,
      testResults: [
        {
          testFilePath: "metadata-failure.test.js",
          testResults: [{ status: "failed", title: "fails" }],
        },
      ],
    }),
  );
  writeFileSync(
    metadataFailureManifest,
    JSON.stringify([
      {
        suite: "contract-fixture",
        runId: "run-metadata-failure",
        jsonPath: metadataFailurePath,
        startedAtMs: Date.now() - 1_000,
        wallClockMs: 1_000,
        budgetMs: 60_000,
        exitCode: 0,
      },
    ]),
  );
  const metadataFailureReport = spawnSync(
    process.execPath,
    [timeoutReportScript, metadataFailureManifest],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(metadataFailureReport.status, 1, metadataFailureReport.stderr);
  assert.match(
    metadataFailureReport.stdout,
    /CONTRADICTORY[\s\S]*package exit status disagrees with result metadata/,
    "a zero package exit must not claim success when result metadata reports failures",
  );

  const normalOverage = runTimeoutReport({
    file: "normal.test.js",
    testName: "normal test over budget",
    duration: 10_001,
  });
  assert.equal(normalOverage.status, 1, normalOverage.stderr);
  assert.match(
    normalOverage.stdout,
    /\[normal-test\] \[contract-fixture\] normal test over budget/,
    "normal-test budget overage must identify its budget category and test",
  );
  assert.match(
    normalOverage.stdout,
    /Duration: 10\.00s /,
    "normal-test budget overage must report the measured duration",
  );
  assert.doesNotMatch(
    normalOverage.stdout,
    /RESULT: All suites passed within their budgets\./,
    "a normal-test budget overage must not claim all suites passed",
  );

  const zoneEditorHistoryCapFile =
    "artifacts/mockup-sandbox/src/__tests__/ZoneEditorUndoRedo.test.tsx";
  const zoneEditorHistoryCapName =
    "pushUndo is capped at 50: the oldest entry is dropped when exceeded";
  const zoneEditorHistoryCapUnderBudget = runTimeoutReport({
    file: zoneEditorHistoryCapFile,
    testName: zoneEditorHistoryCapName,
    duration: 12_420,
    manifestSuite: "mockup-sandbox",
    resultSuite: "mockup-sandbox",
  });
  assert.equal(
    zoneEditorHistoryCapUnderBudget.status,
    0,
    zoneEditorHistoryCapUnderBudget.stderr,
  );
  assert.match(
    zoneEditorHistoryCapUnderBudget.stdout,
    /RESULT: All suites passed within their budgets\./,
    "the ZoneEditor history-cap test must use its 60-second diagnostic budget",
  );

  const zoneEditorHistoryCapWithSuiteTitle = runTimeoutReport({
    file: zoneEditorHistoryCapFile,
    testName: `ZoneEditor — undo / redo stack ${zoneEditorHistoryCapName}`,
    duration: 12_420,
    manifestSuite: "mockup-sandbox",
    resultSuite: "mockup-sandbox",
  });
  assert.equal(
    zoneEditorHistoryCapWithSuiteTitle.status,
    0,
    zoneEditorHistoryCapWithSuiteTitle.stderr,
  );
  assert.match(
    zoneEditorHistoryCapWithSuiteTitle.stdout,
    /RESULT: All suites passed within their budgets\./,
    "the full ZoneEditor test title must keep its 60-second diagnostic budget",
  );

  const zoneEditorHistoryCapOverBudget = runTimeoutReport({
    file: zoneEditorHistoryCapFile,
    testName: zoneEditorHistoryCapName,
    duration: 60_001,
    manifestSuite: "mockup-sandbox",
    resultSuite: "mockup-sandbox",
  });
  assert.equal(
    zoneEditorHistoryCapOverBudget.status,
    1,
    "the ZoneEditor history-cap test must still fail above 60 seconds",
  );
  assert.match(
    zoneEditorHistoryCapOverBudget.stdout,
    /Budget: 60\.00s/,
    "the ZoneEditor history-cap violation must report its 60-second budget",
  );

  const zoneEditorNeighborOverage = runTimeoutReport({
    file: zoneEditorHistoryCapFile,
    testName: "another undo history case",
    duration: 10_001,
    manifestSuite: "mockup-sandbox",
    resultSuite: "mockup-sandbox",
  });
  assert.equal(
    zoneEditorNeighborOverage.status,
    1,
    zoneEditorNeighborOverage.stderr,
  );
  assert.match(
    zoneEditorNeighborOverage.stdout,
    /\[normal-test\] \[mockup-sandbox\] another undo history case \(passed\)/,
    "a different test in the same file must remain a normal test",
  );
  assert.match(
    zoneEditorNeighborOverage.stdout,
    /Budget: 10\.00s/,
    "a different test in the same file must retain the default 10-second budget",
  );

  const suiteOverage = runTimeoutReport({
    file: "suite-overage.test.js",
    testName: "suite wall clock over budget",
    duration: 1_000,
    wallClockMs: 60_001,
  });
  assert.equal(suiteOverage.status, 1, suiteOverage.stderr);
  assert.match(
    suiteOverage.stdout,
    /SUITE BUDGET VIOLATIONS \(wall clock\)[\s\S]*Suite budget violation/,
    "a current suite wall-clock overage must have an explicit suite-budget diagnostic",
  );
  assert.doesNotMatch(
    suiteOverage.stdout,
    /RESULT: All suites passed within their budgets\./,
    "a suite wall-clock overage must not claim all suites passed",
  );

  for (const [identityCase, options, expectedReason] of [
    [
      "missing manifest suite",
      { omitManifestSuite: true },
      "manifest suite identity is missing or empty",
    ],
    [
      "empty manifest suite",
      { manifestSuite: "" },
      "manifest suite identity is missing or empty",
    ],
    [
      "missing result validationSuite",
      { omitResultSuite: true },
      "result validationSuite identity is missing or empty",
    ],
    [
      "empty result validationSuite",
      { resultSuite: "" },
      "result validationSuite identity is missing or empty",
    ],
  ]) {
    const missingIdentity = runTimeoutReport({
      file: `${identityCase.replaceAll(" ", "-")}.test.js`,
      testName: `${identityCase} evidence`,
      duration: 1_000,
      ...options,
    });
    assert.equal(missingIdentity.status, 1, `${identityCase} evidence must fail`);
    assert.match(
      missingIdentity.stdout,
      new RegExp(`RESULT EVIDENCE[\\s\\S]*UNAVAILABLE[\\s\\S]*${expectedReason}`),
      `${identityCase} evidence must be explicitly rejected`,
    );
    assert.doesNotMatch(
      missingIdentity.stdout,
      /RESULT: All suites passed within their budgets\./,
      `${identityCase} evidence must not report a green result`,
    );
  }

  const distinctDeferredStatuses = runTimeoutReport({
    file: "distinct-deferred-statuses.test.js",
    testName: "deferred status",
    duration: 1_000,
    statuses: ["passed", "pending", "todo", "skipped"],
  });
  assert.equal(distinctDeferredStatuses.status, 0, distinctDeferredStatuses.stderr);
  assert.match(
    distinctDeferredStatuses.stdout,
    /\[1 pending\] \[1 todo\] \[1 skipped\]/,
    "pending, todo, and skipped assertions must keep distinct summary labels",
  );

  const integrationOverage = runTimeoutReport({
    file: "warehouse.integration.test.js",
    testName: "integration test over budget",
    duration: 20_001,
  });
  assert.equal(integrationOverage.status, 1, integrationOverage.stderr);
  assert.match(
    integrationOverage.stdout,
    /\[integration-test\] \[contract-fixture\] integration test over budget/,
    "integration-test budget overage must identify its distinct budget category and test",
  );
  assert.match(
    integrationOverage.stdout,
    /Budget: 20\.00s/,
    "integration-test budget overage must use the integration budget",
  );
  assert.doesNotMatch(
    integrationOverage.stdout,
    /TIMEOUT VIOLATIONS \(individual tests\)[\s\S]*integration test over budget/,
    "a completed integration-test overage must remain distinct from framework timeouts",
  );
} finally {
  rmSync(timeoutFixtureDir, { recursive: true, force: true });
}

const hungPreflightFixtureDir = mkdtempSync(join(tmpdir(), "test-all-preflight-contract-"));
const fakeBinDir = join(hungPreflightFixtureDir, "bin");
const fakePnpm = join(fakeBinDir, "pnpm");
const fakeNode = join(fakeBinDir, "node");
const preflightPidFile = join(hungPreflightFixtureDir, "preflight-pids.txt");
mkdirSync(fakeBinDir, { recursive: true });
writeFileSync(
  fakePnpm,
  [
    "#!/usr/bin/env bash",
    "exit 0",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
writeFileSync(
  fakeNode,
  [
    "#!/usr/bin/env bash",
    'if [[ "${1:-}" == "scripts/test/api-suite-floor-contract.test.mjs" ]]; then',
    '  echo "$$" > "$TEST_ALL_PREFLIGHT_PID_FILE"',
    "  sleep 60 &",
    '  echo "$!" >> "$TEST_ALL_PREFLIGHT_PID_FILE"',
    "  wait",
    "fi",
    'if [[ "${1:-}" == *"/owned-command.mjs" ]]; then',
    '  exec "$TEST_ALL_REAL_NODE" "$@"',
    "fi",
    'exec "$TEST_ALL_REAL_NODE" "$@"',
    "",
  ].join("\n"),
  { mode: 0o755 },
);

try {
  const startedAt = Date.now();
  const hungPreflight = runIsolatedTestAll(hungPreflightFixtureDir, {
    cwd: root,
    encoding: "utf8",
    timeout: 10_000,
    env: {
      ...process.env,
      PATH: `${fakeBinDir}:${process.env.PATH}`,
      TEST_ALL_PREFLIGHT_PID_FILE: preflightPidFile,
      TEST_ALL_REAL_NODE: process.execPath,
      // Two supervised preflights have real startup cost. A one-second
      // global budget can validly expire before the hung fixture dispatches,
      // which proves no child-cleanup behavior at all.
      TEST_ALL_TOTAL_BUDGET_SECONDS: "3",
      TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
    },
  });
  const elapsedMs = Date.now() - startedAt;
  assert.equal(
    hungPreflight.status,
    124,
    `hung preflight should return timeout status; output:\n${hungPreflight.stdout}\n${hungPreflight.stderr}`,
  );
  assert(
    elapsedMs < 10_000,
    `hung preflight exceeded the bounded test window (${elapsedMs}ms)`,
  );
  assert.match(
    `${hungPreflight.stdout}\n${hungPreflight.stderr}`,
    /outer wall-clock cap expired during API suite-floor preflight/,
    "hung preflight must identify setup ownership in its timeout diagnostic",
  );
  assert.match(
    `${hungPreflight.stdout}\n${hungPreflight.stderr}`,
    /PREFLIGHT_REPORT phase="API suite-floor preflight" status=TIMED_OUT exit-status=124 timeout=true suite-started=false/,
    "hung preflight must report phase, timeout status, exit status, and that suites did not start",
  );
  assert.match(
    `${hungPreflight.stdout}\n${hungPreflight.stderr}`,
    /Validation Setup Summary[\s\S]*SETUP_TIMED_OUT[\s\S]*child-status=124\s+timeout=true\s+suite-started=false/,
    "timed-out preflight failures must remain visible in the validation setup summary",
  );

  const pids = readFileSync(preflightPidFile, "utf8")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(Number);
  assert.equal(pids.length, 2, "hung preflight fixture must record its process and child");
  for (const pid of pids) {
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = true;
    } catch (error) {
      assert.equal(error.code, "ESRCH", `unexpected PID probe error for ${pid}`);
    }
    assert.equal(alive, false, `timed-out preflight left process ${pid} alive`);
  }
} finally {
  removeTestAllFixture(hungPreflightFixtureDir);
}

const failedPreflightFixtureDir = mkdtempSync(
  join(tmpdir(), "test-all-preflight-failure-contract-"),
);
const failedPreflightBinDir = join(failedPreflightFixtureDir, "bin");
const failedPreflightPnpm = join(failedPreflightBinDir, "pnpm");
const failedPreflightNode = join(failedPreflightBinDir, "node");
const suiteStartedFile = join(failedPreflightFixtureDir, "suite-started");
mkdirSync(failedPreflightBinDir, { recursive: true });
writeFileSync(
  failedPreflightPnpm,
  [
    "#!/usr/bin/env bash",
    'if [[ " $* " == *" run test "* || " $* " == *" exec vitest "* ]]; then',
    '  printf "suite\\n" >> "$TEST_ALL_SUITE_STARTED_FILE"',
    "fi",
    "exit 0",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
writeFileSync(
  failedPreflightNode,
  [
    "#!/usr/bin/env bash",
    'if [[ "${1:-}" == "scripts/test/api-suite-floor-contract.test.mjs" ]]; then',
    '  echo "synthetic API suite-floor failure" >&2',
    "  exit 7",
    "fi",
    'exec "$TEST_ALL_REAL_NODE" "$@"',
    "",
  ].join("\n"),
  { mode: 0o755 },
);

try {
  const startedAt = Date.now();
  const failedPreflight = runIsolatedTestAll(failedPreflightFixtureDir, {
    cwd: root,
    encoding: "utf8",
    timeout: 5_000,
    env: {
      ...process.env,
      PATH: `${failedPreflightBinDir}:${process.env.PATH}`,
      TEST_ALL_REAL_NODE: process.execPath,
      TEST_ALL_SUITE_STARTED_FILE: suiteStartedFile,
      TEST_ALL_TOTAL_BUDGET_SECONDS: "10",
      TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
    },
  });
  const elapsedMs = Date.now() - startedAt;
  const output = `${failedPreflight.stdout}\n${failedPreflight.stderr}`;

  assert.equal(
    failedPreflight.status,
    7,
    `failed preflight should return ordinary failure status; output:\n${output}`,
  );
  assert(
    elapsedMs < 5_000,
    `failed preflight exceeded the bounded test window (${elapsedMs}ms)`,
  );
  assert.match(
    output,
    /API suite-floor preflight failed \(exit code 7\)/,
    "ordinary preflight failures must identify the API suite-floor phase and exit code",
  );
  assert.match(
    output,
    /PREFLIGHT_REPORT phase="API suite-floor preflight" status=FAILED exit-status=7 timeout=false suite-started=false/,
    "ordinary preflight failures must report phase, status, exit status, and that suites did not start",
  );
  assert.match(
    output,
    /Validation Setup Summary[\s\S]*SETUP_FAILED[\s\S]*child-status=7\s+timeout=false\s+suite-started=false/,
    "ordinary preflight failures must remain visible in the validation setup summary",
  );
  assert.doesNotMatch(
    output,
    /outer wall-clock cap expired during API suite-floor preflight/,
    "a non-timeout preflight failure must not use the timeout diagnostic",
  );
  assert.equal(
    existsSync(suiteStartedFile),
    false,
    "package suites must not start after an API suite-floor preflight failure",
  );
} finally {
  removeTestAllFixture(failedPreflightFixtureDir);
}

const failedCodegenFixtureDir = mkdtempSync(
  join(tmpdir(), "test-all-codegen-preflight-failure-contract-"),
);
const failedCodegenBinDir = join(failedCodegenFixtureDir, "bin");
const failedCodegenPnpm = join(failedCodegenBinDir, "pnpm");
const failedCodegenNode = join(failedCodegenBinDir, "node");
const codegenSuiteStartedFile = join(failedCodegenFixtureDir, "suite-started");
mkdirSync(failedCodegenBinDir, { recursive: true });
writeFileSync(
  failedCodegenPnpm,
  [
    "#!/usr/bin/env bash",
    'if [[ " $* " == *" run codegen:ensure "* ]]; then',
    '  echo "synthetic codegen preflight failure" >&2',
    "  exit 7",
    "fi",
    'if [[ " $* " == *" run test "* || " $* " == *" exec vitest "* ]]; then',
    '  printf "suite\\n" >> "$TEST_ALL_SUITE_STARTED_FILE"',
    "fi",
    "exit 0",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
writeFileSync(
  failedCodegenNode,
  [
    "#!/usr/bin/env bash",
    'exec "$TEST_ALL_REAL_NODE" "$@"',
    "",
  ].join("\n"),
  { mode: 0o755 },
);

try {
  const startedAt = Date.now();
  const failedCodegen = runIsolatedTestAll(failedCodegenFixtureDir, {
    cwd: root,
    encoding: "utf8",
    timeout: 5_000,
    env: {
      ...process.env,
      PATH: `${failedCodegenBinDir}:${process.env.PATH}`,
      TEST_ALL_REAL_NODE: process.execPath,
      TEST_ALL_SUITE_STARTED_FILE: codegenSuiteStartedFile,
      TEST_ALL_TOTAL_BUDGET_SECONDS: "10",
      TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
    },
  });
  const elapsedMs = Date.now() - startedAt;
  const output = `${failedCodegen.stdout}\n${failedCodegen.stderr}`;

  assert.equal(
    failedCodegen.status,
    7,
    `failed codegen preflight should preserve its ordinary status; output:\n${output}`,
  );
  assert(
    elapsedMs < 5_000,
    `failed codegen preflight exceeded the bounded test window (${elapsedMs}ms)`,
  );
  assert.match(
    output,
    /codegen:ensure preflight failed \(exit code 7\)/,
    "ordinary codegen failures must identify the codegen preflight phase and exit code",
  );
  assert.match(
    output,
    /PREFLIGHT_REPORT phase="codegen:ensure preflight" status=FAILED exit-status=7 timeout=false suite-started=false/,
    "ordinary codegen failures must report phase, status, exit status, and that suites did not start",
  );
  assert.match(
    output,
    /Validation Setup Summary[\s\S]*SETUP_FAILED[\s\S]*child-status=7\s+timeout=false\s+suite-started=false/,
    "ordinary codegen failures must remain visible in the validation setup summary",
  );
  assert.doesNotMatch(
    output,
    /outer wall-clock cap expired during codegen:ensure preflight/,
    "a non-timeout codegen failure must not use the timeout diagnostic",
  );
  assert.equal(
    existsSync(codegenSuiteStartedFile),
    false,
    "package suites must not start after a codegen preflight failure",
  );
} finally {
  removeTestAllFixture(failedCodegenFixtureDir);
}

const canonicalTierRetainedRoot = resolve(root, ".local/retained-worker-fixtures");
mkdirSync(canonicalTierRetainedRoot, { recursive: true, mode: 0o700 });
const canonicalTierFixtureDir = mkdtempSync(
  join(canonicalTierRetainedRoot, "tier-setup-"),
);
// Allow canonical tier startup and the inner 3s watchdog + 1s cleanup grace
// to finish under load; the outer deadline remains a finite fixture bound.
const CANONICAL_TIER_FIXTURE_TIMEOUT_MS = 20_000;
const canonicalTierBinDir = join(canonicalTierFixtureDir, "bin");
const canonicalTierPnpm = join(canonicalTierBinDir, "pnpm");
const canonicalTierNode = join(canonicalTierBinDir, "node");
const canonicalTierBash = join(canonicalTierBinDir, "bash");
const canonicalTierSuiteStartedFile = join(canonicalTierFixtureDir, "suite-started");
const canonicalTierPidFile = join(canonicalTierFixtureDir, "preflight-pids.txt");
mkdirSync(canonicalTierBinDir, { recursive: true });
writeFileSync(
  canonicalTierPnpm,
  [
    "#!/usr/bin/env bash",
    'if [[ "${1:-}" == "test" ]]; then',
    '  exec bash "$TEST_ALL_SCRIPT"',
    "fi",
    "exit 0",
    "",
  ].join("\n"),
  { mode: 0o755 },
);
writeFileSync(
  canonicalTierBash,
  [
    "#!/usr/bin/bash",
    'if [[ "${1:-}" == "-c" && "${2:-}" == *"scripts/check-light-mode-config.sh"* ]]; then',
    "  exit 0",
    "fi",
    'exec "$TEST_ALL_REAL_BASH" "$@"',
    "",
  ].join("\n"),
  { mode: 0o755 },
);
writeFileSync(
  canonicalTierNode,
  [
    "#!/usr/bin/env bash",
    'if [[ "${1:-}" == "scripts/test/api-suite-floor-contract.test.mjs" && -n "${VALIDATION_SETUP_REPORT_FILE:-}" ]]; then',
    '  if [[ "$TEST_ALL_SETUP_MODE" == "timeout" ]]; then',
    '    echo "$$" > "$TEST_ALL_PREFLIGHT_PID_FILE"',
    "    sleep 60 &",
    '    echo "$!" >> "$TEST_ALL_PREFLIGHT_PID_FILE"',
    "    wait",
    "  fi",
    '  echo "synthetic API suite-floor failure" >&2',
    "  exit 7",
    "fi",
    'if [[ "${1:-}" == "scripts/test/api-suite-floor-contract.test.mjs" ]]; then',
    '  exec "$TEST_ALL_REAL_NODE" "$@"',
    "fi",
    'if [[ "${1:-}" == "scripts/serial-lock.mjs" && " $* " == *" --resource shared-test-results "* ]]; then',
    '  exec "$TEST_ALL_REAL_NODE" "$@"',
    "fi",
    'if [[ "${1:-}" == *"/owned-command.mjs" ]]; then',
    '  exec "$TEST_ALL_REAL_NODE" "$@"',
    "fi",
    "exit 0",
    "",
  ].join("\n"),
  { mode: 0o755 },
);

function runCanonicalTierSetupFixture(mode) {
  // This is an ad-hoc standard-tier fixture, not the enclosing fast-tier task run.
  const fixtureEnv = { ...process.env };
  // While a completion handoff exists this plan-less runner must be nested in a
  // supervised tier run; never let a direct invocation claim or consume it.
  const handoffDecision = inspectCompletionHandoff("standard", fixtureEnv).decision;
  assert.notEqual(handoffDecision, "accept",
    "run validation-runtime-contract through its registered tier while a completion handoff is pending");
  // Strip every inherited task/recovery selector, not only the plan path.
  for (const name of ["TASK_PLAN_FILE", "TASK_LOCAL_ID", "TASK_PLAN_REVISION", "VALIDATION_RESUME_ATTEMPT"]) {
    delete fixtureEnv[name];
  }
  return spawnSync(process.execPath, ["scripts/run-tier.mjs", "standard", "--allow-no-plan"], {
    cwd: root,
    encoding: "utf8",
    timeout: CANONICAL_TIER_FIXTURE_TIMEOUT_MS,
    env: {
      ...fixtureEnv,
      PATH: `${canonicalTierBinDir}:${process.env.PATH}`,
      TEST_ALL_SCRIPT: testAllScript,
      TEST_ALL_REAL_BASH: "/usr/bin/bash",
      TEST_ALL_REAL_NODE: process.execPath,
      TEST_ALL_SETUP_MODE: mode,
      TEST_ALL_PREFLIGHT_PID_FILE: canonicalTierPidFile,
      TEST_ALL_SUITE_STARTED_FILE: canonicalTierSuiteStartedFile,
      TEST_ALL_TOTAL_BUDGET_SECONDS: mode === "timeout" ? "3" : "10",
      TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
      SERIAL_LOCK_HELD_RESOURCES: "validation",
      // The real shared-results wrapper is exercised with synthetic workloads.
      // Never let a timed-out fixture retain or contend for a workspace lease.
      SERIAL_LOCK_FILE: join(canonicalTierFixtureDir, "shared-test-results.lock"),
      SERIAL_LOCK_QUEUE_DIR: join(canonicalTierFixtureDir, "shared-test-results.queue"),
    },
  });
}

function canonicalPreflightPids() {
  if (!existsSync(canonicalTierPidFile)) return [];
  return readFileSync(canonicalTierPidFile, "utf8")
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((pid) => Number.isSafeInteger(pid) && pid > 0);
}

function fixtureProcessRunning(pid) {
  let stat;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  const stateStart = stat.lastIndexOf(") ") + 2;
  const state = stat.slice(stateStart, stateStart + 1);
  assert.match(state, /^[A-Z]$/, `cannot inspect preflight process ${pid}`);
  if (state === "Z" || state === "X") return false;

  try {
    return readFileSync(`/proc/${pid}/environ`, "utf8")
      .split("\0")
      .includes(`TEST_ALL_PREFLIGHT_PID_FILE=${canonicalTierPidFile}`);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

try {
  const ordinaryStartedAt = Date.now();
  const ordinaryTier = runCanonicalTierSetupFixture("ordinary");
  const ordinaryElapsedMs = Date.now() - ordinaryStartedAt;
  const ordinaryOutput = `${ordinaryTier.stdout}\n${ordinaryTier.stderr}`;
  assert.equal(
    ordinaryTier.status,
    1,
    `canonical tier must remain unsuccessful for ordinary setup failure; output:\n${ordinaryOutput}`,
  );
  assert(
    ordinaryElapsedMs < CANONICAL_TIER_FIXTURE_TIMEOUT_MS,
    `canonical ordinary setup fixture exceeded its bounded test window (${ordinaryElapsedMs}ms)`,
  );
  assert.match(
    ordinaryOutput,
    /━━━ \[run-tier\] standard tier report ━━━[\s\S]*FAILED\s+test/,
    "the canonical tier report must identify the failed package-test step",
  );
  assert.match(
    ordinaryOutput,
    /Validation Setup Summary[\s\S]*SETUP_FAILED\s+API suite-floor preflight[\s\S]*exit-status=7\s+child-status=7\s+timeout=false\s+suite-started=false/,
    "the canonical tier report must preserve ordinary setup evidence",
  );
  assert.match(
    ordinaryOutput,
    /PREFLIGHT_REPORT phase="API suite-floor preflight" status=FAILED exit-status=7 timeout=false suite-started=false child-status=7/,
    "ordinary setup failure must report its distinct preflight outcome",
  );
  assert.doesNotMatch(
    ordinaryOutput,
    /SETUP_TIMED_OUT\s+API suite-floor preflight/,
    "an ordinary setup failure must not be classified as a timeout",
  );
  assert.doesNotMatch(
    ordinaryOutput,
    /PASSED\s+(?:mockup-sandbox|parts-id|api-server)\s+\(/,
    "ordinary setup failure must not report a package suite as passed",
  );
  assert.equal(
    existsSync(canonicalTierSuiteStartedFile),
    false,
    "ordinary setup failure must stop before package suites start",
  );

  const timeoutStartedAt = Date.now();
  const timeoutTier = runCanonicalTierSetupFixture("timeout");
  const timeoutElapsedMs = Date.now() - timeoutStartedAt;
  const timeoutOutput = `${timeoutTier.stdout}\n${timeoutTier.stderr}`;
  assert.equal(
    timeoutTier.status,
    1,
    `canonical tier must remain unsuccessful for timeout setup failure; output:\n${timeoutOutput}`,
  );
  assert(
    timeoutElapsedMs < CANONICAL_TIER_FIXTURE_TIMEOUT_MS,
    `canonical timeout setup fixture exceeded its bounded test window (${timeoutElapsedMs}ms)`,
  );
  assert.match(
    timeoutOutput,
    /FAILED\s+test[\s\S]*Validation Setup Summary[\s\S]*SETUP_TIMED_OUT\s+API suite-floor preflight[\s\S]*exit-status=124\s+child-status=124\s+timeout=true\s+suite-started=false/,
    "the canonical tier report must preserve timeout setup evidence",
  );
  assert.match(
    timeoutOutput,
    /PREFLIGHT_REPORT phase="API suite-floor preflight" status=TIMED_OUT exit-status=124 timeout=true suite-started=false child-status=124/,
    "timed-out setup must report its distinct preflight outcome",
  );
  assert.doesNotMatch(
    timeoutOutput,
    /SETUP_FAILED\s+API suite-floor preflight/,
    "a timed-out setup must not be classified as an ordinary failure",
  );
  assert.doesNotMatch(
    timeoutOutput,
    /PASSED\s+(?:mockup-sandbox|parts-id|api-server)\s+\(/,
    "timeout setup failure must not report a package suite as passed",
  );
  assert.equal(
    existsSync(canonicalTierSuiteStartedFile),
    false,
    "timeout setup failure must stop before package suites start",
  );
  const recordedPids = canonicalPreflightPids();
  assert.equal(recordedPids.length, 2, "canonical timeout fixture must record its preflight and descendant");
  assert.notEqual(recordedPids[0], recordedPids[1], "preflight and descendant must be distinct");
  const cleanupDeadline = Date.now() + 2_000;
  while (recordedPids.some(fixtureProcessRunning) && Date.now() < cleanupDeadline) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  for (const pid of recordedPids) {
    assert.equal(fixtureProcessRunning(pid), false, `canonical timeout left preflight process ${pid} running`);
  }
} finally {
  // If a report assertion fails, do not leave the synthetic 60-second descendant running.
  try {
    for (const pid of canonicalPreflightPids().reverse()) {
      if (fixtureProcessRunning(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
      }
    }
  } finally {
    if (existsSync(join(canonicalTierFixtureDir, "shared-test-results.lock"))) {
      console.error(`Retained uncertain canonical-tier fixture: ${canonicalTierFixtureDir}`);
    } else {
      rmSync(canonicalTierFixtureDir, { recursive: true, force: true });
    }
  }
}

console.log("Validation runtime contract: test database mode and Node declarations are aligned");