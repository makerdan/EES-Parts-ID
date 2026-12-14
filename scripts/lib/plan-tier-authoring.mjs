#!/usr/bin/env node
/**
 * Authoring-time tier check for task plans (entrypoint: scripts/check-plan-tier.sh).
 *
 * Parsing parity: plans with a detailed `## Validation` section are resolved by
 * the canonical parser in tier-lock-check.mjs, so contradictory or duplicate
 * declarations fail here exactly as they fail before sealed dispatch. Plans in
 * the historical tier-only form (no Validation heading and no **Command:** line)
 * are handled explicitly; any other Validation-like heading is a malformed
 * modern plan, not a historical one. CRLF and LF are equivalent.
 *
 * Scope advice: schema-operation terms hard-fail a low tier only when they
 * appear in active, unnegated scope text. Mentions confined to excluded
 * sections (Out of scope, Non-goals, Pre-existing failures, Regression Guard),
 * fenced code or block quotes, or negated lines produce an actionable warning
 * instead. This tool advises authoring; it never relaxes sealed tier binding.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePlanTier, SHORT_TIERS } from "./tier-lock-check.mjs";

export const HARD_FAIL_KEYWORDS = /migration|migrate|drizzle/gi;
export const HARD_FAIL_PATH_PATTERNS = ["lib/db/drizzle/", "lib/db/migrations/", ".sql"];
export const SOFT_WARN_KEYWORDS = /schema|auth|route|contract|security|push/gi;
const UNDER_TIERS = new Set(["fast", "standard"]);
const EXCLUDED_SECTION =
  /^(out[ -]of[ -]scope|not in scope|non[ -]goals?|exclusions?|excluded|pre-existing failures to ignore|regression guard)\b/i;
const NEGATION = /\b(no|not|without|never|none|nor|avoid|excluding|excludes?|excluded)\b|n't\b/i;
const LEGACY_HEADING = /^## Validation tier[ \t]*$/;
const EXACT_VALIDATION_HEADING = /^## Validation[ \t]*$/m;
const VALIDATION_LIKE_HEADING = /^#{1,6}[ \t]*Validation\b/im;
const COMMAND_LINE = /^\*\*Command:\*\*/m;

const HELP = [
  "Guidelines (choose the lightest sufficient registered command):",
  "  fast          — report-only audits, docs, config, or non-behavioral changes covered by static checks",
  "  standard      — most behavior, feature, and test changes",
  "  standard-plus — schema, auth/security, or API contract/route changes",
  "  heavy         — standard-plus + protected-map-concurrency; when relevant or explicitly requiring full-tier verification",
  "  Migration/Drizzle/SQL schema work must not fall below standard-plus.",
];

/** Legacy `## Validation tier` declarations with the canonical whitespace rules. */
export function legacyDeclarations(text) {
  const lines = text.split("\n");
  const found = [];
  lines.forEach((line, index) => {
    if (!LEGACY_HEADING.test(line)) return;
    let value = "";
    for (let next = index + 1; next < lines.length; next++) {
      if (lines[next].trim() !== "") {
        value = lines[next].trim();
        break;
      }
    }
    found.push({ line: index + 1, value });
  });
  return found;
}

/**
 * Resolve the declared tier with canonical parity.
 * Returns { ok, tier, form } or { ok:false, kind, message }.
 */
export function resolveAuthoringTier(content) {
  const text = content.replace(/\r\n/g, "\n");
  const declarations = legacyDeclarations(text);
  const modern = EXACT_VALIDATION_HEADING.test(text);
  const modernMarkers = VALIDATION_LIKE_HEADING.test(
    text.split("\n").filter((line) => !LEGACY_HEADING.test(line)).join("\n"),
  ) || COMMAND_LINE.test(text);

  if (declarations.length === 0) return { ok: false, kind: "missing" };
  if (declarations.length > 1) {
    return {
      ok: false,
      kind: "duplicate",
      message: `plan has ${declarations.length} '## Validation tier' declarations (lines ${declarations.map((d) => d.line).join(", ")}); exactly one is allowed`,
    };
  }
  const [{ value }] = declarations;
  if (value === "") return { ok: false, kind: "empty" };
  if (!SHORT_TIERS.includes(value)) return { ok: false, kind: "invalid", value };

  if (modern) {
    const parsed = parsePlanTier(content);
    if (!parsed.ok) return { ok: false, kind: "canonical", message: parsed.error };
    return { ok: true, tier: parsed.tier, form: "detailed" };
  }
  if (modernMarkers) {
    return {
      ok: false,
      kind: "malformed-modern",
      message:
        "plan has a Validation-like heading or **Command:** line but no exact '## Validation' section; " +
        "only plans with neither are accepted as the historical tier-only form",
    };
  }
  return { ok: true, tier: value, form: "legacy" };
}

