#!/usr/bin/env bash
# test/check-plan-tier.test.sh
#
# Inline bash tests for check-plan-tier.sh.
# Run with: bash scripts/test/check-plan-tier.test.sh
#
# Each test writes a temporary plan file, runs the script, and asserts the
# expected exit code and output.

set -euo pipefail

SCRIPTS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$SCRIPTS_DIR/.." && pwd)"
SELF="$SCRIPTS_DIR/test/check-plan-tier.test.sh"
SCRIPT="$SCRIPTS_DIR/check-plan-tier.sh"
WRAPPER="$SCRIPTS_DIR/check-plan-tiers.sh"
# Negative-control runs of this suite substitute a disposable fixture helper.
# The override is honoured only inside those nested runs, never in a normal run.
NEGATIVE_CONTROL_INNER="${CHECK_PLAN_TIER_NEGATIVE_CONTROL_INNER:-}"
if [[ -n "$NEGATIVE_CONTROL_INNER" && -n "${CHECK_PLAN_TIER_SCRIPT_UNDER_TEST:-}" ]]; then
  SCRIPT="$CHECK_PLAN_TIER_SCRIPT_UNDER_TEST"
fi
TMPDIR_BASE=$(mktemp -d)
trap 'rm -rf "$TMPDIR_BASE"' EXIT

PASS=0
FAIL=0

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

# Run the helper under test once. Every call resets rc, so an asserted status
# always belongs to this invocation: an unexpected success reports 0 instead of
# inheriting an earlier nonzero status, and an unexpected failure is recorded
# as a FAIL rather than aborting the suite under `set -e`.
run_child() {
  rc=0
  out=$(bash "$SCRIPT" "$@" 2>&1) || rc=$?
}

make_plan() {
  local file="$1"
  local tier="$2"
  local body="${3:-}"
  cat > "$file" <<EOF
# Test Plan

## Overview
$body

## Validation tier
$tier
EOF
}

assert_exit() {
  local label="$1"
  local expected="$2"
  local actual="$3"
  if [[ "$actual" -eq "$expected" ]]; then
    echo "  PASS: $label"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: $label — expected exit $expected, got $actual"
    FAIL=$((FAIL + 1))
  fi
}

assert_output_contains() {
  local label="$1"
  local needle="$2"
  local haystack="$3"
  # Pure-bash match: `echo | grep -q` under pipefail can fail via SIGPIPE.
  if [[ "$haystack" == *"$needle"* ]]; then
    echo "  PASS: $label"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: $label — expected output to contain: $needle"
    echo "        actual output: $haystack"
    FAIL=$((FAIL + 1))
  fi
}

assert_output_not_contains() {
  local label="$1"
  local needle="$2"
  local haystack="$3"
  if [[ "$haystack" != *"$needle"* ]]; then
    echo "  PASS: $label"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: $label — expected output NOT to contain: $needle"
    FAIL=$((FAIL + 1))
  fi
}

# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

echo ""
echo "=== check-plan-tier.sh tests ==="
echo ""

# --- 1. Valid tier, no risky keywords → clean pass ---
echo "Group: clean plans"
f="$TMPDIR_BASE/clean.md"
make_plan "$f" "standard" "Refactor the UI components."
run_child "$f"
assert_exit "clean standard plan exits 0" 0 "$rc"
assert_output_contains "reports tier as valid" "✓ Plan tier is valid" "$out"
assert_output_not_contains "no warning emitted" "WARNING" "$out"
assert_output_not_contains "no error emitted" "ERROR" "$out"

echo ""
echo "Group: final tier line with and without a newline"
for tier in fast standard standard-plus heavy; do
  for ending in newline unterminated; do
    f="$TMPDIR_BASE/final-${tier}-${ending}.md"
    printf '# Test Plan\n\n## Validation tier\n\n   \n%s' "$tier" > "$f"
    if [[ "$ending" == "newline" ]]; then printf '\n' >> "$f"; fi
    run_child "$f"
    assert_exit "final $tier tier ($ending) exits 0" 0 "$rc"
    assert_output_contains "final $tier tier ($ending) recognized" "Plan tier is valid: $tier" "$out"
  done
done

# --- 2. Hard-fail keyword under 'fast' tier → exit 1 ---
echo ""
echo "Group: hard-fail keywords"

