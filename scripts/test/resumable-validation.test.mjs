#!/usr/bin/env node
import "./private-fixture-root.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import files from "../lib/validation-files.cjs";
import { classifyAttempt } from "../validation-reattach.mjs";
import { exerciseValidationAttempts } from "./helpers/validation-attempt-fixtures.mjs";
const root = resolve(".");
const fixture = mkdtempSync(join(tmpdir(), "resumable-files-"));
const fingerprint = "a".repeat(64);
let passed = 0;
function test(name, callback) { callback(); passed++; console.log(`PASS ${name}`); }
function context(name) {
  const directory = join(fixture, name);
  Object.assign(process.env, { VALIDATION_FILE_DIRECTORY: directory,
    VALIDATION_FILE_FINGERPRINT: fingerprint, VALIDATION_FILE_GROUP: "state-group" });
  return directory;
}
function checkpoint(name) {
  const directory = context(name);
  files.record("first.test.mjs", "passed");
  files.record("second.test.mjs", "passed");
  files.complete(["first.test.mjs", "second.test.mjs"], true);
  return directory;
}
try {
  test("complete passed files match the exact normal inventory", () => {
    const directory = checkpoint("complete");
    assert.equal(files.summary(directory, fingerprint).files, 2);
  });
  test("fingerprint changes require a full rerun rather than reuse", () => {
    const directory = checkpoint("changed");
    assert.throws(() => files.summary(directory, "b".repeat(64)), /fingerprint mismatch/);
  });
  test("a corrupt checkpoint cannot provide partial reuse", () => {
    const directory = checkpoint("corrupt");
    const first = readdirSync(directory).find((name) => !name.startsWith("group-"));
    writeFileSync(join(directory, first), "{", { mode: 0o600 });
    assert.throws(() => files.summary(directory, fingerprint));
  });
  test("one incomplete shared-state file invalidates the whole group", () => {
    const directory = context("group");
    files.record("first.test.mjs", "passed");
    files.record("second.test.mjs", "incomplete");
    files.complete(["first.test.mjs", "second.test.mjs"], false);
    assert.throws(() => files.summary(directory, fingerprint), /incomplete shared-state group/);
  });
  test("a missing file prevents a complete coverage claim", () => {
    const directory = context("missing");
    files.record("first.test.mjs", "passed");
    files.complete(["first.test.mjs", "second.test.mjs"], true);
    assert.throws(() => files.summary(directory, fingerprint), /missing or nonpassing file/);
  });
  const ownerState = join(fixture, "owner.json");
  const attempt = { start: { owner: { state: ownerState,
    expected: { pid: 987654321, startTicks: "1" } } } };
  writeFileSync(ownerState, JSON.stringify({ bootId: "current", phase: "running", code: null }), { mode: 0o600 });
  test("a lost supervisor retains uncertainty rather than authorizing reuse", () => {
    assert.equal(classifyAttempt(attempt, "current").action, "existing-exact-ownership-recovery-required");
  });
  test("a host restart always requires recovery and a full rerun", () => {
    assert.equal(classifyAttempt(attempt, "new-boot").action, "recover-exact-ownership-then-full-rerun");
  });
  test("duplicate per-file publication refuses replacement", () => {
    context("duplicate"); files.record("first.test.mjs", "passed");
    assert.throws(() => files.record("first.test.mjs", "passed"), /EEXIST/);
  });
  // Exercise real runner callback shapes, not hand-authored JSON reporter output.
  test("real Jest output records complete per-file results", () => {
    const directory = context("jest");
    const workspaceRequire = createRequire(join(root, "artifacts/parts-id/package.json"));
    const jest = workspaceRequire.resolve("jest/bin/jest");
    const work = join(fixture, "jest-project"); mkdirSync(work);
    writeFileSync(join(work, "probe.test.cjs"), 'test("whole file",()=>expect(2+2).toBe(4));');
    const result = spawnSync(process.execPath, [jest, "--runInBand", "--config", JSON.stringify({
      rootDir: work, testMatch: ["**/probe.test.cjs"], testEnvironment: "node", transform: {},
    })],
    { cwd: work, env: { ...process.env, NODE_OPTIONS:
      `--require=${JSON.stringify(join(root, "scripts/validation-file-bootstrap.cjs"))}` },
      encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(files.summary(directory, fingerprint).files, 1);
  });
  test("real Vitest output records complete per-file results", () => {
    const directory = context("vitest");
    const workspaceRequire = createRequire(join(root, "artifacts/mockup-sandbox/package.json"));
    const bin = join(workspaceRequire.resolve("vitest/package.json"), "..", "vitest.mjs");
    const work = join(fixture, "vitest-project"); mkdirSync(work);
    writeFileSync(join(work, "probe.test.js"), 'test("whole file",()=>expect(2+2).toBe(4));');
    const config = join(work, "vitest.config.mjs");
    writeFileSync(config, 'export default {test:{globals:true,include:["probe.test.js"],environment:"node"}};');
    const result = spawnSync(process.execPath, [bin, "run", "--config", config],
    { cwd: work, env: { ...process.env, NODE_OPTIONS:
      `--require=${JSON.stringify(join(root, "scripts/validation-file-bootstrap.cjs"))}` },
      encoding: "utf8", timeout: 30000 });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(files.summary(directory, fingerprint).files, 1);
  });
  // Existing real guarded-runner fixtures prove passed-file reuse, immutable
  // lineage, changed-input restart rejection, live duplicate resume denial,
  // signal containment, exact finalized lock ownership and diagnostic exclusion.
  for (const key of ["VALIDATION_FILE_DIRECTORY", "VALIDATION_FILE_FINGERPRINT", "VALIDATION_FILE_GROUP"]) delete process.env[key];
  await exerciseValidationAttempts();
  console.log(`Resumable validation: ${passed} file/adapter scenarios plus guarded-runner lifecycle fixtures passed.`);
} finally { rmSync(fixture, { recursive: true, force: true }); }
