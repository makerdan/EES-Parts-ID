#!/usr/bin/env node
/**
 * Keep the CI parity report's nested test coverage synchronized with the
 * executable root test harness and the validation-tier registry.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { getTierSteps } from "../validation-steps.mjs";
import { finalizedProof, workerTerminated } from "../lib/worker-proof.mjs";

const root = resolve(".");
const harness = readFileSync(resolve(root, "scripts/test-all.sh"), "utf8");
const ciWorkflow = readFileSync(
  resolve(root, ".github/workflows/ci.yml"),
  "utf8",
);
const parityReport = readFileSync(
  resolve(root, "docs/validation/ci-validation-parity.md"),
  "utf8",
);
const testCoverageRow = parityReport
  .split(/\r?\n/)
  .find((line) => line.startsWith("| `test` |"));
const suiteFloorCoverageRow = parityReport
  .split(/\r?\n/)
  .find((line) => line.startsWith("| `api-suite-floor-contract` |"));

assert.ok(
  testCoverageRow,
  'parity report is missing the "`test`" coverage entry',
);
assert.ok(
  suiteFloorCoverageRow,
  'parity report is missing the standalone "`api-suite-floor-contract`" coverage entry',
);

function assertRepresented(source, expected, description) {
  assert(
    source.includes(expected),
    `${description} is missing from the CI parity report or executable harness: ${expected}`,
  );
}

const codegenPreflight = "pnpm --filter @workspace/api-spec run codegen:ensure";
const suiteFloorCommand = "node scripts/test/api-suite-floor-contract.test.mjs";
const runRuntimeDirectory =
  'RUNTIME_DIR="$(mktemp -d "${TMPDIR:-/tmp}/test-all-${BASHPID}.XXXXXX")"';
const diagnosticsRoot = 'DIAGNOSTICS_ROOT="${TEST_ALL_DIAGNOSTICS_ROOT:-/tmp}"';
const diagnosticsDirectory =
  'DIAGNOSTICS_DIR="${DIAGNOSTICS_ROOT}/test-all-diagnostics-${RUN_ID}"';
const resultsDirectory = 'RESULTS_DIR="$DIAGNOSTICS_DIR"';
const manifestFile = 'MANIFEST_FILE="${RESULTS_DIR}/manifest.json"';
const timeoutReport = 'node scripts/test-timeout-report.mjs "$MANIFEST_FILE"';
const timeoutReportInvocation =
  'run_owned "aggregate report" bash -o pipefail -c';
const suiteInvocation =
  'run_owned "suite ${name}" timeout --kill-after=15s "${budget}s"';
const suiteDefinitions = [
  ["mockup-sandbox", "./artifacts/mockup-sandbox", "180", "vitest"],
  ["parts-id", "./artifacts/parts-id", "300", "jest"],
  ["api-server", "./artifacts/api-server", "240", "jest"],
];

assertRepresented(harness, codegenPreflight, "codegen preflight");
assertRepresented(
  testCoverageRow,
  codegenPreflight,
  "codegen preflight coverage",
);

assertRepresented(
  harness,
  suiteFloorCommand,
  "nested API suite-floor preflight",
);
assertRepresented(
  testCoverageRow,
  suiteFloorCommand,
  "nested API suite-floor coverage",
);

assertRepresented(harness, runRuntimeDirectory, "per-run test runtime directory");
assertRepresented(harness, diagnosticsRoot, "configurable diagnostics root");
assertRepresented(
  harness,
  diagnosticsDirectory,
  "run-ID diagnostics directory",
);
assertRepresented(harness, resultsDirectory, "per-run test results directory");
assertRepresented(harness, manifestFile, "run-owned test manifest");

for (const [name, filter, budget, runner] of suiteDefinitions) {
  const definition = `"${name}:${filter}:${budget}:${runner}"`;
  assertRepresented(harness, definition, `${name} suite definition`);
  assertRepresented(
    testCoverageRow,
    `${name === "mockup-sandbox" ? "Canvas Vitest" : name === "parts-id" ? "Parts ID Jest" : "API Server Jest"} (\`${budget}s\`)`,
    `${name} timeout-wrapped coverage`,
  );
}

assertRepresented(harness, suiteInvocation, "timeout-wrapped suite execution");
assertRepresented(
  testCoverageRow,
  "timeout-wrapped",
  "timeout-wrapped suite coverage",
);
assertRepresented(
  harness,
  'test-all-report "$TIMEOUT_REPORT_FILE" "$MANIFEST_FILE"',
  "timeout-report positional arguments",
);
assertRepresented(
  harness,
  timeoutReportInvocation,
  "timeout-report post-processing invocation",
);
assertRepresented(
  testCoverageRow,
  timeoutReport,
  "timeout-report post-processing coverage",
);
assertRepresented(
  harness,
  'tee "$TIMEOUT_REPORT_FILE"',
  "saved timeout diagnostics",
);
assertRepresented(
  harness,
  'TIMEOUT_REPORT_FILE="${DIAGNOSTICS_DIR}/timeout-report.txt"',
  "retained timeout report path",
);
assertRepresented(
  ciWorkflow,
  "/tmp/test-all-diagnostics-*/*",
  "CI diagnostic artifact source",
);
assertRepresented(
  ciWorkflow,
  "TEST_ALL_DIAGNOSTICS_ROOT: /tmp",
  "CI diagnostic directory configuration",
);
assertRepresented(
  parityReport,
  "`${TEST_ALL_DIAGNOSTICS_ROOT:-/tmp}/test-all-diagnostics-${RUN_ID}/`",
  "documented run-ID diagnostic path",
);
assertRepresented(
  parityReport,
  "timeout-report.txt",
  "documented timeout diagnostics",
);
assert(
  !/\/tmp\/jest-run-manifest\.json|\/tmp\/jest-results-\*\.json|\/tmp\/test-timeout-report-\*\.txt/.test(
    ciWorkflow,
  ),
  "CI diagnostic upload must not rely on legacy fixed paths",
);