for kw in migration migrate drizzle; do
  f="$TMPDIR_BASE/hard-${kw}-fast.md"
  make_plan "$f" "fast" "Run a $kw step in the pipeline."
  run_child "$f"
  assert_exit "hard-fail '$kw' under fast exits 1" 1 "$rc"
  assert_output_contains "'$kw' fast: error message present" "UNDER-TIER ERROR" "$out"
  assert_output_contains "'$kw' fast: matched word shown" "$kw" "$out"
done

for kw in migration migrate drizzle; do
  f="$TMPDIR_BASE/hard-${kw}-standard.md"
  make_plan "$f" "standard" "Run a $kw step in the pipeline."
  run_child "$f"
  assert_exit "hard-fail '$kw' under standard exits 1" 1 "$rc"
  assert_output_contains "'$kw' standard: error message present" "UNDER-TIER ERROR" "$out"
done

# Hard-fail keywords at standard-plus → no error (tier is sufficient)
for kw in migration migrate drizzle; do
  f="$TMPDIR_BASE/hard-${kw}-stdplus.md"
  make_plan "$f" "standard-plus" "Run a $kw step in the pipeline."
  run_child "$f"
  assert_exit "hard-fail '$kw' at standard-plus exits 0" 0 "$rc"
  assert_output_not_contains "'$kw' standard-plus: no error" "UNDER-TIER ERROR" "$out"
  assert_output_not_contains "'$kw' standard-plus: no warning" "WARNING" "$out"
done

# Hard-fail keywords at heavy → no error
for kw in migration migrate drizzle; do
  f="$TMPDIR_BASE/hard-${kw}-heavy.md"
  make_plan "$f" "heavy" "Run a $kw step in the pipeline."
  run_child "$f"
  assert_exit "hard-fail '$kw' at heavy exits 0" 0 "$rc"
done

# --- 3. Soft-warn keywords under low tier → exit 0 with warning ---
echo ""
echo "Group: soft-warn keywords"

for kw in schema auth route contract security push; do
  f="$TMPDIR_BASE/soft-${kw}-standard.md"
  make_plan "$f" "standard" "Update $kw handling."
  run_child "$f"
  assert_exit "soft-warn '$kw' under standard exits 0" 0 "$rc"
  assert_output_contains "'$kw' standard: warning emitted" "UNDER-TIER WARNING" "$out"
  assert_output_not_contains "'$kw' standard: no hard error" "UNDER-TIER ERROR" "$out"
done

# Soft-warn keywords at standard-plus → no warning
for kw in schema auth route contract security push; do
  f="$TMPDIR_BASE/soft-${kw}-stdplus.md"
  make_plan "$f" "standard-plus" "Update $kw handling."
  run_child "$f"
  assert_exit "soft-warn '$kw' at standard-plus exits 0" 0 "$rc"
  assert_output_not_contains "'$kw' standard-plus: no warning" "WARNING" "$out"
done

# --- 4. Hard-fail keyword present but tier is standard-plus → no error ---
echo ""
echo "Group: sufficient tier suppresses all checks"

f="$TMPDIR_BASE/migration-stdplus.md"
make_plan "$f" "standard-plus" "Apply migration and drizzle push to the DB."
run_child "$f"
assert_exit "migration+drizzle at standard-plus exits 0" 0 "$rc"
assert_output_not_contains "no error at standard-plus" "ERROR" "$out"
assert_output_not_contains "no warning at standard-plus" "WARNING" "$out"

# --- 5. Missing tier section → exit 1 ---
echo ""
echo "Group: malformed plans"

f="$TMPDIR_BASE/no-tier.md"
cat > "$f" <<EOF
# Plan without tier section
Some content here.
EOF
run_child "$f"
assert_exit "missing tier section exits 1" 1 "$rc"
assert_output_contains "missing tier: error message" "missing a '## Validation tier'" "$out"
assert_output_contains "help assigns static-only report audits to fast" "fast          — report-only audits" "$out"
assert_output_contains "help assigns behavior and tests to standard" "standard      — most behavior, feature, and test changes" "$out"
assert_output_contains "help assigns auth and API routes to standard-plus" "standard-plus — schema, auth/security, or API contract/route changes" "$out"
assert_output_contains "help names heavy-only coverage" "heavy         — standard-plus + protected-map-concurrency" "$out"
assert_output_contains "help allows explicit full-tier verification" "explicitly requiring full-tier verification" "$out"
assert_output_not_contains "help does not claim identical tiers" "identical steps" "$out"