/** Classify every line as active scope or excluded/quoted text. */
export function classifyLines(content) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const result = [];
  let fence = null;
  let excludedLevel = null;
  let excludedName = "";
  for (const [index, line] of lines.entries()) {
    const fenceMatch = line.match(/^\s*(```|~~~)/);
    if (fence) {
      result.push({ line: index + 1, text: line, region: "fenced code" });
      if (fenceMatch && fenceMatch[1] === fence) fence = null;
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      result.push({ line: index + 1, text: line, region: "fenced code" });
      continue;
    }
    const heading = line.match(/^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/);
    if (heading) {
      const level = heading[1].length;
      if (excludedLevel !== null && level <= excludedLevel) excludedLevel = null;
      const name = heading[2].replace(/[*_`]/g, "").trim();
      if (excludedLevel === null && EXCLUDED_SECTION.test(name)) {
        excludedLevel = level;
        excludedName = name;
      }
      result.push({
        line: index + 1,
        text: line,
        region: excludedLevel !== null ? `section "${excludedName}"` : "scope",
      });
      continue;
    }
    if (excludedLevel !== null) {
      result.push({ line: index + 1, text: line, region: `section "${excludedName}"` });
      continue;
    }
    // Bold labels such as **Out of scope:** behave like a one-paragraph section.
    if (/^\s*[-*]?\s*\*\*(out[ -]of[ -]scope|not in scope|non[ -]goals?|exclusions?)\b[^*]*\*\*/i.test(line)) {
      result.push({ line: index + 1, text: line, region: "excluded label" });
      continue;
    }
    if (/^\s*>/.test(line)) {
      result.push({ line: index + 1, text: line, region: "block quote" });
      continue;
    }
    result.push({ line: index + 1, text: line, region: "scope" });
  }
  return result;
}

/**
 * Split prose into clauses at sentence and contrast boundaries. Commas are not
 * boundaries, so one negation can govern an enumerated list; dots inside
 * paths and extensions (".sql") are kept.
 */
export function splitClauses(text) {
  return text.split(/[;!?]|\.(?=\s|$)|\s(?:but|however|whereas|although)\s|\s[—–]\s/i);
}

const NEGATOR = /\b(?:no|not|without|never|nor|excluding|excludes?|excluded|avoid(?:ing)?)\b|n't\b/gi;
// "and add a migration" starts a new, unnegated operation.
const NEGATION_RESET = /\b(?:and|then|also|plus)\s+(?:add|create|write|run|apply|edit|update|change|generate|push|modify|introduce|implement|ship)\b/i;
// "do not skip the migration" keeps the migration in scope.
const DOUBLE_NEGATION = /\b(?:skip|skipping|omit|omitting|forget|neglect)\b/i;
// "migrations are not required" / "drizzle changes are out of scope".
const NEGATED_PREDICATE =
  /^[^.]*?\b(?:(?:is|are|was|were|be)\s+not|isn't|aren't|wasn't|weren't)\s+(?:required|needed|necessary|included|in scope|part of|planned|expected|changed|touched|affected)\b|^[^.]*?\b(?:is|are|was|were|be|remains?|stays?)\s+(?:out of scope|excluded|unnecessary|unchanged|untouched)\b/i;