// Run the real harness with bounded stub suites, then verify the exact
// run-specific files covered by CI's upload glob survive harness cleanup.
{
  const fixtureDir = mkdtempSync(join(tmpdir(), "ci-diagnostic-retention-"));
  const binDir = join(fixtureDir, "bin");
  mkdirSync(binDir);
  const pnpmStub = join(binDir, "pnpm");
  writeFileSync(
    pnpmStub,
    [
      "#!/usr/bin/env bash",
      "set -e",
      'if [[ " $* " == *" codegen:ensure "* ]]; then exit 0; fi',
      "output=",
      "expect_output=false",
      'for arg in "$@"; do',
      '  if [[ "$expect_output" == true ]]; then output="$arg"; expect_output=false; continue; fi',
      '  if [[ "$arg" == "--outputFile" ]]; then expect_output=true; elif [[ "$arg" == --outputFile=* ]]; then output="${arg#--outputFile=}"; fi',
      "done",
      '[[ -n "$output" ]] || { echo "fixture could not find output path" >&2; exit 9; }',
      "cat > \"$output\" <<'JSON'",
      JSON.stringify({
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
            testFilePath: "fixture.test.ts",
            testResults: [{ status: "passed", title: "fixture passes" }],
          },
        ],
      }),
      "JSON",
    ].join("\n"),
    { mode: 0o755 },
  );
  try {
    const token = process.env.VALIDATION_STEP_TOKEN || "fixture-sequential-harness-token";
    let harnessSequence = 0;
    const wrapperPointers = [];
    const runHarness = () => new Promise((resolveRun) => {
      const pointer = resolve(fixtureDir, `outer-${++harnessSequence}`);
      wrapperPointers.push(pointer);
      const child = spawn(process.execPath, [
        resolve(root, "scripts/owned-command.mjs"), "120000", "1000",
        "bash", resolve(root, "scripts/test-all.sh"),
      ], {
      cwd: root,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        TEST_ALL_DIAGNOSTICS_ROOT: fixtureDir,
        // Two real supervised harnesses serialize. Allow queueing plus the
        // predecessor's finite cleanup; these are private fixture budgets.
        TEST_ALL_TOTAL_BUDGET_SECONDS: "45",
        TEST_ALL_WATCHDOG_GRACE_SECONDS: "1",
        SERIAL_LOCK_TIMEOUT_MS: "70000",
        SERIAL_LOCK_BUDGET_MS: "50000",
        SERIAL_LOCK_KILL_GRACE_MS: "1000",
        VALIDATION_STEP_TOKEN: token,
        OWNED_COMMAND_STATE_POINTER: pointer,
      },
      });
      let stdout = "", stderr = "";
      child.stdout.on("data", chunk => { stdout += chunk; });
      child.stderr.on("data", chunk => { stderr += chunk; });
      child.once("error", error => { stderr += error.message; });
      child.once("close", (status) => resolveRun({ status, stdout, stderr }));
    });
    // Separate harnesses may overlap under a verified ancestor lock; otherwise
    // they queue on the same canonical resource. Neither shares evidence paths.
    const runs = await Promise.all([runHarness(), runHarness()]);
    for (const run of runs) {
    assert.equal(
      run.status,
      0,
      `bounded test-all fixture failed:\n${run.stdout}\n${run.stderr}`,
    );
    }
    for (const pointer of wrapperPointers) {
      const binding = JSON.parse(readFileSync(`${pointer}.binding.json`, "utf8"));
      assert.equal(binding.token, token, "outer wrapper retains its step token");
      assert.equal(readFileSync(pointer, "utf8"), binding.state);
      const proof = finalizedProof(binding.state, { pid: binding.pid, startTicks: binding.startTicks });
      assert(proof && proof.code === 0, "outer wrapper must finalize after nested lock helpers");
      assert(workerTerminated(binding.pid, binding.startTicks), "outer wrapper supervisor terminated");
      assert(Number.isSafeInteger(JSON.parse(readFileSync(`${pointer}.output.json`, "utf8")).bytes));
    }
    for (const run of runs) {
    assert.doesNotMatch(run.stderr, /EEXIST/);
    }
    const diagnosticsNames = readdirSync(fixtureDir).filter((name) =>
      name.startsWith("test-all-diagnostics-test-all-"),
    );
    assert.equal(diagnosticsNames.length, 2, "concurrent harness namespaces must be isolated");
    const allStates = new Set();
    const allPointers = new Set();
    for (const diagnosticsDirName of diagnosticsNames) {
    const diagnosticsDir = join(fixtureDir, diagnosticsDirName);
    const ownershipDir = readFileSync(join(diagnosticsDir, "ownership-directory"), "utf8").trim();
    const bindings = readdirSync(ownershipDir).filter(name => name.endsWith(".binding.json"));
    assert.equal(bindings.length, 9, "two preflights, three suites, three publishers and report need distinct records");
    for (let sequence = 1; sequence <= 9; sequence++) {
      const pointer = join(ownershipDir, `command-${sequence}`);
      assert(!allPointers.has(pointer), "harnesses reused an ownership namespace");
      allPointers.add(pointer);
      const binding = JSON.parse(readFileSync(`${pointer}.binding.json`, "utf8"));
      assert.equal(binding.token, token, "nested commands must preserve the inherited step token");
      assert.equal(readFileSync(pointer, "utf8"), binding.state);
      assert(!allStates.has(binding.state), "sequential commands reused worker state");
      allStates.add(binding.state);
      const proof = finalizedProof(binding.state, { pid: binding.pid, startTicks: binding.startTicks });
      assert(proof && proof.code === 0, "harness cleanup removed or invalidated nested proof");
      assert(workerTerminated(binding.pid, binding.startTicks), "nested worker is not reaped");
      const output = JSON.parse(readFileSync(`${pointer}.output.json`, "utf8"));
      assert(Number.isSafeInteger(output.bytes) && output.bytes >= 0);
    }
    const manifestPath = join(diagnosticsDir, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    assert.equal(
      diagnosticsDirName,
      `test-all-diagnostics-${manifest[0]?.runId}`,
      "retained directory and manifest must identify the same current run",
    );
    assert.deepEqual(
      manifest.map(({ suite }) => suite),
      suiteDefinitions.map(([name]) => name),
      "retained manifest must cover every current suite",
    );
    for (const entry of manifest) {
      assert.equal(
        entry.jsonPath,
        join(diagnosticsDir, `jest-results-${entry.suite}.json`),
        `${entry.suite}: manifest must point to retained suite evidence`,
      );
      assert.ok(readFileSync(entry.jsonPath, "utf8").length > 0);
    }
    assert.match(
      readFileSync(join(diagnosticsDir, "timeout-report.txt"), "utf8"),
      /RESULT: All suites passed within their budgets/,
      "timeout diagnostics must be saved alongside suite evidence",
    );
    }
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
}

