#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runProtectedMapSmoke, runSuite } from "../run-protected-map-smoke.mjs";

const fixtureDirectory = mkdtempSync(join(tmpdir(), "protected-map-timeout-contract-"));
const descendantPidPath = join(fixtureDirectory, "descendant.pid");
const pnpmShimDirectory = join(fixtureDirectory, "bin");
const pnpmShimPath = join(pnpmShimDirectory, "pnpm");
const smokeRunnerPath = fileURLToPath(new URL("../run-protected-map-smoke.mjs", import.meta.url));
const fixtureCode = `
  import { spawn } from "node:child_process";
  import { writeFileSync } from "node:fs";

  const mode = process.argv[1];
  if (mode === "normal") {
    process.exit(0);
  }

  const descendant = spawn(
    process.execPath,
    ["--input-type=module", "-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
    { stdio: "ignore" },
  );
  writeFileSync(process.argv[2], String(descendant.pid));
  process.on("SIGTERM", () => {});
  setInterval(() => {}, 1000);
`;

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

async function waitForExit(pid, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (isRunning(pid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !isRunning(pid);
}

const logs = [];
const errors = [];
try {
  const outcome = await runProtectedMapSmoke({
    suiteFiles: ["normal-suite", "term-resistant-suite"],
    runSuiteImpl: runSuite,
    getRunSuiteOptions: (file) =>
      file === "normal-suite"
        ? {
            command: process.execPath,
            args: ["--input-type=module", "-e", fixtureCode, "normal"],
            timeoutMs: 250,
            terminationGraceMs: 75,
          }
        : {
            command: process.execPath,
            args: ["--input-type=module", "-e", fixtureCode, "hang", descendantPidPath],
            timeoutMs: 150,
            terminationGraceMs: 75,
          },
    log: (message) => logs.push(message),
    error: (message) => errors.push(message),
  });

  assert.equal(outcome.failed, true, "a timed-out suite must fail the smoke result");
  assert.equal(outcome.results.length, 2);
  assert.equal(outcome.results[0].file, "normal-suite");
  assert.equal(outcome.results[0].code, 0, "the normal sibling result must be retained");
  assert.equal(outcome.results[0].timedOut, false);
  assert.equal(outcome.results[1].file, "term-resistant-suite");
  assert.equal(outcome.results[1].code, 124);
  assert.equal(outcome.results[1].timedOut, true);
  assert.deepEqual(logs, ["[protected-map-smoke] PASSED owner=normal-suite"]);
  assert.deepEqual(
    errors.filter((message) => message.includes("FAILED owner=")),
    [
      "[protected-map-smoke] FAILED owner=term-resistant-suite " +
        "reason=timeout timeout=150ms exit=124 signal=SIGKILL",
    ],
    "timeout reporting must name only the timed-out suite",
  );
  assert.match(
    errors.join("\n"),
    /FAILED owner=term-resistant-suite reason=timeout timeout=150ms exit=124/,
    "timeout output must identify the suite that owns the timeout",
  );

  mkdirSync(pnpmShimDirectory);
  writeFileSync(
    pnpmShimPath,
    `#!/usr/bin/env node
const failingSuite = "src/__tests__/ZoneEditorRouteWorkflow.test.tsx";
process.exitCode = process.argv.at(-1) === failingSuite ? 7 : 0;
`,
  );
  chmodSync(pnpmShimPath, 0o755);

  const cliResult = spawnSync(process.execPath, [smokeRunnerPath], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PATH: [pnpmShimDirectory, process.env.PATH].filter(Boolean).join(delimiter),
      PROTECTED_MAP_SUITE_TIMEOUT_MS: "5000",
    },
    encoding: "utf8",
  });
  const cliOutput = `${cliResult.stdout ?? ""}${cliResult.stderr ?? ""}`;
  assert.equal(cliResult.signal, null, `the smoke CLI must exit normally:\n${cliOutput}`);
  assert.equal(cliResult.status, 1, `a failed route must make the smoke CLI exit 1:\n${cliOutput}`);
  assert.deepEqual(
    [...cliOutput.matchAll(/^\[protected-map-smoke\] (PASSED|FAILED) owner=(\S+)/gm)]
      .map(([, status, owner]) => [status, owner])
      .sort((left, right) => left[1].localeCompare(right[1])),
    [
      ["PASSED", "src/__tests__/AnchorCalibrationRoute.test.tsx"],
      ["PASSED", "src/__tests__/WarehouseMapRoute.test.tsx"],
      ["FAILED", "src/__tests__/ZoneEditorRouteWorkflow.test.tsx"],
    ],
    "the CLI must report all route owners and distinguish successful siblings",
  );

  const descendantPid = Number(readFileSync(descendantPidPath, "utf8"));
  assert(Number.isInteger(descendantPid) && descendantPid > 0, "fixture must record its descendant PID");
  assert.equal(
    await waitForExit(descendantPid),
    true,
    "hard-kill escalation must leave no owned descendant running",
  );
} finally {
  rmSync(fixtureDirectory, { recursive: true, force: true });
}

console.log(
  "Protected-map contract: timeout ownership, descendant cleanup, and CLI failure exit passed",
);