/** Every hard-fail keyword and path-pattern occurrence in a clause. */
function termOccurrences(clause) {
  const terms = keywordHits(clause, HARD_FAIL_KEYWORDS).map((k) => ({
    kind: "keyword", word: k.word, start: k.index, end: k.index + k.word.length,
  }));
  for (const pattern of HARD_FAIL_PATH_PATTERNS) {
    for (let at = clause.indexOf(pattern); at !== -1; at = clause.indexOf(pattern, at + 1)) {
      terms.push({ kind: "path", word: pattern, start: at, end: at + pattern.length });
    }
  }
  return terms;
}

/**
 * A mention is negated when a preceding negator in the same clause governs it
 * (not reset by a new operation or cancelled by "skip"/"omit"), or when the
 * clause predicates it as not required / out of scope. Negative modifiers that
 * follow the operation ("add a migration without changing rows", "enforcing
 * NOT NULL") do not negate it.
 */
export function isNegated(clause, start, end) {
  const before = clause.slice(0, start);
  const negators = [...before.matchAll(NEGATOR)];
  if (negators.length > 0) {
    const last = negators[negators.length - 1];
    const between = before.slice(last.index + last[0].length);
    if (!NEGATION_RESET.test(between) && !DOUBLE_NEGATION.test(between)) return true;
  }
  return NEGATED_PREDICATE.test(clause.slice(end));
}

function keywordHits(text, pattern) {
  return [...text.matchAll(new RegExp(pattern.source, "gi"))].map((m) => ({ word: m[0].toLowerCase(), index: m.index }));
}

/** Schema-term findings split into active (hard) and advisory (excluded, quoted or negated). */
export function assessScope(content) {
  const active = { keywords: new Set(), paths: new Set() };
  const advisory = [];
  const soft = new Set();
  for (const entry of classifyLines(content)) {
    const keywords = keywordHits(entry.text, HARD_FAIL_KEYWORDS);
    const paths = HARD_FAIL_PATH_PATTERNS.filter((p) => entry.text.includes(p));
    if (entry.region === "scope") {
      for (const hit of keywordHits(entry.text, SOFT_WARN_KEYWORDS)) soft.add(hit.word);
    }
    if (keywords.length === 0 && paths.length === 0) continue;
    if (entry.region !== "scope") {
      advisory.push({ line: entry.line, region: entry.region, terms: [...keywords.map((k) => k.word), ...paths] });
      continue;
    }
    // Negation is judged per schema mention within its clause (see isNegated).
    const negated = [];
    for (const clause of splitClauses(entry.text)) {
      for (const term of termOccurrences(clause)) {
        if (isNegated(clause, term.start, term.end)) {
          negated.push(term.word);
        } else if (term.kind === "keyword") {
          active.keywords.add(term.word);
        } else {
          active.paths.add(term.word);
        }
      }
    }
    if (negated.length > 0) advisory.push({ line: entry.line, region: "negated mention", terms: negated });
  }
  return {
    activeKeywords: [...active.keywords].sort(),
    activePaths: HARD_FAIL_PATH_PATTERNS.filter((p) => active.paths.has(p)),
    advisory,
    soft: [...soft].sort(),
  };
}

