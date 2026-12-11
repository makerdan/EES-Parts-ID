#!/usr/bin/env node
/**
 * Select and run the tier declared by a task plan.
 */
import { spawnSync } from "node:child_process";
import { resolveTaskCompletionSelection } from "./lib/tier-lock-check.mjs";
import { admissionId } from "./lib/task-admission.mjs";
import { readFileSync } from "node:fs";
import { assertNoActiveTaskAttempt } from "./lib/validation-attempts.mjs";

const [planFile, ...rest] = process.argv.slice(2);
if (!planFile) {
  console.error("Usage: node scripts/run-locked-tier.mjs <.local/tasks/plan.md>");
  process.exit(2);
}
const plan = resolveTaskCompletionSelection(planFile);
if (!plan.ok) {
  console.error(`[run-locked-tier] TIER-LOCK VIOLATION: ${plan.error}`);
  process.exit(2);
}
console.log(`[run-locked-tier] selected exactly one registered command: ${plan.command}`);
try {
  assertNoActiveTaskAttempt(admissionId(readFileSync(plan.path, "utf8")));
} catch (error) {
  console.error(`[run-locked-tier] duplicate or uncertain prior launch: ${error.message}`);
  process.exit(2);
}
const result = spawnSync("pnpm", ["run", plan.command, ...rest], {
  stdio: "inherit",
  env: { ...process.env, TASK_PLAN_FILE: plan.path },
});
process.exit(result.status ?? 1);