f="$TMPDIR_BASE/invalid-tier.md"
make_plan "$f" "ultrafast" "Some content."
run_child "$f"
assert_exit "invalid tier name exits 1" 1 "$rc"
assert_output_contains "invalid tier: error message" "Invalid validation tier" "$out"

# --- 6. Mixed: both hard-fail and soft-warn keywords → hard-fail wins ---
echo ""
echo "Group: mixed keywords"

f="$TMPDIR_BASE/mixed-fast.md"
make_plan "$f" "fast" "Run migration and update auth schema."
run_child "$f"
assert_exit "mixed keywords under fast exits 1 (hard fail wins)" 1 "$rc"
assert_output_contains "mixed fast: hard error shown" "UNDER-TIER ERROR" "$out"
assert_output_not_contains "mixed fast: no soft warning" "UNDER-TIER WARNING" "$out"

# --- 7. File-path patterns: hard-fail even without migration/drizzle keywords ---
echo ""
echo "Group: file-path pattern hard-fail"

# lib/db/drizzle/ path under standard → exit 1
# Note: "drizzle" keyword fires first (it appears in the path itself), so the
# keyword error is shown rather than the path-pattern error. Both are correct
# hard-fails; we just verify exit 1 and the error message.
f="$TMPDIR_BASE/path-drizzle-dir-standard.md"
make_plan "$f" "standard" "Edit the file at lib/db/drizzle/schema.ts to add a column."
run_child "$f"
assert_exit "lib/db/drizzle/ path under standard exits 1" 1 "$rc"
assert_output_contains "lib/db/drizzle/ standard: hard error shown" "UNDER-TIER ERROR" "$out"

# lib/db/drizzle/ path under fast → exit 1
f="$TMPDIR_BASE/path-drizzle-dir-fast.md"
make_plan "$f" "fast" "Edit the file at lib/db/drizzle/schema.ts to add a column."
run_child "$f"
assert_exit "lib/db/drizzle/ path under fast exits 1" 1 "$rc"
assert_output_contains "lib/db/drizzle/ fast: hard error shown" "UNDER-TIER ERROR" "$out"

# lib/db/migrations/ path under standard → exit 1
# Note: "migration" keyword fires first (it appears in "migrations"), so the
# keyword error is shown rather than the path-pattern error.
f="$TMPDIR_BASE/path-migrations-dir-standard.md"
make_plan "$f" "standard" "Create lib/db/migrations/0012_add_index.sql."
run_child "$f"
assert_exit "lib/db/migrations/ path under standard exits 1" 1 "$rc"
assert_output_contains "lib/db/migrations/ standard: hard error shown" "UNDER-TIER ERROR" "$out"

# .sql file reference under standard → exit 1
f="$TMPDIR_BASE/path-sql-standard.md"
make_plan "$f" "standard" "Add a hand-written 0013_add_col.sql file to the repo."
run_child "$f"
assert_exit ".sql reference under standard exits 1" 1 "$rc"
assert_output_contains ".sql standard: hard error shown" "UNDER-TIER ERROR" "$out"
assert_output_contains ".sql standard: matched pattern shown" ".sql" "$out"

# .sql file reference under fast → exit 1
f="$TMPDIR_BASE/path-sql-fast.md"
make_plan "$f" "fast" "Add a hand-written 0013_add_col.sql file to the repo."
run_child "$f"
assert_exit ".sql reference under fast exits 1" 1 "$rc"
assert_output_contains ".sql fast: hard error shown" "UNDER-TIER ERROR" "$out"

# File-path pattern at standard-plus → no error (tier is sufficient)
f="$TMPDIR_BASE/path-drizzle-dir-stdplus.md"
make_plan "$f" "standard-plus" "Edit the file at lib/db/drizzle/schema.ts to add a column."
run_child "$f"
assert_exit "lib/db/drizzle/ at standard-plus exits 0" 0 "$rc"
assert_output_not_contains "lib/db/drizzle/ standard-plus: no error" "UNDER-TIER ERROR" "$out"
assert_output_not_contains "lib/db/drizzle/ standard-plus: no warning" "WARNING" "$out"

f="$TMPDIR_BASE/path-sql-stdplus.md"
make_plan "$f" "standard-plus" "Add a hand-written 0013_add_col.sql file to the repo."
run_child "$f"
assert_exit ".sql at standard-plus exits 0" 0 "$rc"
assert_output_not_contains ".sql standard-plus: no error" "UNDER-TIER ERROR" "$out"

