import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getApiJestApplicationName,
  hasExplicitTestFilter,
  getApiJestRunPhases,
  addApiJestPhase,
  formatJestFailureDiagnostics,
  mergeJestResults,
  getSuiteFloor,
  violatesSuiteFloor,
} from "../../artifacts/api-server/scripts/run-tests.mjs";
import {
  hasExplicitTestFilter as hasPartsIdTestFilter,
  computePartsIdSourceFingerprint,
  normalizeForwardedArgs as normalizePartsIdArgs,
  parsePartsIdRetrySelection,
  verifyPartsIdRetryResult,
} from "../../artifacts/parts-id/scripts/run-tests.mjs";
import { validateTestResultArtifact } from "../../scripts/test-result-artifact.mjs";
import { assertDiagnosticBudget, resolveDiagnosticStep } from "../lib/validation-attempts.mjs";

{
  const steps = [["test", "registered composite test"], ["env-check", "registered environment check"]];
  assert.deepEqual(resolveDiagnosticStep(steps, { step: "env-check" }), steps[1]);
  assert.throws(() => resolveDiagnosticStep(steps, { step: "unknown" }), /unknown registered/);
  assert.throws(() => resolveDiagnosticStep(steps, { step: "env-check", file: "x" }), /only for Parts ID/);
  assert.throws(() => resolveDiagnosticStep(steps, { step: "test", file: "x" }, parsePartsIdRetrySelection),
    /requires a value/);
  const attempts = Array.from({ length: 3 }, () => ({ start: {
    mode: "diagnostic", parent: "failed-origin", selection: { step: "test", file: "different-exact-test" },
  } }));
  assert.doesNotThrow(() => assertDiagnosticBudget(attempts.slice(0, 2), "failed-origin", "test"));
  assert.throws(() => assertDiagnosticBudget(attempts, "failed-origin", "test"), /three diagnostic retries/);
  assert.doesNotThrow(() => assertDiagnosticBudget(attempts, "another-origin", "test"));
  // All named tests in one original failed step share the cap, including
  // interrupted diagnostic reservations: no retry-until-green via new names.
}

assert.equal(hasExplicitTestFilter(["__tests__/inventory.test.ts"]), true);
assert.equal(
  hasExplicitTestFilter(["--testNamePattern=returns inventory"]),
  true,
);
assert.equal(
  hasExplicitTestFilter(["--testNamePattern", "returns inventory"]),
  true,
);
assert.equal(
  hasExplicitTestFilter(["--config", "jest.config.cjs", "--runInBand"]),
  false,
);

const focusedPartsIdArgs = [
  "--runTestsByPath",
  "components/__tests__/sizeLabel.test.ts",
];
for (const rawArgs of [focusedPartsIdArgs, ["--", ...focusedPartsIdArgs]]) {
  const { forwarded } = normalizePartsIdArgs(rawArgs);
  assert.deepEqual(forwarded, focusedPartsIdArgs);
  assert.equal(
    hasPartsIdTestFilter(forwarded),
    true,
    "Parts ID must disable only full-inventory comparison for pnpm-focused runs",
  );
}
assert.equal(
  hasPartsIdTestFilter(normalizePartsIdArgs(["--runInBand"]).forwarded),
  false,
  "Parts ID full runs must retain inventory comparison",
);
assert.deepEqual(
  normalizePartsIdArgs(["--outputFile", "/tmp/caller.json", "--runTestsByPath", "case.test.ts"]),
  { callerOutputFile: "/tmp/caller.json", forwarded: ["--runTestsByPath", "case.test.ts"] },
);

const fullRunFloor = getSuiteFloor({ discoveredCount: 100, focused: false });
assert.equal(fullRunFloor, 85);
assert.equal(violatesSuiteFloor({ ran: 84, suiteFloor: fullRunFloor }), true);
assert.equal(violatesSuiteFloor({ ran: 85, suiteFloor: fullRunFloor }), false);

const focusedRunFloor = getSuiteFloor({ discoveredCount: 100, focused: true });
assert.equal(focusedRunFloor, null);
assert.equal(
  violatesSuiteFloor({ ran: 0, suiteFloor: focusedRunFloor }),
  false,
);

const resultShape = {
  numTotalTestSuites: 1,
  numPassedTestSuites: 1,
  numFailedTestSuites: 0,
  numPendingTestSuites: 0,
  numRuntimeErrorTestSuites: 0,
  numTotalTests: 1,
  numPassedTests: 1,
  numFailedTests: 0,
  numPendingTests: 0,
  numTodoTests: 0,
  testResults: [
    {
      testFilePath: "contract.test.ts",
      testResults: [{ status: "passed", title: "executes" }],
    },
  ],
};
assert.deepEqual(validateTestResultArtifact(resultShape), {
  ok: true,
  executedTestCount: 1,
  pendingTestCount: 0,
  hasFailures: false,
  isPassing: true,
});

const emptyResult = {
  ...resultShape,
  numTotalTestSuites: 0,
  numPassedTestSuites: 0,
  numTotalTests: 0,
  numPassedTests: 0,
  testResults: [],
};
assert.equal(validateTestResultArtifact(emptyResult).executedTestCount, 0);

// Jest reports duration:null for tests whose bodies never ran. These entries
// must survive phase merging without becoming positive execution evidence.
for (const status of ["pending", "skipped", "todo"]) {
  const unexecuted = {
    ...resultShape,
    numPassedTests: 0,
    numPendingTests: status === "todo" ? 0 : 1,
    numTodoTests: status === "todo" ? 1 : 0,
    testResults: [{
      assertionResults: [{ status, duration: null, title: "not executed" }],
    }],
  };
  const validation = validateTestResultArtifact(unexecuted);
  assert.equal(validation.ok, true, `${status} may have no duration`);
  assert.equal(validation.executedTestCount, 0);
  assert.equal(validation.pendingTestCount, 1);
  const merged = validateTestResultArtifact(mergeJestResults([
    unexecuted, resultShape,
  ]));
  assert.equal(merged.ok, true);
  assert.equal(merged.executedTestCount, 1);
  assert.equal(merged.pendingTestCount, 1);
}
for (const status of ["passed", "failed", "pending", "skipped", "todo"]) {
  for (const duration of [null, -1, Infinity, "1"]) {
    if (duration === null && !["passed", "failed"].includes(status)) continue;
    const invalidTiming = structuredClone(resultShape);
    invalidTiming.testResults[0].testResults[0] = { status, duration };
    const validation = validateTestResultArtifact(invalidTiming);
    assert.equal(validation.ok, false, `${status} rejects duration ${duration}`);
    assert.match(validation.reason, /assertion duration/);
  }
}
const namedFailure = {
  testResults: [{
    testFilePath: "__tests__/inventoryEdit.test.ts",
    assertionResults: [{
      status: "failed",
      fullName: "inventory edit saves the updated description",
      title: "saves the updated description",
      failureMessages: [
        "Error: expected updated description to be saved\n    at Object.<anonymous> (inventoryEdit.test.ts:42:11)",
      ],
    }],
  }],
};
assert.match(
  formatJestFailureDiagnostics(addApiJestPhase(namedFailure, "focused")),
  /FAIL \[phase=focused\] __tests__\/inventoryEdit\.test\.ts[\s\S]*inventory edit saves the updated description[\s\S]*expected updated description to be saved[\s\S]*inventoryEdit\.test\.ts:42:11/,
  "focused Jest failure diagnostics must retain the phase, suite, exact test, assertion, and stack",
);
assert.match(
  formatJestFailureDiagnostics(namedFailure),
  /inventoryEdit\.test\.ts[\s\S]*inventory edit saves the updated description[\s\S]*expected updated description to be saved[\s\S]*inventoryEdit\.test\.ts:42:11/,
  "Jest failure diagnostics must retain suite, exact test, assertion, and stack",
);
assert.match(
  formatJestFailureDiagnostics(addApiJestPhase({
    testResults: [{
      testFilePath: "__tests__/inventoryEdit.test.ts",
      assertionResults: [],
      testExecError: {
        message: "TypeError: inventory service unavailable",
        stack: "TypeError: inventory service unavailable\n    at inventoryEdit.test.ts:18:3",
      },
    }],
  }, "parallel")),
  /FAIL \[phase=parallel\] __tests__\/inventoryEdit\.test\.ts[\s\S]*TypeError: inventory service unavailable[\s\S]*inventoryEdit\.test\.ts:18:3/,
  "Jest suite-load errors must retain the phase, thrown error, and stack",
);

