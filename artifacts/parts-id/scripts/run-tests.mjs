/**
 * Jest wrapper that guards against silent suite-load failures.
 *
 * Full runs reconcile configured Jest discovery and result-file identities
 * with the expected test inventory. Focused runs retain the existing positive
 * assertion requirement without being compared to the full inventory.
 */

import { execFileSync, spawnSync } from "child_process";
import { createHash, randomUUID } from "crypto";
import {
  copyFileSync,
  existsSync,
  globSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "fs";
import { createRequire } from "module";
import { tmpdir } from "os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import {
  validateTestResultArtifact,
  withValidationSuiteIdentity,
} from "../../../scripts/test-result-artifact.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const REPOSITORY_ROOT = resolve(ROOT, "../..");
const require = createRequire(import.meta.url);
const TARGETED_RETRY_TIMEOUT_MS = 5 * 60 * 1000;
const EXPECTED_TEST_MATCH = [
  "**/__tests__/**/*.test.ts",
  "**/__tests__/**/*.test.tsx",
];

/**
 * Full runs reconcile Jest's configured selection with the expected inventory.
 * The former fixed suite threshold is replaced by exact per-file comparison.
 */
function getExpectedTestFiles() {
  const jestConfig = require(join(ROOT, "jest.config.js"));
  const configuredTestMatch = jestConfig.testMatch;
  if (
    !Array.isArray(configuredTestMatch) ||
    configuredTestMatch.length !== EXPECTED_TEST_MATCH.length ||
    EXPECTED_TEST_MATCH.some((pattern) => !configuredTestMatch.includes(pattern))
  ) {
    throw new Error(
      "Parts ID Jest testMatch changed; update the full-run inventory contract and its tests.",
    );
  }

  const configuredIgnores = jestConfig.testPathIgnorePatterns ?? [];
  const rootPattern = ROOT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ignoreMatchers = configuredIgnores.map(
    (pattern) => new RegExp(pattern.replaceAll("<rootDir>", rootPattern)),
  );
  const expected = new Set();
  for (const pattern of EXPECTED_TEST_MATCH) {
    for (const file of globSync(pattern, { cwd: ROOT })) {
      const absolutePath = resolve(ROOT, file);
      const relativePath = relative(ROOT, absolutePath);
      if (relativePath.split(sep).includes("node_modules")) continue;
      if (ignoreMatchers.some((matcher) => matcher.test(absolutePath))) continue;
      expected.add(absolutePath);
    }
  }
  return expected;
}

function normalizeFileList(paths) {
  const invalidCount = paths.filter(
    (file) => typeof file !== "string" || file.trim().length === 0,
  ).length;
  if (invalidCount > 0) {
    throw new Error(`${invalidCount} Jest test result entry(s) have no file path.`);
  }
  return paths.map((file) => resolve(ROOT, file));
}

function reportFileSetMismatch(label, expected, actualPaths) {
  const actual = new Set(actualPaths);
  const duplicates = actualPaths.filter(
    (file, index) => actualPaths.indexOf(file) !== index,
  );
  const missing = [...expected].filter((file) => !actual.has(file));
  const unexpected = [...actual].filter((file) => !expected.has(file));
  if (missing.length === 0 && unexpected.length === 0 && duplicates.length === 0) {
    return true;
  }

  const summarize = (files) => files
    .slice(0, 10)
    .map((file) => (file ? relative(ROOT, file) : "<missing path>"))
    .join(", ");
  console.error(
    `\nERROR: Parts ID full-run inventory guard: ${label} does not match Jest's expected files.` +
      `\n  expected: ${expected.size}; observed: ${actualPaths.length}` +
      (missing.length ? `\n  missing: ${summarize(missing)}` : "") +
      (unexpected.length ? `\n  unexpected: ${summarize(unexpected)}` : "") +
      (duplicates.length ? `\n  duplicate results: ${summarize(duplicates)}` : ""),
  );
  return false;
}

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
    if (
      TEST_FILTER_FLAGS.has(arg) ||
      [...TEST_FILTER_FLAGS].some((flag) => arg.startsWith(`${flag}=`))
    ) {
      return true;
    }
    if (!arg.startsWith("-")) {
      return true;
    }
  }

  return false;
}

/**
 * Accept only an exact in-repository test file and exact Jest full name.
 * This is a diagnostic selector, not a shell command or tier-completion path.
 */
