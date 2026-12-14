#!/usr/bin/env node
// Read-only status: never dispatch, recover, prune or rewrite an attempt.
import { readFileSync } from "node:fs";
import { readAttempt } from "./lib/validation-attempts.mjs";
import { finalizedProof, readPrivateJson, workerTerminated } from "./lib/worker-proof.mjs";
export function classifyAttempt(attempt, boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()) {
  const { owner } = attempt.start;
  const state = readPrivateJson(owner.state);
  if (state.bootId !== boot) return { status: "INCOMPLETE", action: "recover-exact-ownership-then-full-rerun" };
  if (!workerTerminated(owner.expected.pid, owner.expected.startTicks)) {
    return { status: "RUNNING", action: "reattach-only" };
  }
  if (!finalizedProof(owner.state, owner.expected)) {
    return { status: "INCOMPLETE", action: "existing-exact-ownership-recovery-required" };
  }
  return { status: attempt.terminal?.status ?? "INCOMPLETE", action: "stopped-check-fingerprint-before-resume" };
}
if (process.argv[1]?.endsWith("/validation-reattach.mjs")) {
  try {
    const attempt = readAttempt(process.argv[2]);
    console.log(JSON.stringify({ id: attempt.start.id, task: attempt.start.task,
      ...classifyAttempt(attempt), fileCounts: attempt.terminal?.fileCounts ?? null }));
  } catch (error) {
    console.error(`INCOMPLETE: ${error.message}; preserve ownership; no dispatch occurred`);
    process.exitCode = 2;
  }
}
