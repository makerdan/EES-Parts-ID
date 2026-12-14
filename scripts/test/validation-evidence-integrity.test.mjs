// Isolated maintenance regressions; also exercised by validation-runtime-contract.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { validateTestResultArtifact } from "../test-result-artifact.mjs";
import { DISTRIBUTION_FILES } from "../publish-failure-gate.mjs";
import { getTierSteps } from "../validation-steps.mjs";

const root = resolve(".");
const temp = mkdtempSync(join(tmpdir(), "validation-evidence-integrity-"));
const run = (script, args = [], cwd = root) =>
  spawnSync(process.execPath, [join(root, script), ...args], {
    cwd, encoding: "utf8", timeout: 30_000,
  });
const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
try {
  for (const reporter of ["jest", "vitest"]) {
    const valid = {
      success: true, numTotalTestSuites: 1, numPassedTestSuites: 1,
      numFailedTestSuites: 0, numPendingTestSuites: 0,
      numTotalTests: 2, numPassedTests: 1, numFailedTests: 0,
      numPendingTests: 1, numTodoTests: 0,
      testResults: [{
        name: "example.test.js", status: "passed",
        assertionResults: [
          { title: "executed", status: "passed", duration: 1 },
          { title: "not executed", status: "pending", duration: null },
        ],
      }],
      ...(reporter === "jest" ? { numRuntimeErrorTestSuites: 0 } : {}),
    };
    assert.equal(validateTestResultArtifact(valid).isPassing, true);
    const failed = structuredClone(valid);
    failed.testResults[0].status = "failed";
    failed.testResults[0].message = "afterAll failed";
    assert.equal(validateTestResultArtifact(failed).ok, false);
    const source = join(temp, `${reporter}-source.json`);
    const destination = join(temp, `${reporter}-result.json`);
    writeFileSync(source, JSON.stringify(failed));
    const publication = run("scripts/publish-test-result.mjs",
      [source, destination, "integrity-run", reporter]);
    assert.equal(publication.status, 1, publication.stderr);
    assert.equal(existsSync(destination), false);

    // Bypass publication to exercise the report's own defensive boundary.
    writeFileSync(destination, JSON.stringify({
      ...failed, validationRunId: "integrity-run", validationSuite: reporter,
    }));
    const manifest = join(temp, `${reporter}-manifest.json`);
    writeFileSync(manifest, JSON.stringify([{
      suite: reporter, runId: "integrity-run", jsonPath: destination,
      startedAtMs: Date.now() - 1000, wallClockMs: 10, budgetMs: 1000, exitCode: 0,
    }]));
    const report = run("scripts/test-timeout-report.mjs",
      [manifest, `--expected-suites=${reporter}`]);
    assert.equal(report.status, 1, report.stdout + report.stderr);
    assert.match(report.stdout + report.stderr, /failed suite status contradicts/);
    failed.numFailedTestSuites = 1;
    failed.numPassedTestSuites = 0;
    failed.success = false;
    assert.equal(validateTestResultArtifact(failed).ok, true);
    assert.equal(validateTestResultArtifact(failed).isPassing, false);
  }

  // Use a disposable source tree, never the workspace archive, for stale checks.
  const fixture = join(temp, "package");
  for (const path of DISTRIBUTION_FILES) {
    mkdirSync(dirname(join(fixture, path)), { recursive: true });
    writeFileSync(join(fixture, path), `fixture ${path}\n`);
  }
  const archive = join(fixture, "artifacts/failure-gate-skill.zip");
  mkdirSync(dirname(archive), { recursive: true });
  writeFileSync(archive, "stale archive");
  const before = digest(archive);
  const check = run("scripts/publish-failure-gate.mjs", ["--check"], fixture);
  assert.equal(check.status, 1);
  assert.match(check.stderr, /Preparation required/);
  assert.equal(digest(archive), before, "check must not repair stale inputs");
  const preparation = run("scripts/publish-failure-gate.mjs", ["--sync"], fixture);
  assert.equal(preparation.status, 0, preparation.stdout + preparation.stderr);
  const prepared = digest(archive);
  assert.equal(run("scripts/publish-failure-gate.mjs", ["--check"], fixture).status, 0);
  assert.equal(digest(archive), prepared, "successful check must preserve input bytes");
  for (const tier of ["standard", "standard-plus", "heavy"]) {
    assert.equal(getTierSteps(tier).find(([name]) =>
      name === "failure-gate-package-sync")[1],
    "node scripts/publish-failure-gate.mjs --check");
  }
  console.log("Validation evidence integrity: suite failures and read-only archive checks passed.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