export function parsePartsIdRetrySelection(args, root = ROOT) {
  if (
    !args.some(
      (arg) => arg === "--retry-test-file" || arg === "--retry-test-name",
    )
  ) {
    return null;
  }
  const options = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag !== "--retry-test-file" && flag !== "--retry-test-name") {
      throw new Error(`unsupported targeted retry argument: ${flag}`);
    }
    if (options.has(flag)) {
      throw new Error(`targeted retry argument may appear only once: ${flag}`);
    }
    const value = args[index + 1];
    if (typeof value !== "string" || value.length === 0 || value.startsWith("--")) {
      throw new Error(`targeted retry argument requires a value: ${flag}`);
    }
    options.set(flag, value);
    index += 1;
  }

  if (options.size === 0) return null;
  if (!options.has("--retry-test-file") || !options.has("--retry-test-name")) {
    throw new Error("targeted retry requires both --retry-test-file and --retry-test-name");
  }

  const requestedPath = options.get("--retry-test-file");
  const testName = options.get("--retry-test-name");
  if (
    isAbsolute(requestedPath) ||
    requestedPath.includes("\\") ||
    testName.trim() !== testName ||
    testName.length === 0 ||
    testName.length > 500
  ) {
    throw new Error("targeted retry file/name is not a valid relative test selection");
  }

  const rootReal = realpathSync(root);
  const absoluteFile = realpathSync(resolve(rootReal, requestedPath));
  const relativeFile = relative(rootReal, absoluteFile);
  const testSegments = relativeFile.split(sep);
  if (
    relativeFile.startsWith(`..${sep}`) ||
    relativeFile === ".." ||
    isAbsolute(relativeFile) ||
    !testSegments.includes("__tests__") ||
    !/\.test\.tsx?$/.test(relativeFile) ||
    !lstatSync(absoluteFile).isFile()
  ) {
    throw new Error("targeted retry file must be an existing Parts ID __tests__/*.test.ts[x] file");
  }

  return {
    file: relativeFile.split(sep).join("/"),
    absoluteFile,
    fullName: testName,
  };
}

export function verifyPartsIdRetryResult(data, selection) {
  if (!Array.isArray(data?.testResults)) {
    return { ok: false, reason: "targeted retry result has no testResults array" };
  }
  let resultFiles;
  try {
    resultFiles = normalizeFileList(data.testResults.map(
      ({ testFilePath, name }) => testFilePath ?? name,
    ));
  } catch (error) {
    return { ok: false, reason: `targeted retry result has invalid file identity: ${error.message}` };
  }
  if (
    resultFiles.length !== 1 ||
    resultFiles[0] !== selection.absoluteFile
  ) {
    return { ok: false, reason: "targeted retry result did not contain exactly the selected test file" };
  }

  const assertions = data.testResults.flatMap(
    (fileResult) => fileResult.testResults ?? fileResult.assertionResults ?? [],
  );
  const executed = assertions.filter(
    ({ status }) => status === "passed" || status === "failed",
  );
  if (
    executed.length !== 1 ||
    executed[0]?.fullName !== selection.fullName
  ) {
    return {
      ok: false,
      reason: "targeted retry did not execute exactly one assertion with the selected full name",
      executedAssertions: executed.length,
    };
  }
  return {
    ok: true,
    executedAssertions: 1,
    assertionStatus: executed[0].status,
  };
}

/**
 * Fingerprint committed, tracked-working-tree and untracked source inputs.
 * Ignored/generated output is excluded by Git's normal source boundary.
 */
export function computePartsIdSourceFingerprint(repositoryRoot = REPOSITORY_ROOT) {
  const gitOptions = {
    cwd: repositoryRoot,
    timeout: 10_000,
    maxBuffer: 64 * 1024 * 1024,
  };
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    ...gitOptions,
    encoding: "utf8",
  }).trim();
  const trackedDiff = execFileSync("git", ["diff", "--binary", "HEAD", "--"], {
    ...gitOptions,
  });
  const untrackedBytes = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "-z"],
    gitOptions,
  );
  const untrackedPaths = untrackedBytes.toString("utf8").split("\0").filter(Boolean);
  if (untrackedPaths.length > 4096) {
    throw new Error("source fingerprint refused more than 4096 untracked files");
  }

  const untrackedHash = createHash("sha256");
  let untrackedSize = 0;
  for (const file of untrackedPaths.sort()) {
    const absolute = resolve(repositoryRoot, file);
    const local = relative(repositoryRoot, absolute);
    if (local.startsWith(`..${sep}`) || local === ".." || isAbsolute(local)) {
      throw new Error("source fingerprint found an untracked path outside the workspace");
    }
    const stat = lstatSync(absolute);
    untrackedHash.update(file).update("\0");
    if (stat.isSymbolicLink()) {
      untrackedHash.update("link\0").update(readlinkSync(absolute));
    } else if (stat.isFile()) {
      untrackedSize += stat.size;
      if (untrackedSize > 64 * 1024 * 1024) {
        throw new Error("source fingerprint refused more than 64 MiB of untracked files");
      }
      untrackedHash.update("file\0").update(readFileSync(absolute));
    } else {
      throw new Error("source fingerprint found an unsupported untracked filesystem entry");
    }
    untrackedHash.update("\0");
  }

  const fingerprint = createHash("sha256")
    .update(commit)
    .update("\0")
    .update(trackedDiff)
    .update("\0")
    .update(untrackedHash.digest())
    .digest("hex");
  return { commit, sha256: fingerprint };
}

