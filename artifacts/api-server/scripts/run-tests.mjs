/**
 * Jest wrapper that guards against silent suite-load failures.
 *
 * Problem: when a module-load error (e.g. an ESM-only transitive dep) hits a
 * test file, Jest may mark that suite as "failed to run" but still report 0
 * assertion failures.  A CI script that only checks "0 test failures" would
 * declare a green build while entire suites silently never executed.
 *
 * This script adds a hard floor on the number of suites that must actually
 * run.  If fewer suites ran than expected, it prints a clear error and exits
 * non-zero — even if Jest itself reported success.
 */

import { randomUUID } from "node:crypto";
import { glob } from "node:fs/promises";
import { createRequire } from "node:module";

import { spawnSync } from "child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import pg from "pg";
import { fileURLToPath, pathToFileURL } from "url";

import {
  validateTestResultArtifact,
  withValidationSuiteIdentity,
} from "../../../scripts/test-result-artifact.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const require = createRequire(import.meta.url);
const testConnectionBudget = require("../test-connection-budget.cjs");
const { getJestInvocationLockKey } = require("./jest-invocation-lock.cjs");
const { Client } = pg;

const jestBin = join(ROOT, "node_modules", ".bin", "jest");

/**
 * Auto-compute the suite floor by globbing test files directly on the
 * filesystem instead of spawning "jest --listTests".
 *
 * Using a glob avoids a full Jest startup just to enumerate files, which is
 * noticeable on cold node_modules caches or large projects.  The pattern
 * below intentionally mirrors the testMatch value in jest.config.cjs
 * ("**\/__tests__\/**\/*.test.ts") so the two stay in sync — if testMatch
 * ever changes, update this pattern to match.
 *
 * The floor is set to 85 % of the discovered file count.  This means a single
 * accidentally-excluded file won't trip the guard, but a broad module-load
 * failure (where many suites evaporate) is caught immediately.
 *
 * Raise or lower the percentage here if false positives / false negatives
 * become a problem — no other change is required when test files are added or
 * removed.
 */
const SUITE_FLOOR_RATIO = 0.85;

const RESULTS_FILE = join(ROOT, "jest-results.json");
const CLEANUP_SCRIPT = join(ROOT, "scripts", "cleanup-jest-admin-users.ts");

const TEST_FILTER_FLAGS = new Set([
  "--changedSince",
  "--changedFilesWithAncestor",
  "--findRelatedTests",
  "--lastCommit",
  "--onlyChanged",
  "--runTestsByPath",
  "--selectProjects",
  "--testNamePattern",
  "--testPathPattern",
  "--testPathPatterns",
  "-t",
]);

// These options consume the following argument. Their values are not test
// file patterns, so do not mistake them for focused-run selectors.
const VALUE_FLAGS = new Set([
  "--cacheDirectory",
  "--config",
  "--coverageDirectory",
  "--coverageReporters",
  "--globals",
  "--maxWorkers",
  "--moduleNameMapper",
  "--outputFile",
  "--preset",
  "--projects",
  "--resolver",
  "--roots",
  "--setupFiles",
  "--setupFilesAfterEnv",
  "--testEnvironment",
  "--testMatch",
  "--testPathIgnorePatterns",
  "--transform",
  "--watchPathIgnorePatterns",
]);

/**
 * Return whether Jest was asked to run a focused selection.
 *
 * Positional arguments are test path patterns. Jest's named selection flags
 * are also focused, including test-name selection, because the full-tree
 * suite floor is not meaningful when the caller intentionally narrows the
 * run.
 */
export function hasExplicitTestFilter(args) {
  let consumesValue = false;

  for (const arg of args) {
    if (consumesValue) {
      consumesValue = false;
      continue;
    }

    if (VALUE_FLAGS.has(arg)) {
      consumesValue = true;
      continue;
    }

    if (TEST_FILTER_FLAGS.has(arg) || [...TEST_FILTER_FLAGS].some((flag) => arg.startsWith(`${flag}=`))) {
      return true;
    }

    if (!arg.startsWith("-")) {
      return true;
    }
  }

  return false;
}