const standardPlusSteps = getTierSteps("standard-plus");
const standaloneSuiteFloor = standardPlusSteps.find(
  ([name]) => name === "api-suite-floor-contract",
);
assert.deepEqual(
  standaloneSuiteFloor,
  ["api-suite-floor-contract", suiteFloorCommand],
  "the API suite-floor command must remain a standalone standard-plus tier member",
);
assertRepresented(
  suiteFloorCoverageRow,
  suiteFloorCommand,
  "standalone API suite-floor coverage",
);
assert(
  /its second execution inside `scripts\/test-all\.sh`\s+is required nested harness coverage, not an additional tier member/.test(
    parityReport,
  ),
  "parity report must distinguish the standalone suite-floor tier member from its nested harness invocation",
);

assertRepresented(
  standardPlusSteps
    .filter(([name, command]) => name === "ci-validation-parity-contract")
    .map(([, command]) => command)
    .join("\n"),
  "node scripts/test/ci-validation-parity-contract.test.mjs",
  "parity contract tier registration",
);
assertRepresented(
  parityReport,
  "| `ci-validation-parity-contract` | canonical portable path → `node scripts/test/ci-validation-parity-contract.test.mjs` | direct contract | inferred |",
  "parity contract documentation",
);

console.log(
  "CI validation parity contract: test harness preflights, suite legs, post-processing, and tier distinction are mapped",
);