export function normalizeForwardedArgs(args) {
  const forwarded = [];
  let callerOutputFile = null;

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
    if (arg === "--json") continue;
    forwarded.push(arg);
  }

  return { callerOutputFile, forwarded };
}

export function stampPartsIdResult(data) {
  return withValidationSuiteIdentity(data, "parts-id");
}

function main() {
  const resultsDir = mkdtempSync(join(tmpdir(), "parts-id-jest-results-"));
  const resultsFile = join(resultsDir, "jest-results.json");
  let retryAttempt = null;

  try {
    const jestBin = join(ROOT, "node_modules", ".bin", "jest");
    // pnpm ≥9 may forward a literal "--" separator into script argv; Jest would
    // treat it and everything after it as test-path patterns (matching nothing).
    // Normalize both pnpm invocation forms before detecting focused selectors.
    const { callerOutputFile, forwarded } = normalizeForwardedArgs(
      process.argv.slice(2),
    );
    let retrySelection;
    try {
      retrySelection = parsePartsIdRetrySelection(forwarded);
    } catch (error) {
      console.error(`\nERROR: Parts ID targeted retry selection: ${error.message}`);
      process.exitCode = 2;
      return;
    }
    if (retrySelection) {
      const heldResources = new Set(
        (process.env.SERIAL_LOCK_HELD_RESOURCES ?? "")
          .split(",")
          .filter(Boolean),
      );
      if (
        !heldResources.has("validation") ||
        !heldResources.has("shared-test-results") ||
        !process.env.OWNED_WORKER_LEASE
      ) {
        console.error(
          "\nERROR: Parts ID targeted retry requires the owned validation and shared-test-results locks.",
        );
        process.exitCode = 2;
        return;
      }
      if (callerOutputFile) {
        console.error(
          "\nERROR: targeted retry writes its attempt evidence to the validation log; --outputFile is not supported.",
        );
        process.exitCode = 2;
        return;
      }
      let source;
      try {
        source = computePartsIdSourceFingerprint();
      } catch (error) {
        console.error(
          `\nERROR: Parts ID targeted retry could not bind its source: ${error.message}`,
        );
        process.exitCode = 2;
        return;
      }
      retryAttempt = {
        attemptId: randomUUID(),
        mode: "diagnostic-only",
        step: "test",
        taskId: process.env.TASK_LOCAL_ID ?? null,
        planRevision: process.env.TASK_PLAN_REVISION ?? null,
        selection: {
          file: retrySelection.file,
          fullName: retrySelection.fullName,
        },
        sourceStart: source,
        environment: {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          nodeEnv: process.env.NODE_ENV ?? null,
          databaseEnv: process.env.DATABASE_ENV ?? null,
        },
        result: "incomplete",
      };
      console.log(`[parts-id-retry] ${JSON.stringify({
        ...retryAttempt,
        event: "started",
      })}`);
    }
    const focused = Boolean(retrySelection) || hasExplicitTestFilter(forwarded);
    const jestSelection = retrySelection
      ? [
          "--runTestsByPath",
          retrySelection.file,
          "--testNamePattern",
          `^${retrySelection.fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          "--runInBand",
        ]
      : forwarded;
    let expectedTestFiles;

    if (!focused) {
      try {
        expectedTestFiles = getExpectedTestFiles();
      } catch (error) {
        console.error(
          `\nERROR: Parts ID full-run inventory guard: ${error.message}`,
        );
        process.exitCode = 1;
        return;
      }

      const discovery = spawnSync(
        jestBin,
        ["--listTests", ...forwarded],
        { encoding: "utf8", cwd: ROOT },
      );
      if (discovery.error || discovery.status !== 0) {
        console.error(
          "\nERROR: Parts ID full-run inventory guard: Jest test discovery failed.",
        );
        if (discovery.stderr) process.stderr.write(discovery.stderr);
        process.exitCode = 1;
        return;
      }
      const discoveredFiles = normalizeFileList(
        (discovery.stdout ?? "").split(/\r?\n/).filter(Boolean),
      );
      if (
        !reportFileSetMismatch(
          "Jest discovery",
          expectedTestFiles,
          discoveredFiles,
        )
      ) {
        process.exitCode = 1;
        return;
      }
    }

    const result = spawnSync(
      jestBin,
      // Two workers overlap independent test-file transforms without launching
      // Jest's default host-sized pool. Keep the full file selection unchanged.
      // --forceExit: the full suite passes but leaves open handles (timers/RN
      // mocks) that keep the process alive until an outer timeout kills it. The
      // JSON results file is written before exit, so the guard below still runs.
      [
        ...(retrySelection ? [] : ["--maxWorkers=2"]),
        "--forceExit",
        "--json",
        `--outputFile=${resultsFile}`,
        ...jestSelection,
      ],
      {
        stdio: "inherit",
        cwd: ROOT,
        ...(retrySelection
          ? { timeout: TARGETED_RETRY_TIMEOUT_MS, killSignal: "SIGTERM" }
          : {}),
      },
    );

    let exitCode = result.status ?? 1;
    if (retryAttempt) {
      retryAttempt.child = {
        status: result.status ?? null,
        signal: result.signal ?? null,
        timedOut: result.error?.code === "ETIMEDOUT",
      };
      if (result.error) {
        console.error(
          `\nERROR: Parts ID targeted retry child failed: ${result.error.message}`,
        );
      }
    }

    if (!existsSync(resultsFile)) {
      console.error(
        "\nERROR: Suite-count guard: jest-results.json was not written — Jest may have crashed before producing output.",
      );
      process.exitCode = 1;
      return;
    }

    let data;
    let validation;
    let exitAfterCopy = false;
    try {
      data = JSON.parse(readFileSync(resultsFile, "utf8"));
      data = stampPartsIdResult(data);
      validation = validateTestResultArtifact(data);
      if (retryAttempt) {
        const selectedResult = verifyPartsIdRetryResult(data, retrySelection);
        retryAttempt.assertion = selectedResult;
        if (!selectedResult.ok) {
          console.error(
            `\nERROR: Parts ID targeted retry selection mismatch — ${selectedResult.reason}.`,
          );
          data.success = false;
          exitCode = 1;
        }
        retryAttempt.executedAssertions = validation.executedTestCount;
        if (!validation.ok || validation.executedTestCount !== 1) {
          data.success = false;
          exitCode = 1;
        }
      }
      if (validation.ok && !focused) {
        let resultsMatch = false;
        try {
          resultsMatch = reportFileSetMismatch(
            "Jest results",
            expectedTestFiles,
            normalizeFileList(
              data.testResults.map(
                ({ testFilePath, name }) => testFilePath ?? name,
              ),
            ),
          );
        } catch (error) {
          console.error(
            `\nERROR: Parts ID full-run inventory guard: invalid Jest result file identity — ${error.message}`,
          );
        }
        if (!resultsMatch) {
          data.success = false;
          exitCode = 1;
        }
      }
      // Store the guard result before publishing the caller's copy.
      if (retryAttempt) data.partsIdAttempt = retryAttempt;
      writeFileSync(resultsFile, JSON.stringify(data), "utf8");
    } catch (err) {
      console.error(
        `\nERROR: Suite-count guard: could not parse jest-results.json — ${err.message}`,
      );
      exitAfterCopy = true;
    } finally {
      try {
        if (callerOutputFile) {
          copyFileSync(resultsFile, callerOutputFile);
        }
      } catch (err) {
        console.error(
          `ERROR: could not copy results to ${callerOutputFile} — ${err.message}`,
        );
        exitAfterCopy = true;
      }
    }

    if (exitAfterCopy) {
      process.exitCode = 1;
      return;
    }

    if (!validation.ok) {
      console.error(
        `\nERROR: Suite-count guard: invalid jest-results.json — ${validation.reason}`,
      );
      process.exitCode = 1;
      return;
    }

    if (exitCode === 0 && (validation.hasFailures || data.success === false)) {
      console.error(
        "\nERROR: Suite-count guard: child exit status disagrees with result metadata.",
      );
      exitCode = 1;
    }
    if (validation.executedTestCount === 0) {
      console.error(
        "\nERROR: Suite-count guard: no tests executed — pending, todo, and skipped tests do not count as a successful run.",
      );
      exitCode = 1;
    }

    process.exitCode = exitCode;
  } finally {
    if (retryAttempt) {
      try {
        retryAttempt.sourceEnd = computePartsIdSourceFingerprint();
        if (retryAttempt.sourceEnd.sha256 !== retryAttempt.sourceStart.sha256) {
          retryAttempt.result = "failed-source-changed-during-run";
          console.error(
            "\nERROR: Parts ID targeted retry source changed while the test was running.",
          );
          process.exitCode = 1;
        } else {
          retryAttempt.result = process.exitCode === 0 ? "passed" : "failed";
        }
      } catch (error) {
        retryAttempt.result = "failed-source-unavailable";
        retryAttempt.sourceEndError = error.message;
        process.exitCode = 1;
      }
      retryAttempt.finishedAt = new Date().toISOString();
      console.log(`[parts-id-retry] ${JSON.stringify({
        ...retryAttempt,
        event: "finished",
      })}`);
    }
    rmSync(resultsDir, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