export function getSuiteFloor({ discoveredCount, focused }) {
  if (focused) return null;
  return Math.floor(discoveredCount * SUITE_FLOOR_RATIO);
}

export function violatesSuiteFloor({ ran, suiteFloor }) {
  return suiteFloor !== null && ran < suiteFloor;
}

export function getApiJestApplicationName(invocationId) {
  return `api-jest-${invocationId}`.slice(0, 63);
}

export function getApiJestRunPhases({
  focused = false,
  coverage = false,
  explicitWorkerLimit = false,
} = {}) {
  // Keep one combined coverage report, but do not overlap global database
  // cleanup/canonical-state suites with another worker's fixtures.
  if (coverage) {
    return [{ project: null, maxWorkers: 1 }];
  }
  if (focused || explicitWorkerLimit) {
    return [{ project: null, maxWorkers: null }];
  }

  return [
    {
      project: "db-serial",
      maxWorkers: testConnectionBudget.dbSerialMaxWorkers,
    },
    {
      project: "parallel",
      maxWorkers: testConnectionBudget.parallelMaxWorkers,
    },
  ];
}

const MERGED_COUNT_FIELDS = [
  "numTotalTestSuites",
  "numPassedTestSuites",
  "numFailedTestSuites",
  "numPendingTestSuites",
  "numTotalTests",
  "numPassedTests",
  "numFailedTests",
  "numPendingTests",
  "numTodoTests",
];

export function mergeJestResults(results) {
  if (results.length === 0) {
    throw new Error("Cannot merge an empty list of Jest results.");
  }

  const merged = {
    ...results.at(-1),
    testResults: results.flatMap((result) => result.testResults),
    startTime: Math.min(...results.map((result) => result.startTime)),
    success: results.every((result) => result.success),
  };

  for (const field of MERGED_COUNT_FIELDS) {
    merged[field] = results.reduce((total, result) => total + result[field], 0);
  }

  if (results.some((result) => result.numRuntimeErrorTestSuites !== undefined)) {
    merged.numRuntimeErrorTestSuites = results.reduce(
      (total, result) => total + (result.numRuntimeErrorTestSuites ?? 0),
      0,
    );
  }

  const snapshots = results.flatMap((result) =>
    result.snapshot && typeof result.snapshot === "object"
      ? [result.snapshot]
      : [],
  );
  if (snapshots.length > 0) {
    const snapshotFields = new Set(snapshots.flatMap(Object.keys));
    merged.snapshot = Object.fromEntries(
      [...snapshotFields].map((field) => {
        const values = snapshots
          .map((snapshot) => snapshot[field])
          .filter((value) => value !== undefined);
        return [
          field,
          values.every((value) => typeof value === "number")
            ? values.reduce((total, value) => total + value, 0)
            : values.at(-1),
        ];
      }),
    );
  }

  if (results.some((result) => Array.isArray(result.openHandles))) {
    merged.openHandles = results.flatMap((result) => result.openHandles ?? []);
  }

  return merged;
}

export function addApiJestPhase(data, phaseName) {
  return {
    ...data,
    testResults: (data.testResults ?? []).map((suite) => ({
      ...suite,
      apiJestPhase: phaseName,
    })),
  };
}

export function stampApiServerResult(data) {
  return withValidationSuiteIdentity(data, "api-server");
}