export function checkPlanFile(planFile) {
  const out = [];
  const say = (...lines) => out.push(...lines);
  if (!existsSync(planFile)) return { status: 1, output: [`ERROR: Plan file not found: ${planFile}`] };
  const content = readFileSync(planFile, "utf8");
  const resolved = resolveAuthoringTier(content);
  if (!resolved.ok) {
    switch (resolved.kind) {
      case "missing":
        say("", "ERROR: Plan file is missing a '## Validation tier' section.", "", `File: ${planFile}`, "",
          "Add a section like:", "", "  ## Validation tier", "  standard", "",
          "Valid tier names: fast, standard, standard-plus, heavy", "", ...HELP, "");
        break;
      case "empty":
        say("", "ERROR: '## Validation tier' section is present but has no value.", "", `File: ${planFile}`, "",
          "Add one of: fast, standard, standard-plus, heavy", "on the line immediately after the heading.", "");
        break;
      case "invalid":
        say("", `ERROR: Invalid validation tier: '${resolved.value}'`, "", `File: ${planFile}`, "",
          "Valid tier names: fast, standard, standard-plus, heavy", "");
        break;
      default:
        say("", `ERROR: Inconsistent tier declaration: ${resolved.message}`, "", `File: ${planFile}`, "",
          "The detailed '## Validation' **Command:** and the '## Validation tier' value must each appear",
          "exactly once and name the same tier; this matches the parser used before sealed dispatch.", "");
    }
    return { status: 1, output: out };
  }

  const tier = resolved.tier;
  say(`✓ Plan tier is valid: ${tier} (${planFile})`);
  if (resolved.form === "legacy") {
    say("  (historical tier-only form: no '## Validation' section; detailed declaration not checked)");
  }
  if (!UNDER_TIERS.has(tier)) return { status: 0, output: out };

  const scope = assessScope(content);
  if (scope.activeKeywords.length > 0) {
    say("", "✗  UNDER-TIER ERROR (hard fail)", "", `   Declared tier : ${tier}`,
      `   Matched words : ${scope.activeKeywords.join(" ")} `, `   File          : ${planFile}`, "",
      "   The plan's active scope contains keywords that indicate a DB migration or",
      "   schema-push operation (migration, migrate, drizzle). These require",
      "   the 'standard-plus' tier so that schema-check, api-server-coverage,",
      "   and post-merge-health-test all run as part of validation.", "",
      "   Update the tier to 'standard-plus' (or 'heavy'), or move mentions of",
      "   work that is genuinely excluded into an 'Out of scope' section.", "");
    return { status: 1, output: out };
  }
  if (scope.activePaths.length > 0) {
    say("", "✗  UNDER-TIER ERROR (hard fail)", "", `   Declared tier   : ${tier}`,
      `   Matched pattern : ${scope.activePaths[0]}`, `   File            : ${planFile}`, "",
      "   The plan's active scope references a file path that indicates a DB migration",
      "   or SQL schema change (e.g. lib/db/drizzle/, lib/db/migrations/,",
      "   or a .sql file). These require the 'standard-plus' tier so that",
      "   schema-check, api-server-coverage, and post-merge-health-test all",
      "   run as part of validation.", "",
      "   Update the tier to 'standard-plus' (or 'heavy') before calling",
      "   bulkCreateProjectTasks.", "");
    return { status: 1, output: out };
  }
  if (scope.advisory.length > 0) {
    say("", "⚠  SCHEMA-SCOPE WARNING", "", `   Declared tier : ${tier}`, `   File          : ${planFile}`, "",
      "   Schema-operation terms appear only outside active scope:");
    for (const a of scope.advisory) say(`     line ${a.line} (${a.region}): ${[...new Set(a.terms)].join(" ")}`);
    say("", "   Confirm that no migration, Drizzle or SQL schema change is part of this",
      "   task. If one is, the plan must use 'standard-plus' (or 'heavy').",
      "   This warning is non-blocking — the script exits 0.", "");
  }
  if (scope.soft.length > 0) {
    say("", "⚠  UNDER-TIER WARNING", "", `   Declared tier : ${tier}`, `   Matched words : ${scope.soft.join(" ")} `,
      `   File          : ${planFile}`, "",
      "   The plan's active scope contains keywords associated with DB schema changes,",
      "   authentication, or API contract work. These typically require the",
      "   'standard-plus' tier so that schema-check, api-server-coverage,",
      "   and post-merge-health-test run as part of validation.", "",
      "   If this is intentional (e.g. the keywords appear only in comments",
      "   or the task genuinely requires no schema/auth/contract validation),",
      "   you can ignore this warning. Otherwise update the tier to",
      "   'standard-plus' before calling bulkCreateProjectTasks.", "",
      "   This warning is non-blocking — the script exits 0.", "");
  }
  return { status: 0, output: out };
}

// Compare real paths: fixture repositories reach this module through a
// symlinked scripts/lib, and a mismatch must never skip the check silently.
if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const planFile = process.argv[2];
  if (!planFile) {
    console.log("Usage: bash scripts/check-plan-tier.sh <path-to-plan-file>");
    process.exit(1);
  }
  const { status, output } = checkPlanFile(planFile);
  console.log(output.join("\n"));
  process.exit(status);
}
