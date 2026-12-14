const COUNT_FIELDS = [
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

const TEST_STATUSES = new Set([
  "passed",
  "failed",
  "pending",
  "todo",
  "skipped",
]);

function isNonNegativeInteger(value) {
  return Number.isInteger(value) && value >= 0;
}

function invalid(reason) {
  return { ok: false, reason, executedTestCount: 0, pendingTestCount: 0 };
}

function safeDiagnosticLabel(value, fallback, maxLength) {
  if (typeof value !== "string") return fallback;
  const label = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!label) return fallback;
  return label.length > maxLength
    ? `${label.slice(0, maxLength - 1)}…`
    : label;
}

function assertionDurationShape(duration) {
  if (duration === null) return "null";
  if (typeof duration === "number") {
    if (!Number.isFinite(duration)) return "number (non-finite)";
    if (duration < 0) return "number (negative)";
    return "number";
  }
  if (Array.isArray(duration)) return "array";
  return typeof duration;
}

function assertionDurationDiagnostic(fileResult, test) {
  const sourcePath = [fileResult.testFilePath, fileResult.name].find(
    (value) => typeof value === "string" && value.trim(),
  );
  const source = safeDiagnosticLabel(
    sourcePath?.split(/[\\/]/).at(-1),
    "unknown suite",
    80,
  );
  const assertion = safeDiagnosticLabel(
    test.fullName || test.title,
    "unnamed assertion",
    120,
  );
  return (
    `assertion duration must be a finite non-negative number when present ` +
    `(source=${source}; assertion=${JSON.stringify(assertion)}; ` +
    `duration-shape=${assertionDurationShape(test.duration)})`
  );
}

export function withValidationSuiteIdentity(data, suite) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("result must be a JSON object");
  }
  if (
    typeof suite !== "string" ||
    suite.length === 0 ||
    suite.trim() !== suite
  ) {
    throw new TypeError("suite identity must be a non-empty trimmed string");
  }
  if (
    Object.hasOwn(data, "validationSuite") &&
    data.validationSuite !== suite
  ) {
    throw new Error(
      `result validationSuite "${String(data.validationSuite)}" does not match publisher suite "${suite}"`,
    );
  }
  return { ...data, validationSuite: suite };
}

/**
 * Validate the stable portion of Jest/Vitest JSON reporter output and count
 * only assertions that actually executed. Pending, todo, and skipped tests
 * are intentionally not evidence that a run exercised the suite.
 */
export function validateTestResultArtifact(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return invalid("result must be a JSON object");
  }

  for (const field of COUNT_FIELDS) {
    if (!isNonNegativeInteger(data[field])) {
      return invalid(`${field} must be a non-negative integer`);
    }
  }

  if (
    data.numRuntimeErrorTestSuites !== undefined &&
    !isNonNegativeInteger(data.numRuntimeErrorTestSuites)
  ) {
    return invalid("numRuntimeErrorTestSuites must be a non-negative integer when present");
  }

  if (!Array.isArray(data.testResults)) {
    return invalid("testResults must be an array");
  }

  if (
    data.numPassedTestSuites +
      data.numFailedTestSuites +
      data.numPendingTestSuites >
    data.numTotalTestSuites
  ) {
    return invalid("suite counts exceed numTotalTestSuites");
  }

  if (
    data.numPassedTests + data.numFailedTests > data.numTotalTests ||
    data.numPendingTests + data.numTodoTests > data.numTotalTests
  ) {
    return invalid("test counts exceed numTotalTests");
  }

  let executedTestCount = 0;
  let pendingTestCount = 0;
  let passedTestCount = 0;
  let failedTestCount = 0;
  let todoTestCount = 0;

  for (const fileResult of data.testResults) {
    if (!fileResult || typeof fileResult !== "object" || Array.isArray(fileResult)) {
      return invalid("each testResults entry must be an object");
    }

    // Hooks can fail a suite after every assertion has passed. Do not let
    // contradictory aggregate counters erase that explicit runner outcome.
    if (
      fileResult.status === "failed" &&
      data.numFailedTestSuites === 0 &&
      (data.numRuntimeErrorTestSuites ?? 0) === 0
    ) {
      return invalid("failed suite status contradicts aggregate suite failure counts");
    }

    const tests = fileResult.testResults ?? fileResult.assertionResults;
    if (!Array.isArray(tests)) {
      return invalid("each testResults entry must contain testResults or assertionResults");
    }

    for (const test of tests) {
      if (
        !test ||
        typeof test !== "object" ||
        Array.isArray(test) ||
        !TEST_STATUSES.has(test.status)
      ) {
        return invalid("each assertion result must have a recognized status");
      }
      if (
        Object.hasOwn(test, "duration") &&
        // Jest leaves duration null when a test body never executed.
        // Do not accept null for executed assertions or count skips as runs.
        !(test.duration === null &&
          ["pending", "todo", "skipped"].includes(test.status)) &&
        (typeof test.duration !== "number" ||
          !Number.isFinite(test.duration) ||
          test.duration < 0)
      ) {
        return invalid(
          assertionDurationDiagnostic(fileResult, test),
        );
      }
      if (test.status === "passed" || test.status === "failed") {
        executedTestCount++;
        if (test.status === "passed") passedTestCount++;
        else failedTestCount++;
      } else {
        pendingTestCount++;
        if (test.status === "todo") todoTestCount++;
      }
    }
  }

  const observedTestCount =
    passedTestCount + failedTestCount + pendingTestCount;
  if (observedTestCount !== data.numTotalTests) {
    return invalid(
      `nested assertion count ${observedTestCount} does not match numTotalTests ${data.numTotalTests}`,
    );
  }
  if (passedTestCount !== data.numPassedTests) {
    return invalid(
      `nested passed assertion count ${passedTestCount} does not match numPassedTests ${data.numPassedTests}`,
    );
  }
  if (failedTestCount !== data.numFailedTests) {
    return invalid(
      `nested failed assertion count ${failedTestCount} does not match numFailedTests ${data.numFailedTests}`,
    );
  }
  if (todoTestCount !== data.numTodoTests) {
    return invalid(
      `nested todo assertion count ${todoTestCount} does not match numTodoTests ${data.numTodoTests}`,
    );
  }
  if (pendingTestCount - todoTestCount !== data.numPendingTests) {
    return invalid(
      `nested pending assertion count ${pendingTestCount - todoTestCount} does not match numPendingTests ${data.numPendingTests}`,
    );
  }

  return {
    ok: true,
    executedTestCount,
    pendingTestCount,
    hasFailures:
      data.numFailedTestSuites > 0 ||
      data.numFailedTests > 0 ||
      (data.numRuntimeErrorTestSuites ?? 0) > 0,
    isPassing:
      data.numFailedTestSuites === 0 &&
      data.numFailedTests === 0 &&
      (data.numRuntimeErrorTestSuites ?? 0) === 0,
  };
}