export function formatJestFailureDiagnostics(data) {
  const failures = [];
  for (const suite of data?.testResults ?? []) {
    const suiteName = suite.testFilePath ?? suite.name ?? "unknown Jest suite";
    const phaseLabel = suite.apiJestPhase
      ? ` [phase=${suite.apiJestPhase}]`
      : "";
    const failedAssertions = (suite.testResults ?? suite.assertionResults ?? [])
      .filter((test) => test.status === "failed");

    for (const test of failedAssertions) {
      failures.push(
        `FAIL${phaseLabel} ${suiteName}\n` +
        `  Test: ${test.fullName || test.title || "unnamed test"}\n` +
        `  Error:\n${(test.failureMessages ?? []).join("\n") || "Jest marked this test failed without a failure message."}`,
      );
    }

    const executionError = suite.testExecError;
    const executionErrorText = [
      executionError?.message,
      executionError?.stack && executionError.stack !== executionError.message
        ? executionError.stack
        : null,
    ].filter(Boolean).join("\n");
    if (failedAssertions.length === 0 && (suite.failureMessage || executionErrorText)) {
      failures.push(
        `FAIL${phaseLabel} ${suiteName}\n` +
        `  Suite error:\n${suite.failureMessage || executionErrorText}`,
      );
    }
  }

  return failures.length > 0
    ? `\nJest failure diagnostics:\n${failures.join("\n\n")}\n`
    : "";
}

function runCleanup(args, env) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx/esm", CLEANUP_SCRIPT, ...args],
    { stdio: "inherit", cwd: ROOT, env },
  );
  return result.status ?? 1;
}