const allPendingResult = {
  ...resultShape,
  numPassedTestSuites: 0,
  numPendingTestSuites: 1,
  numPassedTests: 0,
  numPendingTests: 1,
  testResults: [
    {
      testFilePath: "contract.test.ts",
      testResults: [{ status: "pending", title: "does not execute" }],
    },
  ],
};
assert.equal(validateTestResultArtifact(allPendingResult).executedTestCount, 0);
assert.equal(validateTestResultArtifact(allPendingResult).pendingTestCount, 1);
assert.equal(
  validateTestResultArtifact({ ...resultShape, numTotalTests: "1" }).ok,
  false,
  "schema-invalid result artifacts must be rejected",
);
assert.equal(
  validateTestResultArtifact({
    ...resultShape,
    numFailedTests: 1,
  }).ok,
  false,
  "result artifacts with contradictory aggregate assertion metadata must be rejected",
);

const require = createRequire(import.meta.url);
const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const apiServerRoot = join(repositoryRoot, "artifacts/api-server");
// Replace only the Jest child and API cleanup child; exercise the actual wrappers
// without a database or test workers. The preload synchronizes the CJS patch
// with ESM's named spawnSync export used by the wrappers.
const fixtureDir = mkdtempSync(join(tmpdir(), "jest-evidence-contract-"));
try {
  const partsIdRoot = join(repositoryRoot, "artifacts/parts-id");
  const retrySelection = parsePartsIdRetrySelection([
    "--retry-test-file",
    "components/__tests__/sizeLabel.test.ts",
    "--retry-test-name",
    "getSizeLabel returns the size field when set",
  ], partsIdRoot);
  assert.deepEqual(
    { file: retrySelection.file, fullName: retrySelection.fullName },
    {
      file: "components/__tests__/sizeLabel.test.ts",
      fullName: "getSizeLabel returns the size field when set",
    },
    "targeted retry must bind one exact in-repository test file and full name",
  );
  assert.equal(
    parsePartsIdRetrySelection(["--runTestsByPath", "fixture.test.ts"], partsIdRoot),
    null,
    "ordinary existing Jest filters must retain their current runner behavior",
  );
  for (const args of [
    ["--retry-test-file", "../api-server/__tests__/user.integration.test.ts", "--retry-test-name", "case"],
    ["--retry-test-file", "components/__tests__/sizeLabel.test.ts"],
    ["--retry-test-file", "components/__tests__/sizeLabel.test.ts", "--retry-test-name", " "],
    ["--retry-test-file", "components/__tests__/sizeLabel.test.ts", "--retry-test-name", "case", "--config", "other.js"],
  ]) {
    assert.throws(
      () => parsePartsIdRetrySelection(args, partsIdRoot),
      /targeted retry|outside|existing/i,
      "targeted retry must reject traversal, incomplete or empty selections, and extra runner options",
    );
  }

  const matchedRetry = verifyPartsIdRetryResult({
    testResults: [{
      testFilePath: retrySelection.absoluteFile,
      assertionResults: [{
        status: "passed",
        fullName: retrySelection.fullName,
      }],
    }],
  }, retrySelection);
  assert.equal(matchedRetry.ok, true);
  assert.equal(matchedRetry.executedAssertions, 1);
  assert.equal(verifyPartsIdRetryResult({ testResults: [] }, retrySelection).ok, false,
    "zero matching tests must not satisfy a targeted retry");
  assert.equal(verifyPartsIdRetryResult({
    testResults: [{
      testFilePath: retrySelection.absoluteFile,
      assertionResults: [
        { status: "passed", fullName: retrySelection.fullName },
        { status: "passed", fullName: "a different test" },
      ],
    }],
  }, retrySelection).ok, false, "an extra assertion must fail the exact-selection guard");
  assert.equal(verifyPartsIdRetryResult({
    testResults: [{
      testFilePath: retrySelection.absoluteFile,
      assertionResults: [{ status: "failed", fullName: retrySelection.fullName }],
    }],
  }, retrySelection).assertionStatus, "failed",
  "a failed retry remains a failure and retains its exact selection");

  const fingerprintRoot = mkdtempSync(join(tmpdir(), "parts-id-source-fingerprint-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: fingerprintRoot });
    execFileSync("git", ["config", "user.name", "Runner Contract"], { cwd: fingerprintRoot });
    execFileSync("git", ["config", "user.email", "runner-contract@example.invalid"], { cwd: fingerprintRoot });
    writeFileSync(join(fingerprintRoot, "tracked.js"), "export const value = 1;\n");
    execFileSync("git", ["add", "tracked.js"], { cwd: fingerprintRoot });
    execFileSync("git", ["-c", "user.name=Runner Contract", "-c", "user.email=runner-contract@example.invalid", "commit", "-qm", "fixture"], { cwd: fingerprintRoot });
    const cleanFingerprint = computePartsIdSourceFingerprint(fingerprintRoot);
    writeFileSync(join(fingerprintRoot, "tracked.js"), "export const value = 2;\n");
    const modifiedFingerprint = computePartsIdSourceFingerprint(fingerprintRoot);
    assert.notEqual(modifiedFingerprint.sha256, cleanFingerprint.sha256,
      "tracked worktree edits must change the source fingerprint");
    writeFileSync(join(fingerprintRoot, "new-test.js"), "export const test = true;\n");
    const untrackedFingerprint = computePartsIdSourceFingerprint(fingerprintRoot);
    assert.notEqual(untrackedFingerprint.sha256, modifiedFingerprint.sha256,
      "untracked source must change the source fingerprint");
    writeFileSync(join(fingerprintRoot, "new-test.js"), "export const test = false;\n");
    assert.notEqual(
      computePartsIdSourceFingerprint(fingerprintRoot).sha256,
      untrackedFingerprint.sha256,
      "untracked source content changes must change the source fingerprint",
    );
  } finally {
    rmSync(fingerprintRoot, { recursive: true, force: true });
  }

  const preload = join(fixtureDir, "fake-children.cjs");
  writeFileSync(preload, `
const child = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { syncBuiltinESMExports } = require("node:module");
// This is a result-envelope fixture, not a database integration test. Keep
// invocation registration private just like its already-stubbed Jest/cleanup
// children; otherwise a sanitized maintenance run tries a real default DB.
if (process.env.EVIDENCE_FIXTURE_MODE &&
    process.argv[1]?.endsWith("/artifacts/api-server/scripts/run-tests.mjs")) {
  const pg = require("node:module").createRequire(process.argv[1])("pg");
  pg.Client = class PrivateInvocationClient {
    async connect() {
      fs.writeFileSync(${JSON.stringify(join(fixtureDir, "database-isolation.marker"))}, "private");
    }
    async query(sql) {
      if (sql !== "SELECT pg_advisory_lock(hashtextextended($1, 0))") {
        throw new Error("unexpected database operation in private result fixture");
      }
      return { rows: [] };
    }
    async end() {}
  };
}
let phase = 0;
child.spawnSync = (bin, args, options = {}) => {
  if (!String(bin).endsWith("/jest")) return { status: 0 };
  phase++;
  const mode = process.env.EVIDENCE_FIXTURE_MODE;
  if (mode.startsWith("targeted-")) {
    if (
      !args.includes("--runInBand") ||
      args[args.indexOf("--runTestsByPath") + 1] !== process.env.EVIDENCE_TARGET_FILE ||
      args[args.indexOf("--testNamePattern") + 1] !== "^getSizeLabel returns the size field when set$"
    ) {
      throw new Error("Targeted retry must run the exact selected assertion in band");
    }
    if (args.indexOf("--runTestsByPath") < 0 || args.indexOf("--testNamePattern") < 0) {
      throw new Error("Targeted retry must supply both supported Jest selectors");
    }
    if (mode === "targeted-timeout") {
      if (options.timeout !== 300_000) {
        throw new Error("Targeted retry must have the fixed five-minute bound");
      }
      return {
        status: null,
        signal: "SIGTERM",
        error: Object.assign(new Error("spawn timed out"), { code: "ETIMEDOUT" }),
      };
    }
    if (mode === "targeted-source-change") {
      fs.writeFileSync(process.env.EVIDENCE_SOURCE_CHANGE_FILE, "source changed\\n");
    }
    const output = args.find((arg) => arg.startsWith("--outputFile="))?.slice("--outputFile=".length);
    const hasNoMatch = mode === "targeted-no-match";
    const failed = mode === "targeted-failed";
    const unexpectedFile = mode === "targeted-wrong-file";
    const unexpectedName = mode === "targeted-wrong-name";
    const resultFile = unexpectedFile
      ? path.resolve(process.cwd(), "artifacts/parts-id/components/__tests__/WarehouseMapView.test.tsx")
      : path.resolve(process.cwd(), "artifacts/parts-id", process.env.EVIDENCE_TARGET_FILE);
    const assertions = hasNoMatch
      ? []
      : [{
          status: failed ? "failed" : "passed",
          fullName: unexpectedName ? "a different test" : process.env.EVIDENCE_TARGET_NAME,
          title: process.env.EVIDENCE_TARGET_NAME,
        }];
    const count = assertions.length;
    fs.writeFileSync(output, JSON.stringify({
      success: !failed,
      numTotalTestSuites: hasNoMatch ? 0 : 1,
      numPassedTestSuites: hasNoMatch || failed ? 0 : 1,
      numFailedTestSuites: failed ? 1 : 0,
      numPendingTestSuites: 0,
      numTotalTests: count,
      numPassedTests: failed || hasNoMatch ? 0 : count,
      numFailedTests: failed ? count : 0,
      numPendingTests: 0,
      numTodoTests: 0,
      testResults: hasNoMatch ? [] : [{
        testFilePath: resultFile,
        assertionResults: assertions,
      }],
    }));
    return { status: failed ? 1 : 0 };
  }
  if (mode === "coverage-serial") {
    const workerIndex = args.indexOf("--maxWorkers");
    const serial = args.includes("--runInBand") ||
      (workerIndex >= 0 && args[workerIndex + 1] === "1");
    if (!serial || phase !== 1 || args.includes("--selectProjects")) {
      throw new Error("Coverage must use one worker in one all-project invocation");
    }
  }
  const output = args.find((arg) => arg.startsWith("--outputFile="))?.slice("--outputFile=".length);
  const namedFailure = mode.startsWith("named-failure");
  const hasFailure =
    (mode === "failing-phase" && phase === 1) ||
    mode === "named-failure" ||
    (mode === "named-failure-first-phase" && phase === 1);
  const invalidDuration = mode === "invalid-duration" && phase === 1;
  if (mode === "missing" || (mode === "missing-second" && phase === 2)) return { status: 0 };
  if (
    mode === "malformed" ||
    (mode === "malformed-second" && phase === 2)
  ) fs.writeFileSync(output, "{broken");
  else {
    const count = Number(process.env.EVIDENCE_FIXTURE_COUNT);
    const pending = mode === "pending";
    const data = {
      success: !hasFailure,
      numTotalTestSuites: count, numPassedTestSuites: pending || hasFailure ? 0 : count,
      numFailedTestSuites: hasFailure ? count : 0, numPendingTestSuites: pending ? count : 0,
      numTotalTests: count, numPassedTests: pending || hasFailure ? 0 : count,
      numFailedTests: hasFailure ? count : 0, numPendingTests: pending ? count : 0,
      numTodoTests: 0,
      testResults: Array.from({ length: count }, (_, i) => ({
        testFilePath: "fixture-" + i + ".test.ts",
        assertionResults: [{
          status: hasFailure ? "failed" : pending ? "pending" : "passed",
          ...(invalidDuration ? { duration: "invalid-duration-value" } : {}),
          title: "saves the updated description",
          fullName: "inventory edit saves the updated description",
          failureMessages: namedFailure
            ? ["Error: expected updated description to be saved\\n    at fixture.test.ts:42:11"]
            : invalidDuration
              ? ["RAW_FAILURE_DETAIL_MUST_NOT_BE_PRINTED"]
              : [],
        }],
      })),
    };
    fs.writeFileSync(output, JSON.stringify(data));
  }
  return { status: hasFailure ? 1 : 0 };
};
syncBuiltinESMExports();
`);
  const apiFloorCount = globSync("**/__tests__/**/*.test.ts", {
    cwd: apiServerRoot, exclude: ["node_modules/**"],
  }).length;
  const runWrapper = (artifact, mode, args = [], count = 1, overrides = {}) =>
    spawnSync(process.execPath, [
      "--require", preload,
      join(repositoryRoot, `artifacts/${artifact}/scripts/run-tests.mjs`),
      ...args,
    ], {
      cwd: repositoryRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        EVIDENCE_FIXTURE_MODE: mode,
        EVIDENCE_FIXTURE_COUNT: String(count),
        ...overrides,
      },
    });
  const retryArgs = [
    "--retry-test-file",
    "components/__tests__/sizeLabel.test.ts",
    "--retry-test-name",
    "getSizeLabel returns the size field when set",
  ];
  const retryEnv = {
    EVIDENCE_TARGET_FILE: "components/__tests__/sizeLabel.test.ts",
    EVIDENCE_TARGET_NAME: "getSizeLabel returns the size field when set",
    SERIAL_LOCK_HELD_RESOURCES: "validation,shared-test-results",
    OWNED_WORKER_LEASE: "/tmp/contract-owned-validation-lock",
    TASK_LOCAL_ID: "disposable-contract-task",
    TASK_PLAN_REVISION: "4",
  };
  const unlockedRetry = runWrapper(
    "parts-id",
    "targeted-valid",
    retryArgs,
    1,
    { ...retryEnv, SERIAL_LOCK_HELD_RESOURCES: "" },
  );
  assert.notEqual(unlockedRetry.status, 0);
  assert.match(
    unlockedRetry.stderr,
    /requires the owned validation and shared-test-results locks/,
  );
  const unisolatedRetry = runWrapper(
    "parts-id",
    "targeted-valid",
    retryArgs,
    1,
    { ...retryEnv, SERIAL_LOCK_HELD_RESOURCES: "validation" },
  );
  assert.notEqual(unisolatedRetry.status, 0);
  assert.match(
    unisolatedRetry.stderr,
    /requires the owned validation and shared-test-results locks/,
  );

  const successfulRetry = runWrapper(
    "parts-id", "targeted-valid", retryArgs, 1, retryEnv,
  );
  assert.equal(successfulRetry.status, 0, successfulRetry.stderr);
  const retryEvents = successfulRetry.stdout
    .split(/\r?\n/)
    .filter((line) => line.startsWith("[parts-id-retry] "))
    .map((line) => JSON.parse(line.slice("[parts-id-retry] ".length)));
  assert.equal(retryEvents.length, 2, "each targeted retry records start and terminal result");
  assert.equal(retryEvents[0].event, "started");
  assert.equal(retryEvents[1].event, "finished");
  assert.equal(retryEvents[1].result, "passed");
  assert.equal(retryEvents[1].mode, "diagnostic-only");
  assert.equal(retryEvents[1].step, "test");
  assert.equal(retryEvents[1].taskId, retryEnv.TASK_LOCAL_ID);
  assert.equal(retryEvents[1].planRevision, retryEnv.TASK_PLAN_REVISION);
  assert.match(retryEvents[1].sourceStart.sha256, /^[a-f0-9]{64}$/);
  assert.equal(retryEvents[1].sourceStart.sha256, retryEvents[1].sourceEnd.sha256);

  for (const [mode, expected, runArgs = retryArgs] of [
    ["targeted-no-match", /no tests executed/],
    ["targeted-wrong-file", /selected test file/],
    ["targeted-wrong-name", /selected full name/],
    ["targeted-failed", /failed/],
    ["targeted-timeout", /timedOut":true/],
    ["targeted-valid", /unsupported targeted retry argument/, [...retryArgs, "--config", "other.js"]],
  ]) {
    const result = runWrapper("parts-id", mode, runArgs, 1, retryEnv);
    assert.notEqual(result.status, 0, `${mode} must not pass`);
    assert.match(
      `${result.stdout}\n${result.stderr}`,
      expected,
      `${mode} must retain an explicit failed attempt record`,
    );
  }

  const sourceChangeFixture = join(
    partsIdRoot,
    "components/__tests__/parts-id-retry-source-change.fixture.test.ts",
  );
  try {
    const changedSourceRetry = runWrapper(
      "parts-id",
      "targeted-source-change",
      retryArgs,
      1,
      { ...retryEnv, EVIDENCE_SOURCE_CHANGE_FILE: sourceChangeFixture },
    );
    assert.notEqual(changedSourceRetry.status, 0);
    assert.match(
      `${changedSourceRetry.stdout}\n${changedSourceRetry.stderr}`,
      /source changed while the test was running/,
    );
  } finally {
    rmSync(sourceChangeFixture, { force: true });
  }

  for (const artifact of ["api-server", "parts-id"]) {
    const focused = ["--runTestsByPath", "fixture.test.ts"];
    for (const [mode, message] of [
      ["missing", /was not written/],
      ["malformed", /could not parse/],
      ["pending", /no tests executed/],
    ]) {
      const result = runWrapper(artifact, mode, focused);
      assert.notEqual(result.status, 0, `${artifact}/${mode}: ${result.stderr}`);
      assert.match(result.stderr, message);
    }
    const valid = runWrapper(artifact, "valid", focused);
    assert.equal(valid.status, 0, `${artifact} focused: ${valid.stderr}`);
    if (artifact === "api-server") {
      assert.equal(readFileSync(join(fixtureDir, "database-isolation.marker"), "utf8"), "private",
        "result fixtures must use private invocation registration, not a live database");
    }
    for (const option of ["equals", "separate"]) {
      const caller = join(fixtureDir, `${artifact}-${option}.json`);
      const flag = option === "equals" ? [`--outputFile=${caller}`] : ["--outputFile", caller];
      const run = runWrapper(artifact, "valid", [...flag, ...focused]);
      assert.equal(run.status, 0, `${artifact} ${option}: ${run.stderr}`);
      assert.equal(JSON.parse(readFileSync(caller, "utf8")).numPassedTests, 1);
    }
    if (artifact === "api-server") {
      const full = runWrapper(artifact, "valid", [], apiFloorCount);
      assert.equal(full.status, 0, `${artifact} full: ${full.stderr}`);
    }
  }
  for (const flags of [
    ["--coverage"],
    ["--coverage", "--runInBand"],
    ["--coverage", "--runTestsByPath", "fixture.test.ts"],
  ]) {
    const result = runWrapper("api-server", "coverage-serial", flags, apiFloorCount);
    assert.equal(result.status, 0, `Serial coverage ${flags}: ${result.stderr}`);
  }
  for (const flags of [
    ["--coverage", "--maxWorkers", "2"],
    ["--coverage", "--maxWorkers=2"],
    ["--coverage", "--runInBand", "--maxWorkers=2"],
    ["--coverage", "-w", "2"],
    ["--coverage", "-w2"],
  ]) {
    const result = runWrapper("api-server", "valid", flags, apiFloorCount);
    assert.notEqual(result.status, 0, "Coverage must reject conflicting worker overrides");
    assert.match(result.stderr, /coverage.*one worker/i);
  }
  for (const mode of ["missing-second", "failing-phase", "malformed-second"]) {
    const result = runWrapper("api-server", mode, [], apiFloorCount);
    assert.notEqual(result.status, 0, `API split ${mode}: ${result.stderr}`);
    assert.match(
      result.stderr,
      mode === "missing-second"
        ? /phase\(s\) did not write a result artifact: \[phase=parallel\]/
        : mode === "malformed-second"
          ? /phase=parallel: could not parse result JSON/
          : /FAIL \[phase=db-serial\]/,
      `API split ${mode} must identify the failed Jest phase`,
    );
  }

  const validSplitPath = join(fixtureDir, "valid-split.json");
  const validSplitRun = runWrapper(
    "api-server",
    "valid",
    ["--outputFile", validSplitPath],
    apiFloorCount,
  );
  assert.equal(validSplitRun.status, 0, `API valid split: ${validSplitRun.stderr}`);
  const validSplitArtifact = JSON.parse(readFileSync(validSplitPath, "utf8"));
  assert.equal(validSplitArtifact.numTotalTestSuites, apiFloorCount * 2);
  assert.deepEqual(
    new Set(validSplitArtifact.testResults.map(({ apiJestPhase }) => apiJestPhase)),
    new Set(["db-serial", "parallel"]),
    "valid phase results must merge with both original phase labels",
  );

  const invalidDurationOutput = join(fixtureDir, "invalid-duration-split.json");
  const phaseDirectoriesBefore = readdirSync(fixtureDir)
    .filter((name) => name.startsWith("api-jest-phases-"))
    .sort();
  const invalidDurationRun = runWrapper(
    "api-server",
    "invalid-duration",
    ["--outputFile", invalidDurationOutput],
    apiFloorCount,
    { TMPDIR: fixtureDir },
  );
  const invalidDurationReport = `${invalidDurationRun.stdout}\n${invalidDurationRun.stderr}`;
  assert.notEqual(invalidDurationRun.status, 0, "malformed phase timing must fail closed");
  assert.match(
    invalidDurationReport,
    /Could not combine API Jest phase results — phase=db-serial: assertion duration[\s\S]*source=fixture-0\.test\.ts[\s\S]*assertion="inventory edit saves the updated description"[\s\S]*duration-shape=string/,
    "invalid timing diagnostics must identify the phase, source assertion, and bounded duration shape",
  );
  assert.doesNotMatch(
    invalidDurationReport,
    /RAW_FAILURE_DETAIL_MUST_NOT_BE_PRINTED/,
    "invalid timing diagnostics must not print raw failure details",
  );
  assert.ok(
    invalidDurationReport.length < 2_000,
    "invalid timing diagnostics must remain bounded",
  );
  assert.doesNotMatch(
    invalidDurationReport,
    /SUITE-COUNT GUARD FAILED|All suites passed/,
    "an invalid phase must not publish or report a passing aggregate",
  );
  assert.equal(
    existsSync(invalidDurationOutput),
    false,
    "an invalid phase must not copy a partial aggregate to the caller",
  );
  assert.equal(
    existsSync(join(apiServerRoot, "jest-results.json")),
    false,
    "an invalid phase must not leave the wrapper's result artifact behind",
  );
  assert.deepEqual(
    readdirSync(fixtureDir)
      .filter((name) => name.startsWith("api-jest-phases-"))
      .sort(),
    phaseDirectoriesBefore,
    "temporary phase result directories must be removed after rejection",
  );

  const namedFailureRun = runWrapper("api-server", "named-failure", [
    "--outputFile", join(fixtureDir, "focused-failure.json"),
    "--runTestsByPath", "fixture.test.ts",
  ]);
  assert.notEqual(namedFailureRun.status, 0);
  assert.match(
    `${namedFailureRun.stdout}\n${namedFailureRun.stderr}`,
    /FAIL \[phase=focused\] fixture-0\.test\.ts[\s\S]*inventory edit saves the updated description[\s\S]*expected updated description to be saved[\s\S]*fixture\.test\.ts:42:11/,
    "the API Jest wrapper must print full named failure evidence before deleting its result artifact",
  );
  const focusedFailureArtifact = JSON.parse(
    readFileSync(join(fixtureDir, "focused-failure.json"), "utf8"),
  );
  assert.equal(
    focusedFailureArtifact.testResults[0].apiJestPhase,
    "focused",
    "focused result artifacts must retain their phase label",
  );

  const splitFailurePath = join(fixtureDir, "split-failure.json");
  const splitFailureRun = runWrapper(
    "api-server",
    "named-failure",
    ["--outputFile", splitFailurePath],
    apiFloorCount,
  );
  assert.notEqual(splitFailureRun.status, 0);
  assert.match(
    `${splitFailureRun.stdout}\n${splitFailureRun.stderr}`,
    /FAIL \[phase=db-serial\] fixture-0\.test\.ts[\s\S]*inventory edit saves the updated description[\s\S]*expected updated description to be saved[\s\S]*fixture\.test\.ts:42:11/,
    "full-run failures must identify the source project without detaching suite and stack details",
  );
  assert.match(
    `${splitFailureRun.stdout}\n${splitFailureRun.stderr}`,
    /FAIL \[phase=parallel\] fixture-0\.test\.ts[\s\S]*inventory edit saves the updated description[\s\S]*expected updated description to be saved[\s\S]*fixture\.test\.ts:42:11/,
    "failures in the parallel phase must retain their own phase label and test evidence",
  );
  const splitFailureArtifact = JSON.parse(readFileSync(splitFailurePath, "utf8"));
  assert.deepEqual(
    splitFailureArtifact.testResults.map(({ apiJestPhase }) => apiJestPhase),
    [
      ...Array(apiFloorCount).fill("db-serial"),
      ...Array(apiFloorCount).fill("parallel"),
    ],
    "merged full-run results must preserve each suite's source Jest phase",
  );

  // Run two copies of the same Parts ID wrapper and package root. Both fake
  // Jest children write their result, then wait until the parent releases them.
  // Releasing A before B forces A's read/copy/cleanup to happen while B's
  // evidence is still pending, reproducing the fixed-path exchange/deletion.
  const concurrentRoot = join(fixtureDir, "concurrent-copy");
  const copiedWrapper = join(
    concurrentRoot,
    "artifacts/parts-id/scripts/run-tests.mjs",
  );
  mkdirSync(join(concurrentRoot, "artifacts/parts-id/scripts"), {
    recursive: true,
  });
  mkdirSync(join(concurrentRoot, "scripts"), { recursive: true });
  copyFileSync(
    join(repositoryRoot, "artifacts/parts-id/scripts/run-tests.mjs"),
    copiedWrapper,
  );
  copyFileSync(
    join(repositoryRoot, "scripts/test-result-artifact.mjs"),
    join(concurrentRoot, "scripts/test-result-artifact.mjs"),
  );

  const concurrentControlDir = join(fixtureDir, "concurrent-control");
  mkdirSync(concurrentControlDir);
  const concurrentPreload = join(concurrentControlDir, "fake-jest.cjs");
  writeFileSync(concurrentPreload, `
const child = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { syncBuiltinESMExports } = require("node:module");
child.spawnSync = (bin, args) => {
  if (!String(bin).endsWith("/jest")) return { status: 0 };
  const id = process.env.PARTS_ID_RACE_ID;
  const output = args.find((arg) => arg.startsWith("--outputFile="))?.slice("--outputFile=".length);
  const data = {
    success: true,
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
      testFilePath: id + ".test.ts",
      assertionResults: [{
        status: "passed",
        title: "assertion-" + id,
        fullName: "Parts ID result ownership " + id,
      }],
    }],
  };
  fs.writeFileSync(output, JSON.stringify(data));
  fs.writeFileSync(path.join(process.env.PARTS_ID_RACE_DIR, id + ".ready"), output);
  const release = path.join(process.env.PARTS_ID_RACE_DIR, id + ".release");
  const deadline = Date.now() + 12000;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  while (!fs.existsSync(release)) {
    if (Date.now() >= deadline) return { status: 2 };
    Atomics.wait(sleeper, 0, 0, 10);
  }
  return { status: 0 };
};
syncBuiltinESMExports();
`);
  const waitForReady = async (child, readyPath, label) => {
    const deadline = Date.now() + 8000;
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    while (Date.now() < deadline) {
      if (existsSync(readyPath)) return readFileSync(readyPath, "utf8");
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(
          `${label} exited before writing evidence (${child.signalCode ?? child.exitCode}): ${output}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`timed out waiting for ${label} to write evidence`);
  };
  const startConcurrentWrapper = (id, outputArgs, callerOutput) => {
    const child = spawn(process.execPath, [
      "--require",
      concurrentPreload,
      copiedWrapper,
      ...outputArgs(callerOutput),
      "--runTestsByPath",
      `${id}.test.ts`,
    ], {
      cwd: concurrentRoot,
      env: {
        ...process.env,
        PARTS_ID_RACE_ID: id,
        PARTS_ID_RACE_DIR: concurrentControlDir,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    const closed = new Promise((resolve) => {
      child.once("close", (status) => resolve({ status, stdout, stderr }));
    });
    return { child, closed };
  };

  const concurrentRuns = [];
  try {
    const callerA = join(concurrentControlDir, "caller-A.json");
    const callerB = join(concurrentControlDir, "caller-B.json");
    const runA = startConcurrentWrapper("A", (output) => [`--outputFile=${output}`], callerA);
    concurrentRuns.push(runA);
    const internalA = await waitForReady(
      runA.child,
      join(concurrentControlDir, "A.ready"),
      "Parts ID invocation A",
    );
    const runB = startConcurrentWrapper("B", (output) => ["--outputFile", output], callerB);
    concurrentRuns.push(runB);
    const internalB = await waitForReady(
      runB.child,
      join(concurrentControlDir, "B.ready"),
      "Parts ID invocation B",
    );

    assert.notEqual(
      internalA,
      internalB,
      "overlapping Parts ID wrappers must receive different internal evidence paths",
    );
    writeFileSync(join(concurrentControlDir, "A.release"), "");
    const resultA = await runA.closed;
    assert.equal(resultA.status, 0, `Parts ID invocation A failed: ${resultA.stderr}`);
    const artifactA = JSON.parse(readFileSync(callerA, "utf8"));
    assert.equal(
      artifactA.validationSuite,
      "parts-id",
      "caller A must receive the Parts ID suite identity in its published result",
    );
    assert.deepEqual(
      artifactA.testResults.flatMap((suite) =>
        suite.assertionResults.map((test) => test.fullName),
      ),
      ["Parts ID result ownership A"],
      "caller A must receive only its own complete result",
    );
    assert.equal(
      existsSync(internalB),
      true,
      "invocation A cleanup must not remove invocation B's pending evidence",
    );

    writeFileSync(join(concurrentControlDir, "B.release"), "");
    const resultB = await runB.closed;
    assert.equal(resultB.status, 0, `Parts ID invocation B failed: ${resultB.stderr}`);
    const artifactB = JSON.parse(readFileSync(callerB, "utf8"));
    assert.equal(
      artifactB.validationSuite,
      "parts-id",
      "caller B must receive the Parts ID suite identity in its published result",
    );
    assert.deepEqual(
      artifactB.testResults.flatMap((suite) =>
        suite.assertionResults.map((test) => test.fullName),
      ),
      ["Parts ID result ownership B"],
      "caller B must receive only its own complete result",
    );
  } finally {
    for (const id of ["A", "B"]) {
      writeFileSync(join(concurrentControlDir, `${id}.release`), "");
    }
    for (const run of concurrentRuns) {
      if (run.child.exitCode === null) run.child.kill("SIGKILL");
    }
  }

  const partsFixtureRoot = join(fixtureDir, "parts-id-inventory-fixture");
  const partsRoot = join(partsFixtureRoot, "artifacts/parts-id");
  const partsScripts = join(partsRoot, "scripts");
  const partsTests = join(partsRoot, "__tests__");
  const partsWrapper = join(partsScripts, "run-tests.mjs");
  const partsPreload = join(fixtureDir, "parts-id-inventory-children.cjs");
  const inventoryFiles = [
    "__tests__/alpha.test.ts",
    "__tests__/beta.test.tsx",
    "__tests__/added.test.ts",
  ].map((file) => join(partsRoot, file));
  const excludedPart = join(partsTests, "excluded.test.tsx");

  mkdirSync(partsScripts, { recursive: true });
  mkdirSync(partsTests, { recursive: true });
  mkdirSync(join(partsFixtureRoot, "scripts"), { recursive: true });
  copyFileSync(
    join(repositoryRoot, "artifacts/parts-id/scripts/run-tests.mjs"),
    partsWrapper,
  );
  copyFileSync(
    join(repositoryRoot, "scripts/test-result-artifact.mjs"),
    join(partsFixtureRoot, "scripts/test-result-artifact.mjs"),
  );
  writeFileSync(
    join(partsRoot, "jest.config.js"),
    `module.exports = {
  testMatch: ["**/__tests__/**/*.test.ts", "**/__tests__/**/*.test.tsx"],
  testPathIgnorePatterns: ["excluded\\\\.test\\\\.(ts|tsx)$"],
};\n`,
  );
  for (const file of [...inventoryFiles, excludedPart]) {
    writeFileSync(file, "// disposable test inventory fixture\n");
  }

  writeFileSync(partsPreload, `
const child = require("node:child_process");
const fs = require("node:fs");
const { syncBuiltinESMExports } = require("node:module");
child.spawnSync = (bin, args) => {
  if (!String(bin).endsWith("/jest")) return { status: 0 };
  if (args.includes("--listTests")) {
    if (process.env.PARTS_DISCOVERY_MARKER) {
      fs.writeFileSync(process.env.PARTS_DISCOVERY_MARKER, "called");
    }
    return {
      status: 0,
      stdout: JSON.parse(process.env.PARTS_DISCOVERED_FILES).join("\\n") + "\\n",
      stderr: "",
    };
  }
  const output = args.find((arg) => arg.startsWith("--outputFile="))?.slice("--outputFile=".length);
  const files = JSON.parse(process.env.PARTS_RESULT_FILES);
  const testResults = files.map((testFilePath, index) => {
    const fileResult = {
      testResults: [{ status: "passed", title: "executes an assertion" }],
    };
    if (
      process.env.PARTS_RESULT_MISSING_IDENTITY !== "yes" ||
      index !== 0
    ) {
      const pathKey = process.env.PARTS_RESULT_PATH_KEY;
      if (pathKey === "name" || (pathKey === "mixed" && index === 0)) {
        fileResult.name = testFilePath;
      } else {
        fileResult.testFilePath = testFilePath;
      }
    }
    return fileResult;
  });
  const data = {
    success: true,
    numTotalTestSuites: files.length,
    numPassedTestSuites: files.length,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numRuntimeErrorTestSuites: 0,
    numTotalTests: files.length,
    numPassedTests: files.length,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    testResults,
  };
  fs.writeFileSync(output, JSON.stringify(data));
  return { status: 0 };
};
syncBuiltinESMExports();
`);

  const runPartsFixture = (
    args,
    discoveredFiles = inventoryFiles,
    resultFiles = inventoryFiles,
    marker = null,
    pathKey = "mixed",
    missingIdentity = false,
  ) => spawnSync(
    process.execPath,
    ["--require", partsPreload, partsWrapper, ...args],
    {
      cwd: partsFixtureRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        PARTS_DISCOVERED_FILES: JSON.stringify(discoveredFiles),
        PARTS_RESULT_FILES: JSON.stringify(resultFiles),
        PARTS_DISCOVERY_MARKER: marker ?? "",
        PARTS_RESULT_PATH_KEY: pathKey,
        PARTS_RESULT_MISSING_IDENTITY: missingIdentity ? "yes" : "",
      },
    },
  );

  const completeInventory = runPartsFixture([]);
  assert.equal(
    completeInventory.status,
    0,
    `Parts ID fixture should pass with its configured exclusion: ${completeInventory.stderr}`,
  );

  for (const [option, outputArgs] of [
    ["equals", (output) => [`--outputFile=${output}`]],
    ["separate", (output) => ["--outputFile", output]],
  ]) {
    const missingParent = join(
      fixtureDir,
      `parts-caller-output-${option}-missing-parent`,
    );
    const callerOutput = join(missingParent, "results.json");
    assert.equal(existsSync(missingParent), false);
    const failedCopy = runPartsFixture(outputArgs(callerOutput));
    assert.notEqual(
      failedCopy.status,
      0,
      `Parts ID ${option} output flag must fail when its caller file cannot be copied`,
    );
    assert.ok(
      failedCopy.stderr.includes(`could not copy results to ${callerOutput}`),
      `Parts ID ${option} output flag must report the failed copy: ${failedCopy.stderr}`,
    );
  }

  const oldSubset = inventoryFiles.slice(0, 2);
  const grownInventoryMiss = runPartsFixture([], oldSubset, oldSubset);
  assert.notEqual(grownInventoryMiss.status, 0);
  assert.match(grownInventoryMiss.stderr, /Jest discovery does not match/);
  assert.match(grownInventoryMiss.stderr, /added\.test\.ts/);

  const missingResultArtifact = join(fixtureDir, "parts-missing-result.json");
  const missingResultFile = runPartsFixture(
    ["--outputFile", missingResultArtifact],
    inventoryFiles,
    oldSubset,
  );
  assert.notEqual(missingResultFile.status, 0);
  assert.match(missingResultFile.stderr, /Jest results does not match/);
  assert.match(missingResultFile.stderr, /added\.test\.ts/);
  assert.equal(
    JSON.parse(readFileSync(missingResultArtifact, "utf8")).success,
    false,
    "a failed inventory comparison must be reflected in the copied result artifact",
  );

  const nameFieldResult = runPartsFixture(
    [],
    inventoryFiles,
    inventoryFiles,
    null,
    "name",
  );
  assert.equal(
    nameFieldResult.status,
    0,
    `Jest result file identity may be reported as name: ${nameFieldResult.stderr}`,
  );

  const missingIdentityArtifact = join(fixtureDir, "parts-missing-identity.json");
  const missingResultIdentity = runPartsFixture(
    ["--outputFile", missingIdentityArtifact],
    inventoryFiles,
    inventoryFiles,
    null,
    "testFilePath",
    true,
  );
  assert.notEqual(missingResultIdentity.status, 0);
  assert.match(
    missingResultIdentity.stderr,
    /invalid Jest result file identity/,
  );
  assert.equal(
    JSON.parse(readFileSync(missingIdentityArtifact, "utf8")).success,
    false,
    "a result with no file identity must fail and publish unsuccessful status",
  );

  const jestConfigPath = join(partsRoot, "jest.config.js");
  const completeJestConfig = readFileSync(jestConfigPath, "utf8");
  writeFileSync(
    jestConfigPath,
    `module.exports = { testMatch: ["**/__tests__/alpha.test.ts"] };\n`,
  );
  const narrowedConfig = runPartsFixture(
    [],
    [inventoryFiles[0]],
    [inventoryFiles[0]],
  );
  assert.notEqual(narrowedConfig.status, 0);
  assert.match(narrowedConfig.stderr, /testMatch changed/);
  writeFileSync(jestConfigPath, completeJestConfig);

  const discoveryMarker = join(fixtureDir, "focused-parts-discovery-called");
  const focusedParts = runPartsFixture(
    ["--runTestsByPath", "__tests__/alpha.test.ts"],
    [],
    [inventoryFiles[0]],
    discoveryMarker,
  );
  assert.equal(
    focusedParts.status,
    0,
    `focused Parts ID fixture must keep working with an executed assertion: ${focusedParts.stderr}`,
  );
  assert.equal(
    existsSync(discoveryMarker),
    false,
    "focused Parts ID runs must skip the full-tree inventory discovery",
  );
} finally {
  rmSync(fixtureDir, { recursive: true, force: true });
}
const guardSources = [
  readFileSync(
    join(repositoryRoot, "artifacts/parts-id/scripts/run-tests.mjs"),
    "utf8",
  ),
  readFileSync(
    join(repositoryRoot, "artifacts/api-server/scripts/run-tests.mjs"),
    "utf8",
  ),
];
for (const [index, source] of guardSources.entries()) {
  assert.match(
    source,
    /no tests executed/,
    "artifact wrappers must reject setup failures, empty suites, and all-pending suites",
  );
  assert.match(
    source,
    /exitAfterCopy = true/,
    "caller-output copy failures must make the wrapper fail",
  );
  assert.match(
    source,
    index === 0
      ? /const focused = Boolean\(retrySelection\) \|\| hasExplicitTestFilter\(forwarded\);/
      : /const focused = hasExplicitTestFilter\(forwarded\);/,
    "full-run checks must not reject intentionally focused runs",
  );
}
assert.match(
  guardSources[1],
  /const ran = numPassedTestSuites \+ numFailedTestSuites;/,
  "pending API suites must not satisfy the suite floor",
);
assert.match(
  guardSources[0],
  /getExpectedTestFiles\(\)[\s\S]*reportFileSetMismatch\([\s\S]*"Jest results"/,
  "Parts ID full-run results must match the independently inventoried test files",
);
const apiIntegrationTestRoot = join(apiServerRoot, "__tests__");
const jestConfigPath = join(apiServerRoot, "jest.config.cjs");
const jestConfig = require(jestConfigPath);
const testConnectionBudget = require(
  join(apiServerRoot, "test-connection-budget.cjs"),
);
const serialProject = jestConfig.projects?.find(
  ({ displayName }) => displayName === "db-serial",
);
const parallelProject = jestConfig.projects?.find(
  ({ displayName }) => displayName === "parallel",
);

assert.ok(serialProject, "Jest config must define a db-serial project");
assert.ok(parallelProject, "Jest config must define a parallel project");
assert.equal(
  jestConfig.maxWorkers,
  testConnectionBudget.parallelMaxWorkers,
  "Jest's root configuration must cap direct runs at the parallel worker budget.",
);
assert.equal(
  Object.hasOwn(serialProject, "maxWorkers"),
  false,
  "Jest ignores project-level maxWorkers; the API runner must enforce the serial phase.",
);
assert.equal(
  Object.hasOwn(parallelProject, "maxWorkers"),
  false,
  "Jest ignores project-level maxWorkers; the API runner must enforce the parallel phase.",
);
assert.deepEqual(
  getApiJestRunPhases(),
  [
    { project: "db-serial", maxWorkers: 1 },
    { project: "parallel", maxWorkers: 2 },
  ],
  "Full runs must complete the one-worker serial project before parallel tests.",
);
assert.deepEqual(
  getApiJestRunPhases({ focused: true }),
  [{ project: null, maxWorkers: null }],
  "Focused runs must not start an empty second project phase.",
);
assert.deepEqual(
  getApiJestRunPhases({ coverage: true }),
  [{ project: null, maxWorkers: 1 }],
  "Coverage must keep one complete report without overlapping database-sensitive suites.",
);
assert.deepEqual(
  getApiJestRunPhases({ coverage: true, focused: true, explicitWorkerLimit: true }),
  [{ project: null, maxWorkers: 1 }],
  "Coverage isolation must not be bypassed by focused or explicit-worker flags.",
);
assert.equal(
  getApiJestApplicationName("test-invocation"),
  "api-jest-test-invocation",
  "API Jest connections must be identifiable in pg_stat_activity during validation.",
);
assert.ok(
  getApiJestApplicationName("i".repeat(80)).length <= 63,
  "API Jest application names must fit PostgreSQL's application_name limit.",
);

const mergedResult = mergeJestResults([
  { ...resultShape, startTime: 10, snapshot: { added: 1, matched: 2 } },
  { ...resultShape, startTime: 20, snapshot: { added: 2, matched: 3 } },
]);
assert.equal(mergedResult.numTotalTestSuites, 2);
assert.equal(mergedResult.numPassedTestSuites, 2);
assert.equal(mergedResult.numTotalTests, 2);
assert.equal(mergedResult.numPassedTests, 2);
assert.equal(mergedResult.startTime, 10);
assert.deepEqual(mergedResult.snapshot, { added: 3, matched: 5 });
assert.deepEqual(validateTestResultArtifact(mergedResult), {
  ok: true,
  executedTestCount: 2,
  pendingTestCount: 0,
  hasFailures: false,
  isPassing: true,
});

function discoverFloorPlanWriters() {
  return readdirSync(apiIntegrationTestRoot, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith(".integration.test.ts"),
    )
    .filter((entry) => {
      const source = readFileSync(
        join(apiIntegrationTestRoot, entry.name),
        "utf8",
      );
      return /\b(?:insert|update|delete)\s*\(\s*floorPlanMetaTable\b/.test(
        source,
      );
    })
    .map((entry) =>
      relative(apiServerRoot, join(apiIntegrationTestRoot, entry.name)),
    );
}

function configuredSerialPaths(project) {
  return new Set(
    (project.testMatch ?? [])
      .filter((pattern) => typeof pattern === "string")
      .map((pattern) => pattern.replace(/^<rootDir>\//, "")),
  );
}

function configuredParallelIgnores(project) {
  return (project.testPathIgnorePatterns ?? []).filter(
    (pattern) => typeof pattern === "string",
  );
}

function liveProviderIgnorePatterns(optIn) {
  const env = { ...process.env };
  if (optIn) env.POE_LIVE_PROVIDER = "1";
  else delete env.POE_LIVE_PROVIDER;
  const probe = [
    `const config = require(${JSON.stringify(jestConfigPath)});`,
    'const project = config.projects.find(({ displayName }) => displayName === "parallel");',
    "process.stdout.write(JSON.stringify(project.testPathIgnorePatterns));",
  ].join("\n");
  const result = spawnSync(process.execPath, ["-e", probe], {
    cwd: repositoryRoot,
    env,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function matchesJestPathPattern(pattern, value) {
  const source = pattern.replace(/^\/+/, "");
  return new RegExp(source).test(value);
}

const floorPlanWriters = discoverFloorPlanWriters();
assert.ok(
  floorPlanWriters.length > 0,
  "Floor-plan writer discovery found no integration suites; update the guard if the fixture API changes.",
);

const serialPaths = configuredSerialPaths(serialProject);
const parallelIgnores = configuredParallelIgnores(parallelProject);
const missingSerialIsolation = floorPlanWriters.filter(
  (testPath) => !serialPaths.has(testPath),
);
assert.deepEqual(
  missingSerialIsolation,
  [],
  [
    "Floor-plan integration suites that mutate floor_plan_meta must run in the db-serial Jest project.",
    `Missing serial entries: ${missingSerialIsolation.join(", ") || "(none)"}`,
    "Add each missing path to db-serial.testMatch and its matching pattern to parallel.testPathIgnorePatterns in artifacts/api-server/jest.config.cjs.",
  ].join("\n"),
);

const parallelLeaks = floorPlanWriters.filter((testPath) => {
  const fileName = testPath.split("/").at(-1);
  return !parallelIgnores.some((pattern) =>
    matchesJestPathPattern(pattern, fileName),
  );
});
assert.deepEqual(
  parallelLeaks,
  [],
  [
    "Floor-plan integration suites that mutate floor_plan_meta must be excluded from the parallel Jest project.",
    `Parallel leaks: ${parallelLeaks.join(", ") || "(none)"}`,
    "Add each missing file-name pattern to parallel.testPathIgnorePatterns in artifacts/api-server/jest.config.cjs.",
  ].join("\n"),
);

const liveTestIgnore = "poeModelName\\.live\\.test\\.ts";
assert(
  liveProviderIgnorePatterns(false).some((pattern) =>
    pattern.includes(liveTestIgnore),
  ),
  "Portable API validation must ignore the live Poe provider suite by default.",
);
assert(
  !liveProviderIgnorePatterns(true).some((pattern) =>
    pattern.includes(liveTestIgnore),
  ),
  "The explicit live provider mode must include the Poe provider suite.",
);

console.log(
  "API/Parts ID suite-selection contract: focused and full-run guard behavior passed",
);
console.log(
  `Floor-plan serial contract: ${floorPlanWriters.length} metadata writer suites isolated`,
);
