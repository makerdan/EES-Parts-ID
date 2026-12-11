#!/usr/bin/env node
/**
 * Regression Guard declaration checker.
 *
 * A guard declaration is intentionally metadata, not an executable test
 * substitute. It records what the task's focused contract test protects.
 * Legacy archive plans remain readable; new/task-scoped declarations are
 * checked strictly when present.
 */
import { lstatSync, readFileSync, realpathSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { admissionId, isReservedPlan } from "./lib/task-admission.mjs";

const TASKS_DIR = resolve(".local/tasks");
const REQUIRED = ["**Covers:**", "**Test location:**", "**What it checks:**"];
const PLACEHOLDER = /\b(?:TBD|TODO)\b|\bFILL(?:\s+|-)?IN\b|<[^>\n]+>|replace this|describe .* here/i;
const args = process.argv.slice(2);
const mode = args.includes("--fix-stub") ? "fix-stub" : args.includes("--stubs-only") ? "stubs-only" : "strict";
const archive = args.includes("--archive");
const allowNoPlan = args.includes("--allow-no-plan");
const planFile = process.env.TASK_PLAN_FILE || null;

const STUB = `
## Regression Guard
**Covers:** <describe the regression contract this task protects>
**Test location:** scripts/test/failure-gate-contract.test.mjs
**What it checks:** <describe the deterministic assertions that should fail if this task regresses>
`;

function sections(content) {
  const result = new Map();
  for (const part of content.split(/(?=^## )/m)) {
    const heading = part.match(/^## ([^\n]+)$/m);
    if (heading) result.set(heading[1].trim(), part.slice(part.indexOf("\n") + 1));
  }
  return result;
}
function guardBody(content) {
  return sections(content).get("Regression Guard") ?? null;
}
function isSelfSatisfying(body) {
  const match = body.match(/^\s*\*\*Self-satisfying\*\*\s+[—-]\s+(.+?)\s*$/m);
  return Boolean(match && match[1].trim() && !PLACEHOLDER.test(match[1]));
}
function isValidNaDeclaration(body) {
  const marker = /^\s*\*\*N\/A\*\*\s*(?:[—:-]\s*)?$/im.test(body);
  const reason = body.match(/^\s*\*\*Why N\/A:\*\*\s*(.*?)\s*$/im)?.[1]?.trim() ?? "";
  return marker && reason.length > 0 && !PLACEHOLDER.test(reason);
}
function hasNaDeclaration(body) {
  return /^\s*\*\*N\/A\*\*/im.test(body) || /^\s*\*\*Why N\/A:\*\*/im.test(body);
}
function collect(dir) {
  let result = [];
  let entries = [];
  try { entries = readdirSync(dir); } catch { return result; }
  for (const entry of entries) {
    const path = join(dir, entry);
    let stats;
    try { stats = lstatSync(path); } catch { continue; }
    if (stats.isSymbolicLink()) continue;
    if (stats.isDirectory()) result = result.concat(collect(path));
    else if (entry.endsWith(".md")) result.push(path);
  }
  return result;
}
function targets() {
  if (archive) return collect(TASKS_DIR);
  if (!planFile) return allowNoPlan ? [] : null;
  const path = resolve(planFile);
  const rel = relative(TASKS_DIR, path);
  if (!rel || rel.startsWith("..") || rel.includes("/..") || !path.endsWith(".md")) return null;
  try {
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) return null;
    const realRel = relative(realpathSync(TASKS_DIR), realpathSync(path));
    if (!realRel || realRel.startsWith("..")) return null;
  } catch { return null; }
  return [path];
}
function issuesFor(path) {
  const body = guardBody(readFileSync(path, "utf8"));
  if (!body) return ["missing ## Regression Guard section"];
  if (isSelfSatisfying(body)) return [];
  if (hasNaDeclaration(body)) {
    return isValidNaDeclaration(body)
      ? []
      : ["Regression Guard N/A declaration requires **N/A** and a non-placeholder **Why N/A:** reason"];
  }
  // A value may continue on later lines, but another normal metadata field is
  // never content for the preceding field (including an otherwise empty one).
  const fields = body.split(/(?=^[ \t]*\*\*(?:Covers:|Test location:|What it checks:)\*\*)/m).map((part) => part.trim());
  return REQUIRED.filter((label) => {
    const field = fields.find((part) => part.startsWith(label));
    return !field?.slice(label.length).trim() || PLACEHOLDER.test(body);
  }).map((label) => `Regression Guard requires non-empty, non-placeholder ${label} metadata`);
}

const files = targets();
if (files === null) {
  console.error("[check-regression-guard] TIER-LOCK VIOLATION: TASK_PLAN_FILE must point to a readable .md file inside .local/tasks");
  process.exit(2);
}
if (files.length === 0) {
  console.log("[check-regression-guard] explicit ad-hoc no-plan mode: no task archive scanned or modified.");
  process.exit(0);
}

let fixed = 0;
const failures = [];
for (const path of files) {
  const original = readFileSync(path, "utf8");
  if (mode === "fix-stub") {
    if (admissionId(original) || isReservedPlan(path)) continue;
    if (!guardBody(original)) {
      writeFileSync(path, original.trimEnd() + "\n" + STUB, "utf8");
      fixed++;
    }
    continue;
  }
  const issues = issuesFor(path);
  if (issues.length) {
    if (mode === "stubs-only") {
      console.warn(`[check-regression-guard] WARN ${path}`);
      issues.forEach((issue) => console.warn(`  • ${issue}`));
    } else failures.push({ path, issues });
  }
}
if (mode === "fix-stub") {
  console.log(`[check-regression-guard] --fix-stub: ${fixed ? `repaired ${fixed} file(s)` : "no changes made"}${archive ? " (explicit archive scope)" : " (task-scoped)"}.`);
  process.exit(0);
}
if (mode === "stubs-only") {
  console.log("[check-regression-guard] --stubs-only: warnings only.");
  process.exit(0);
}
if (failures.length) {
  console.error(`[check-regression-guard] FAILED: ${failures.length} declaration(s) are incomplete.`);
  failures.forEach(({ path, issues }) => {
    console.error(`  ${path}`);
    issues.forEach((issue) => console.error(`    • ${issue}`));
  });
  process.exit(1);
}
console.log(`[check-regression-guard] ${files.length} task-scoped declaration(s) pass.`);