async function main() {
  // pnpm ≥9 forwards a literal "--" separator into script argv; Jest would
  // treat it and everything after it as test-path patterns (matching nothing).
  // Strip it, and intercept any caller-supplied --outputFile: the guard below
  // must read Jest's JSON from RESULTS_FILE, so we run Jest with RESULTS_FILE
  // and copy the JSON to the caller's requested path afterwards.
  const forwarded = [];
  let callerOutputFile = null;
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--") continue;
    if (arg === "--outputFile") {
      callerOutputFile = args[++index];
      continue;
    }
    if (arg.startsWith("--outputFile=")) {
      callerOutputFile = arg.slice("--outputFile=".length);
      continue;
    }
    if (arg === "--json") continue; // already passed below
    forwarded.push(arg);
  }

  const invocationId = `j${Date.now().toString(36)}-${process.pid}-${randomUUID().replace(/[^a-z0-9]/gi, "").slice(0, 12).toLowerCase()}`;
  const invocationLockClient = new Client({
    connectionString: process.env.DATABASE_URL,
  });
  try {
    await invocationLockClient.connect();
    await invocationLockClient.query(
      "SELECT pg_advisory_lock(hashtextextended($1, 0))",
      [getJestInvocationLockKey(invocationId)],
    );
  } catch (error) {
    await invocationLockClient.end().catch(() => undefined);
    throw new Error(
      `Could not register the API Jest invocation in the test database: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }

  const childEnv = {
    ...process.env,
    JEST_INVOCATION_ID: invocationId,
    PGAPPNAME: getApiJestApplicationName(invocationId),
  };
  const cleanupEnv = {
    ...childEnv,
    ...(process.env.DATABASE_ENV === "test"
      ? { NODE_ENV: "test", JEST_WORKER_ID: "cleanup" }
      : { NODE_ENV: "development" }),
  };

  let exitCode = 1;
  let phaseResultsDir = null;
  try {
    const staleCleanupExitCode = runCleanup(["--stale", "--apply"], cleanupEnv);
    if (staleCleanupExitCode !== 0) {
      console.error("WARNING: stale Jest admin cleanup failed; continuing with the test run.");
    }

    const focused = hasExplicitTestFilter(forwarded);
    const coverage = forwarded.some(
      (arg) => arg === "--coverage" || arg.startsWith("--coverage="),
    );
    const explicitWorkerLimit = forwarded.some(
      (arg) =>
        arg === "--runInBand" ||
        arg === "--maxWorkers" ||
        arg.startsWith("--maxWorkers="),
    );
    if (coverage && forwarded.some(
      (arg) => arg === "--maxWorkers" ||
        arg.startsWith("--maxWorkers=") ||
        /^-w(?:$|=|[0-9])/.test(arg),
    )) {
      throw new Error(
        "API coverage requires one worker; omit --maxWorkers/-w or use --runInBand.",
      );
    }
    const phases = getApiJestRunPhases({
      focused,
      coverage,
      explicitWorkerLimit,
    });
    const splitRun = phases.length > 1;
    if (splitRun) {
      phaseResultsDir = mkdtempSync(join(tmpdir(), "api-jest-phases-"));
    }

    let suiteFloor = null;
    if (focused) {
      console.log("Suite-count guard: focused run detected → full-run floor disabled");
    } else {
      const globbed = await Array.fromAsync(
        glob("**/__tests__/**/*.test.ts", { cwd: ROOT, withFileTypes: false, exclude: ["node_modules/**"] })
      );
      const discoveredCount = globbed.length;
      suiteFloor = getSuiteFloor({ discoveredCount, focused });
      console.log(`Suite-count guard: discovered ${discoveredCount} test files → floor = ${suiteFloor} (${Math.round(SUITE_FLOOR_RATIO * 100)}%)`);
    }

    if (existsSync(RESULTS_FILE)) {
      unlinkSync(RESULTS_FILE);
    }

    const phaseRuns = [];
    for (const phase of phases) {
      const phaseName = phase.project ?? (focused ? "focused" : "single");
      const outputFile = phaseResultsDir
        ? join(phaseResultsDir, `${phase.project}.json`)
        : RESULTS_FILE;
      if (existsSync(outputFile)) unlinkSync(outputFile);

      const jestArgs = ["--json", `--outputFile=${outputFile}`];
      if (phase.project) {
        jestArgs.push("--selectProjects", phase.project);
      }
      if (phase.maxWorkers !== null && !forwarded.includes("--runInBand")) {
        jestArgs.push("--maxWorkers", String(phase.maxWorkers));
      }
      jestArgs.push(...forwarded);

      if (phase.project) {
        console.log(
          `API Jest phase: project=${phase.project}, maxWorkers=${phase.maxWorkers}`,
        );
      } else if (coverage) {
        console.log("API Jest coverage: all projects, one worker");
      }

      const result = spawnSync(jestBin, jestArgs, {
        stdio: "inherit",
        cwd: ROOT,
        env: childEnv,
      });
      phaseRuns.push({
        phaseName,
        outputFile,
        exitCode: result.status ?? 1,
      });
    }

    exitCode = phaseRuns.every((phase) => phase.exitCode === 0) ? 0 : 1;

    if (splitRun) {
      const missingPhases = phaseRuns.filter((phase) => !existsSync(phase.outputFile));
      if (missingPhases.length > 0) {
        console.error(
          `\nERROR: API Jest phase(s) did not write a result artifact: ${missingPhases
            .map(({ phaseName }) => `[phase=${phaseName}]`)
            .join(", ")}`,
        );
        exitCode = 1;
      } else {
        try {
          const phaseResults = phaseRuns.map(({ phaseName, outputFile, exitCode: phaseExit }) => {
            let data;
            try {
              data = JSON.parse(readFileSync(outputFile, "utf8"));
            } catch (error) {
              throw new Error(`phase=${phaseName}: could not parse result JSON — ${error.message}`);
            }
            const validation = validateTestResultArtifact(data);
            if (!validation.ok) {
              throw new Error(`phase=${phaseName}: ${validation.reason}`);
            }
            if (phaseExit === 0 && (validation.hasFailures || data.success === false)) {
              throw new Error(`phase=${phaseName}: child exit status disagrees with result metadata`);
            }
            return addApiJestPhase(data, phaseName);
          });
          const merged = mergeJestResults(phaseResults);
          merged.success = exitCode === 0 && phaseResults.every(
            (data) => data.success !== false,
          );
          if (exitCode === 0 && validateTestResultArtifact(merged).hasFailures) {
            throw new Error("merged result disagrees with child exit status");
          }
          writeFileSync(
            RESULTS_FILE,
            JSON.stringify(merged),
            "utf8",
          );
        } catch (err) {
          console.error(
            `\nERROR: Could not combine API Jest phase results — ${err.message}`,
          );
          exitCode = 1;
        }
      }
    }

    if (!existsSync(RESULTS_FILE)) {
      console.error(
        "\nERROR: Suite-count guard: jest-results.json was not written — Jest may have crashed before producing output."
      );
      exitCode = 1;
    } else {
      let data;
      let validation;
      let exitAfterCopy = false;
      try {
        data = JSON.parse(readFileSync(RESULTS_FILE, "utf8"));
        if (!splitRun && phaseRuns[0]) {
          data = addApiJestPhase(data, phaseRuns[0].phaseName);
        }
        data = stampApiServerResult(data);
        validation = validateTestResultArtifact(data);
        writeFileSync(RESULTS_FILE, JSON.stringify(data), "utf8");
        if (validation.hasFailures || data.success === false) {
          const diagnostics = formatJestFailureDiagnostics(data);
          if (diagnostics) console.error(diagnostics);
        }
      } catch (err) {
        console.error(`\nERROR: Suite-count guard: could not parse jest-results.json — ${err.message}`);
        exitAfterCopy = true;
      } finally {
        try {
          if (callerOutputFile) {
            copyFileSync(RESULTS_FILE, callerOutputFile);
          }
        } catch (err) {
          console.error(`ERROR: could not copy results to ${callerOutputFile} — ${err.message}`);
          exitAfterCopy = true;
        }
        try {
          unlinkSync(RESULTS_FILE);
        } catch {
          // ignore
        }
      }

      if (exitAfterCopy) {
        exitCode = 1;
      } else if (!validation.ok) {
        console.error(`\nERROR: Suite-count guard: invalid jest-results.json — ${validation.reason}`);
        exitCode = 1;
      } else {
        if (exitCode === 0 && (validation.hasFailures || data.success === false)) {
          console.error("\nERROR: Suite-count guard: child exit status disagrees with result metadata.");
          exitCode = 1;
        }
        if (validation.executedTestCount === 0) {
          console.error(
            "\nERROR: Suite-count guard: no tests executed — pending, todo, and skipped tests do not count as a successful run."
          );
          exitCode = 1;
        }

        const { numPassedTestSuites = 0, numFailedTestSuites = 0, numPendingTestSuites = 0, numTotalTestSuites = 0 } = data;
        const ran = numPassedTestSuites + numFailedTestSuites;

        if (violatesSuiteFloor({ ran, suiteFloor })) {
          console.error(`
\x1b[31m╔══════════════════════════════════════════════════════════════╗
║              SUITE-COUNT GUARD FAILED                        ║
╚══════════════════════════════════════════════════════════════╝\x1b[0m
  Expected at least \x1b[33m${suiteFloor}\x1b[0m suites to run.
  Only \x1b[31m${ran}\x1b[0m ran out of \x1b[33m${numTotalTestSuites}\x1b[0m matched.
    passed : ${numPassedTestSuites}
    failed : ${numFailedTestSuites}
    pending: ${numPendingTestSuites}

  This usually means a module-load error (e.g. a new ESM-only
  transitive dependency) silently prevented suites from loading,
  or testMatch no longer finds the expected files.

  Fix the underlying load error, then re-run the tests.
`);
          exitCode = 1;
        }
      }
    }
  } finally {
    try {
      if (phaseResultsDir) {
        rmSync(phaseResultsDir, { recursive: true, force: true });
      }
      const exactCleanupExitCode = runCleanup(
        ["--exact", `--invocation-id=${invocationId}`, "--apply"],
        cleanupEnv,
      );
      if (exactCleanupExitCode !== 0) {
        console.error(
          `ERROR: current-run Jest login cleanup failed (cleanup exit ${exactCleanupExitCode}); preserving the original Jest result.`,
        );
        if (exitCode === 0) exitCode = 1;
      }
    } finally {
      try {
        await invocationLockClient.end();
      } catch (error) {
        console.error(
          `ERROR: could not release the API Jest database lock: ${error instanceof Error ? error.message : "unknown error"}`,
        );
        if (exitCode === 0) exitCode = 1;
      }
    }
  }

  process.exit(exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