# File-path pattern at heavy → no error
f="$TMPDIR_BASE/path-drizzle-dir-heavy.md"
make_plan "$f" "heavy" "Edit the file at lib/db/drizzle/schema.ts to add a column."
run_child "$f"
assert_exit "lib/db/drizzle/ at heavy exits 0" 0 "$rc"
assert_output_not_contains "lib/db/drizzle/ heavy: no error" "UNDER-TIER ERROR" "$out"

# File-path pattern without migration keyword: confirm keyword check alone would have missed it
f="$TMPDIR_BASE/path-sql-no-keyword.md"
make_plan "$f" "standard" "Update the ORM model and add 0014_rename_col.sql for the rename."
# This body has no 'migration'/'migrate'/'drizzle' keywords but does have .sql
run_child "$f"
assert_exit ".sql no-keyword plan under standard exits 1" 1 "$rc"
assert_output_contains ".sql no-keyword: hard error shown" "UNDER-TIER ERROR" "$out"

# --- 8. Justified heavy and static-only audit plans remain valid ---
echo ""
echo "Group: tier selection exceptions"

f="$TMPDIR_BASE/protected-map-heavy.md"
make_plan "$f" "heavy" "Verify protected-map concurrency under overlapping edits."
run_child "$f"
assert_exit "protected-map concurrency at heavy exits 0" 0 "$rc"
assert_output_not_contains "protected-map heavy: no warning" "WARNING" "$out"

f="$TMPDIR_BASE/explicit-full-heavy.md"
make_plan "$f" "heavy" "Explicit full-tier verification of an unchanged release candidate."
run_child "$f"
assert_exit "explicit full-tier verification at heavy exits 0" 0 "$rc"

f="$TMPDIR_BASE/report-only-fast.md"
make_plan "$f" "fast" "Write a report-only audit with no behavior or test change."
run_child "$f"
assert_exit "report-only static audit at fast exits 0" 0 "$rc"
assert_output_not_contains "report-only audit: no warning" "WARNING" "$out"

# --- R1. Parser parity with scripts/lib/tier-lock-check.mjs (F-003) ---
echo ""
echo "Group: R1 detailed and legacy declaration parity"

