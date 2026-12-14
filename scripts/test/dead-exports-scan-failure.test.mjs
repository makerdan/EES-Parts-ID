#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const fixture = mkdtempSync(join(tmpdir(), "dead-exports-scan-"));
const runner = join(fixture, "scripts/check-dead-exports.mjs");
const executable = join(fixture, "artifacts/api-server/node_modules/.bin/knip");
const calls = join(fixture, "calls.jsonl");
function put(path, content, options) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, options);
}
function child(body) {
  put(executable, `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({
  args: process.argv.slice(2), port: process.env.PORT, base: process.env.BASE_PATH,
}) + "\\n");
${body}
`, { mode: 0o755 });
}
function run(args = []) {
  rmSync(calls, { force: true });
  const result = spawnSync(process.execPath, [runner, ...args], {
    cwd: fixture, encoding: "utf8", timeout: 15_000,
    env: { ...process.env, PORT: "9999", BASE_PATH: "/wrong" },
  });
  assert.ifError(result.error);
  return { ...result, output: `${result.stdout}\n${result.stderr}` };
}
function scanned() {
  return readFileSync(calls, "utf8").trim().split("\n").map(JSON.parse);
}
try {
  mkdirSync(dirname(runner), { recursive: true });
  copyFileSync(join(root, "scripts/check-dead-exports.mjs"), runner);
  put(join(fixture, "pnpm-workspace.yaml"), "packages:\n  - artifacts/*\n  - lib/*\n");
  const workspaces = ["artifacts/api-server", "artifacts/mockup-sandbox", "lib/example"];
  for (const workspace of workspaces) {
    put(join(fixture, workspace, "package.json"), JSON.stringify({
      name: workspace, knip: { entry: ["index.js"] },
    }));
  }
  const diagnostic = "ERROR: Error loading vite.config.ts (PORT environment variable is required but was not provided.)";
  for (const stream of ["stderr", "stdout"]) {
    child(`process.${stream}.write(${JSON.stringify(`\u001b[31m${diagnostic}\u001b[0m\nERROR: Please fix or visit https://knip.dev/reference/known-issues\n`)});`);
    const result = run();
    assert.equal(result.status, 1, "zero-exit configuration failure must fail the aggregate");
    assert.match(result.output, /incomplete Knip configuration analysis/);
    assert.equal(scanned().length, workspaces.length, "failure must not omit later workspaces");
  }
  child('console.error("ERROR: Error loading vite.config.ts (multi-line\\nconfiguration error)");');
  assert.equal(run().status, 1, "multi-line configuration causes must also fail");
  child('console.error("WARNING: benign diagnostic"); console.log(JSON.stringify({ issues: [] }));');
  const valid = run();
  assert.equal(valid.status, 0, "valid evidence and ordinary warnings must pass");
  assert.match(valid.output, /WARNING: benign diagnostic/);
  const invocations = scanned();
  assert.deepEqual(invocations.map(({ args }) => args), workspaces.map((workspace) => [
    "--directory", join(fixture, workspace), "--no-config-hints",
  ]), "every required workspace retains its full native scan arguments");
  assert.deepEqual(invocations.map(({ port, base }) => [port, base]), [
    ["9999", "/wrong"], ["5000", "/__mockup"], ["9999", "/wrong"],
  ], "Canvas context must be supplied without leaking into other workspaces");
  child('console.error("ordinary scan finding"); process.exit(2);');
  assert.equal(run().status, 1, "nonzero child exit must fail");
  assert.equal(scanned().length, workspaces.length);
  child('process.kill(process.pid, "SIGTERM");');
  assert.equal(run().status, 1, "signal-terminated scans must fail");
  rmSync(executable);
  const missing = run();
  assert.equal(missing.status, 1, "missing executable must fail");
  assert.match(missing.output, /Knip executable not found/);
  child("");
  put(executable, "#!/nonexistent/dead-exports-interpreter\n", { mode: 0o755 });
  assert.equal(run().status, 1, "spawn errors must fail even when the executable exists");
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
console.log("Dead-export incomplete-scan fixtures passed");