make_detailed_plan() {
  local file="$1" command_tier="$2" legacy_tier="$3" extra="${4:-}"
  cat > "$file" <<EOF
# Detailed Plan

## Overview
Refactor the UI components.

## Validation
**Command:** \`test-$command_tier\`
**Why:** Behavior change needs tests.

## Validation tier
$legacy_tier
$extra
EOF
}

f="$TMPDIR_BASE/r1-detailed-valid.md"
make_detailed_plan "$f" standard standard
run_child "$f"
assert_exit "R1 consistent detailed plan (LF) exits 0" 0 "$rc"
assert_output_contains "R1 consistent detailed plan reports tier" "Plan tier is valid: standard" "$out"

f="$TMPDIR_BASE/r1-detailed-crlf.md"
make_detailed_plan "$TMPDIR_BASE/r1-lf-source.md" standard standard
sed 's/$/\r/' "$TMPDIR_BASE/r1-lf-source.md" > "$f"
run_child "$f"
assert_exit "R1 consistent detailed plan (CRLF) exits 0" 0 "$rc"
assert_output_contains "R1 CRLF plan reports the clean tier" "Plan tier is valid: standard (" "$out"

f="$TMPDIR_BASE/r1-legacy-crlf.md"
printf '# Legacy\r\n\r\n## Overview\r\nDocs.\r\n\r\n## Validation tier\r\n \r\nfast\r\n' > "$f"
run_child "$f"
assert_exit "R1 historical tier-only plan (CRLF) exits 0" 0 "$rc"
assert_output_contains "R1 historical form is labeled explicitly" "historical tier-only form" "$out"

f="$TMPDIR_BASE/r1-legacy-trailing-space.md"
printf '# Legacy\n\n## Validation tier  \n  standard  \n' > "$f"
run_child "$f"
assert_exit "R1 heading and value whitespace accepted" 0 "$rc"

f="$TMPDIR_BASE/r1-conflict.md"
make_detailed_plan "$f" heavy standard
run_child "$f"
assert_exit "R1 conflicting detailed/legacy tiers exit 1" 1 "$rc"
assert_output_contains "R1 conflict reports canonical error" "tier declarations conflict" "$out"

f="$TMPDIR_BASE/r1-duplicate-legacy.md"
make_detailed_plan "$f" standard standard $'\n## Validation tier\nstandard'
run_child "$f"
assert_exit "R1 duplicate legacy declarations exit 1" 1 "$rc"
assert_output_contains "R1 duplicate legacy is reported" "Inconsistent tier declaration" "$out"

f="$TMPDIR_BASE/r1-duplicate-legacy-only.md"
printf '# Legacy\n\n## Validation tier\nfast\n\n## Validation tier\nheavy\n' > "$f"
run_child "$f"
assert_exit "R1 duplicate tier-only declarations exit 1" 1 "$rc"

f="$TMPDIR_BASE/r1-dangling-duplicate.md"
make_detailed_plan "$f" standard standard $'\n## Validation tier'
run_child "$f"
assert_exit "R1 dangling duplicate heading exits 1" 1 "$rc"

f="$TMPDIR_BASE/r1-duplicate-command.md"
make_detailed_plan "$f" standard standard
sed -i 's/^\*\*Why:\*\*/**Command:** `test-heavy`\n**Why:**/' "$f"
run_child "$f"
assert_exit "R1 duplicate detailed commands exit 1" 1 "$rc"

f="$TMPDIR_BASE/r1-command-without-section.md"
printf '# Malformed\n\n## Validation notes\n**Command:** `test-heavy`\n\n## Validation tier\nstandard\n' > "$f"
run_child "$f"
assert_exit "R1 modern markers without exact Validation section exit 1" 1 "$rc"
assert_output_contains "R1 malformed modern plan is not relabeled historical" "no exact '## Validation' section" "$out"

f="$TMPDIR_BASE/r1-invalid-command.md"
make_detailed_plan "$f" ultrafast standard
run_child "$f"
assert_exit "R1 invalid detailed command exits 1" 1 "$rc"

# --- R2. Scope-sensitive schema advice (F-004) ---
echo ""
echo "Group: R2 scope-sensitive schema advice"

f="$TMPDIR_BASE/r2-out-of-scope.md"
cat > "$f" <<'EOF'
# Docs-only plan

## What & Why
Update the README wording.

## Out of scope
- Any migration, drizzle push, or new lib/db/drizzle/0042_add.sql file.

## Validation tier
fast
EOF
run_child "$f"
assert_exit "R2 schema terms only under Out of scope exit 0 at fast" 0 "$rc"
assert_output_not_contains "R2 out-of-scope: no hard error" "UNDER-TIER ERROR" "$out"
assert_output_contains "R2 out-of-scope: advisory warning shown" "SCHEMA-SCOPE WARNING" "$out"
assert_output_contains "R2 out-of-scope: location named" "Out of scope" "$out"

f="$TMPDIR_BASE/r2-fenced-example.md"
printf '# Docs\n\n## Overview\nDocument the command:\n\n```bash\npnpm --filter @workspace/db run migrate\n```\n\n> Example: drizzle migration output.\n\n## Validation tier\nfast\n' > "$f"
run_child "$f"
assert_exit "R2 quoted/fenced examples exit 0 at fast" 0 "$rc"
assert_output_contains "R2 quoted examples: advisory warning shown" "SCHEMA-SCOPE WARNING" "$out"

f="$TMPDIR_BASE/r2-regression-fixture.md"
printf '# Linter tests\n\n## Overview\nAdd linter fixtures.\n\n## Regression Guard\n**What it checks:** a fixture mentioning drizzle under fast is rejected.\n\n## Validation tier\nstandard\n' > "$f"
run_child "$f"
assert_exit "R2 test-fixture description exits 0 at standard" 0 "$rc"

f="$TMPDIR_BASE/r2-negated.md"
make_plan "$f" "standard" "Fix the button. No migration or schema change is needed."
run_child "$f"
assert_exit "R2 negated mention exits 0 at standard" 0 "$rc"
assert_output_contains "R2 negated mention: advisory warning shown" "negated mention" "$out"

f="$TMPDIR_BASE/r2-trailing-negation.md"
make_plan "$f" "standard" "Fix the button. Database migrations are not required."
run_child "$f"
assert_exit "R2 negation after the term exits 0 at standard" 0 "$rc"
assert_output_contains "R2 trailing negation: advisory warning shown" "negated mention" "$out"

f="$TMPDIR_BASE/r2-unrelated-negation.md"
make_plan "$f" "standard" "Do not change the UI; add a migration for the new column."
run_child "$f"
assert_exit "R2 unrelated earlier negation keeps active migration (exit 1)" 1 "$rc"
assert_output_contains "R2 unrelated negation: hard error" "UNDER-TIER ERROR" "$out"

f="$TMPDIR_BASE/r2-contrast-negation.md"
make_plan "$f" "fast" "Run the migration, not a manual table edit."
run_child "$f"
assert_exit "R2 negation in a later clause keeps active migration (exit 1)" 1 "$rc"

f="$TMPDIR_BASE/r2-mixed-clauses.md"
make_plan "$f" "standard" "No drizzle config change is needed, but add 0060_index.sql."
run_child "$f"
assert_exit "R2 negated and active clauses on one line exit 1" 1 "$rc"
assert_output_contains "R2 mixed clauses: active path reported" "Matched pattern : .sql" "$out"

for body in \
  "Add a migration without changing existing rows." \
  "Add a migration enforcing NOT NULL on the column." \
  "Do not change the UI and add a migration." \
  "Do not skip the migration."; do
  for tier in fast standard; do
    f="$TMPDIR_BASE/r2-modifier-$tier-$((PASS + FAIL)).md"
    make_plan "$f" "$tier" "$body"
    run_child "$f"
    assert_exit "R2 active migration stays hard at $tier: $body" 1 "$rc"
  done
done

for body in \
  "No migration, Drizzle push, or .sql changes are part of this task." \
  "This task excludes migration, drizzle and .sql changes." \
  "Migrations, drizzle pushes and lib/db/drizzle/ files are out of scope."; do
  for tier in fast standard; do
    f="$TMPDIR_BASE/r2-negated-list-$tier-$((PASS + FAIL)).md"
    make_plan "$f" "$tier" "$body"
    run_child "$f"
    assert_exit "R2 fully negated list exits 0 at $tier: $body" 0 "$rc"
    assert_output_contains "R2 negated list warns at $tier: $body" "negated mention" "$out"
  done
done

f="$TMPDIR_BASE/r2-genuine-with-exclusions.md"
cat > "$f" <<'EOF'
# Schema plan

## What & Why
Add a hand-written migration for the new column.

## Out of scope
- UI changes.

## Validation tier
standard
EOF
run_child "$f"
assert_exit "R2 genuine in-scope migration still exits 1 at standard" 1 "$rc"
assert_output_contains "R2 genuine migration: hard error" "UNDER-TIER ERROR" "$out"

f="$TMPDIR_BASE/r2-genuine-after-exclusion.md"
printf '# Plan\n\n## Out of scope\n- Docs.\n\n## Steps\n1. Edit lib/db/migrations/0050_add.sql.\n\n## Validation tier\nfast\n' > "$f"
run_child "$f"
assert_exit "R2 scope resumes after excluded section ends" 1 "$rc"

f="$TMPDIR_BASE/r2-genuine-stdplus.md"
cat > "$f" <<'EOF'
# Schema plan

## What & Why
Add a hand-written migration for the new column.

## Validation tier
standard-plus
EOF
run_child "$f"
assert_exit "R2 genuine migration at standard-plus exits 0" 0 "$rc"
assert_output_not_contains "R2 genuine standard-plus: no warning" "WARNING" "$out"

# --- 9. Real check-plan-tiers.sh wrapper in isolated fixture repositories ---
# Nested negative-control runs skip groups 9 and 10; they only need the
# per-file status assertions above.
if [[ -z "$NEGATIVE_CONTROL_INNER" ]]; then
  # shellcheck source=helpers/plan-tiers-wrapper-cases.sh
  source "$SCRIPTS_DIR/test/helpers/plan-tiers-wrapper-cases.sh"

  echo ""
  echo "Group: real wrapper in fixture repositories"
  plan_tiers_wrapper_cases "$WRAPPER" "$SCRIPT" "$TMPDIR_BASE/wrapper-real" "$REPO_ROOT"
  assert_exit "real wrapper passes every fixture case" 0 "$PLAN_TIERS_CASE_FAILURES"
  if [[ "$PLAN_TIERS_CASE_PASSES" -gt 0 ]]; then
    assert_exit "real wrapper fixture cases executed" 0 0
  else
    assert_exit "real wrapper fixture cases executed" 1 0
  fi

  echo ""
  echo "Group: broken wrapper copies are detected"
  for kind in aggregation discovery; do
    broken="$TMPDIR_BASE/broken-$kind-check-plan-tiers.sh"
    mrc=0
    plan_tiers_make_broken_wrapper "$WRAPPER" "$broken" "$kind" || mrc=$?
    assert_exit "broken $kind copy differs from the real wrapper" 0 "$mrc"
    plan_tiers_wrapper_cases "$broken" "$SCRIPT" "$TMPDIR_BASE/wrapper-$kind" "$REPO_ROOT" > "$TMPDIR_BASE/broken-$kind.log"
    if [[ "$PLAN_TIERS_CASE_FAILURES" -gt 0 ]]; then
      echo "  PASS: broken $kind wrapper fails $PLAN_TIERS_CASE_FAILURES fixture case(s)"
      PASS=$((PASS + 1))
    else
      echo "  FAIL: broken $kind wrapper passed every fixture case"
      FAIL=$((FAIL + 1))
    fi
  done

  # --- 10. F-005 negative controls: stale or aborted child statuses ---
  echo ""
  echo "Group: per-invocation status negative controls"

  # A disposable helper that keeps the real diagnostics but forces one plan's
  # exit status. Production helpers are never altered.
  make_forced_helper() {
    local dest="$1" plan_name="$2" forced_rc="$3"
    cat > "$dest" <<EOF
#!/usr/bin/env bash
rc=0
bash "$SCRIPT" "\$@" || rc=\$?
if [[ "\$(basename -- "\${1:-}")" == "$plan_name" ]]; then exit $forced_rc; fi
exit "\$rc"
EOF
  }

  run_negative_control() {
    local helper="$1"
    nc_rc=0
    nc_out=$(CHECK_PLAN_TIER_NEGATIVE_CONTROL_INNER=1 \
      CHECK_PLAN_TIER_SCRIPT_UNDER_TEST="$helper" bash "$SELF" 2>&1) || nc_rc=$?
  }

  # Unexpected success after an earlier denied case (the original F-005 shape).
  forced_success="$TMPDIR_BASE/forced-success-check-plan-tier.sh"
  make_forced_helper "$forced_success" "hard-drizzle-standard.md" 0
  run_negative_control "$forced_success"
  assert_exit "unexpected success makes the suite fail" 1 "$nc_rc"
  assert_output_contains "unexpected success is reported for its own case" \
    "FAIL: hard-fail 'drizzle' under standard exits 1 — expected exit 1, got 0" "$nc_out"
  assert_output_contains "unexpected success keeps diagnostics of the forced case" \
    "PASS: 'drizzle' standard: error message present" "$nc_out"
  assert_output_contains "unexpected success leaves the preceding denial intact" \
    "PASS: hard-fail 'migrate' under standard exits 1" "$nc_out"

  # Unexpected failure in a positive case must be reported, not abort the run.
  forced_failure="$TMPDIR_BASE/forced-failure-check-plan-tier.sh"
  make_forced_helper "$forced_failure" "clean.md" 1
  run_negative_control "$forced_failure"
  assert_exit "unexpected failure makes the suite fail" 1 "$nc_rc"
  assert_output_contains "unexpected failure is reported for its own case" \
    "FAIL: clean standard plan exits 0 — expected exit 0, got 1" "$nc_out"
  assert_output_contains "unexpected failure does not abort later cases" \
    "PASS: report-only static audit at fast exits 0" "$nc_out"
  if [[ "$nc_out" =~ Failed:\ 1($'\n'|$) ]]; then
    assert_exit "unexpected failure is counted once" 0 0
  else
    assert_exit "unexpected failure is counted once" 0 1
  fi

  # Unmodified passthrough helper: the nested route itself is clean.
  passthrough="$TMPDIR_BASE/passthrough-check-plan-tier.sh"
  make_forced_helper "$passthrough" "no-such-plan.md" 0
  run_negative_control "$passthrough"
  assert_exit "passthrough helper keeps the nested suite green" 0 "$nc_rc"
  assert_output_contains "passthrough helper reports zero failures" "Failed: 0" "$nc_out"
  assert_output_not_contains "passthrough helper reports no FAIL lines" "FAIL:" "$nc_out"
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

echo ""
echo "=== Results ==="
echo "  Passed: $PASS"
echo "  Failed: $FAIL"
echo ""

if [[ "$FAIL" -gt 0 ]]; then
  exit 1
fi
exit 0
