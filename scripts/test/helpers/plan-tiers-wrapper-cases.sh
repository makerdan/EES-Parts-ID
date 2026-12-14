# shellcheck shell=bash
# test/helpers/plan-tiers-wrapper-cases.sh
#
# Shared wrapper cases for scripts/check-plan-tiers.sh. Sourced by
# scripts/test/check-plan-tier.test.sh (standard tier) and
# scripts/test-post-merge.sh (standard-plus tier).
#
# The cases execute a copy of the real wrapper inside an isolated fixture
# repository (<fixture>/scripts + <fixture>/.local/tasks). The wrapper resolves
# its plan directory relative to its own location, so the live task archive is
# never scanned. Each child invocation captures its own exit status.
#
# Callers pass the wrapper source to test. Passing a deliberately broken copy
# (see plan_tiers_make_broken_wrapper) must make at least one case fail; that
# is how callers prove the cases can actually detect wrapper regressions.
#
# Results: PLAN_TIERS_CASE_PASSES / PLAN_TIERS_CASE_FAILURES (globals).

PLAN_TIERS_CASE_PASSES=0
PLAN_TIERS_CASE_FAILURES=0
# check-plan-tier.sh delegates to scripts/lib (canonical tier parser and
# authoring rules). Fixtures link the real library instead of copying it.
PLAN_TIERS_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../lib" && pwd)"

_plan_tiers_case_pass() {
  echo "    case PASS: $1"
  PLAN_TIERS_CASE_PASSES=$((PLAN_TIERS_CASE_PASSES + 1))
}

_plan_tiers_case_fail() {
  echo "    case FAIL: $1"
  PLAN_TIERS_CASE_FAILURES=$((PLAN_TIERS_CASE_FAILURES + 1))
}

_plan_tiers_expect_exit() {
  local label="$1" expected="$2" actual="$3"
  if [[ "$actual" -eq "$expected" ]]; then
    _plan_tiers_case_pass "$label"
  else
    _plan_tiers_case_fail "$label — expected exit $expected, got $actual"
  fi
}

_plan_tiers_expect_contains() {
  local label="$1" needle="$2" haystack="$3"
  if [[ "$haystack" == *"$needle"* ]]; then
    _plan_tiers_case_pass "$label"
  else
    _plan_tiers_case_fail "$label — expected output to contain: $needle"
  fi
}

_plan_tiers_expect_not_contains() {
  local label="$1" needle="$2" haystack="$3"
  if [[ "$haystack" != *"$needle"* ]]; then
    _plan_tiers_case_pass "$label"
  else
    _plan_tiers_case_fail "$label — expected output NOT to contain: $needle"
  fi
}

# _plan_tiers_fixture <root> <wrapper-src> <tier-src> [with-tasks-dir]
_plan_tiers_fixture() {
  local root="$1" wrapper_src="$2" tier_src="$3" with_tasks="${4:-yes}"
  rm -rf "$root"
  mkdir -p "$root/scripts"
  cp "$wrapper_src" "$root/scripts/check-plan-tiers.sh"
  cp "$tier_src" "$root/scripts/check-plan-tier.sh"
  ln -s "$PLAN_TIERS_LIB_DIR" "$root/scripts/lib"
  if [[ "$with_tasks" == "yes" ]]; then
    mkdir -p "$root/.local/tasks"
  fi
}

_plan_tiers_write_plan() {
  local file="$1" tier="$2" body="$3"
  printf '# Fixture Plan\n\n## Overview\n%s\n\n## Validation tier\n%s\n' "$body" "$tier" > "$file"
}

# plan_tiers_wrapper_cases <wrapper-src> <tier-src> <scratch-dir> <live-root>
plan_tiers_wrapper_cases() {
  local wrapper_src="$1" tier_src="$2" scratch="$3" live_root="$4"
  local fx out rc
  PLAN_TIERS_CASE_PASSES=0
  PLAN_TIERS_CASE_FAILURES=0

  # 1. Empty task directory.
  fx="$scratch/empty"
  _plan_tiers_fixture "$fx" "$wrapper_src" "$tier_src"
  rc=0; out=$(bash "$fx/scripts/check-plan-tiers.sh" 2>&1) || rc=$?
  _plan_tiers_expect_exit "empty task directory exits 0" 0 "$rc"
  _plan_tiers_expect_contains "empty task directory reports nothing to lint" "nothing to lint" "$out"

  # 2. Absent task directory.
  fx="$scratch/absent"
  _plan_tiers_fixture "$fx" "$wrapper_src" "$tier_src" no
  rc=0; out=$(bash "$fx/scripts/check-plan-tiers.sh" 2>&1) || rc=$?
  _plan_tiers_expect_exit "absent task directory exits 0" 0 "$rc"
  _plan_tiers_expect_contains "absent task directory reports nothing to lint" "nothing to lint" "$out"

  # 3. All-valid archive with a legacy plan.
  fx="$scratch/valid"
  _plan_tiers_fixture "$fx" "$wrapper_src" "$tier_src"
  _plan_tiers_write_plan "$fx/.local/tasks/a-valid.md" standard "Refactor UI components."
  _plan_tiers_write_plan "$fx/.local/tasks/b-valid.md" standard-plus "Run the migration."
  printf '# Legacy plan without a tier\n' > "$fx/.local/tasks/c-legacy.md"
  rc=0; out=$(bash "$fx/scripts/check-plan-tiers.sh" 2>&1) || rc=$?
  _plan_tiers_expect_exit "all-valid archive exits 0" 0 "$rc"
  _plan_tiers_expect_contains "all-valid archive lints both tiered plans" "Linting 2 tiered plan file(s)" "$out"
  _plan_tiers_expect_contains "all-valid archive skips the legacy plan" "skipping 1 legacy plan file(s)" "$out"
  _plan_tiers_expect_contains "all-valid archive reports success" "All tiered plan files passed" "$out"

  # 4. Mixed valid/invalid archive: the failure must propagate even when a
  #    later plan passes.
  fx="$scratch/mixed"
  _plan_tiers_fixture "$fx" "$wrapper_src" "$tier_src"
  _plan_tiers_write_plan "$fx/.local/tasks/a-invalid.md" standard "Run the migration."
  _plan_tiers_write_plan "$fx/.local/tasks/b-valid.md" standard "Refactor UI components."
  printf '# Legacy plan without a tier\n' > "$fx/.local/tasks/c-legacy.md"
  rc=0; out=$(bash "$fx/scripts/check-plan-tiers.sh" 2>&1) || rc=$?
  _plan_tiers_expect_exit "mixed archive exits 1" 1 "$rc"
  _plan_tiers_expect_contains "mixed archive shows the under-tier error" "UNDER-TIER ERROR" "$out"
  _plan_tiers_expect_contains "mixed archive names the fixture plan" "$fx/.local/tasks/a-invalid.md" "$out"
  _plan_tiers_expect_contains "mixed archive counts one failure" "1 plan file(s) failed the tier lint" "$out"
  _plan_tiers_expect_contains "mixed archive still lints the valid plan" "Plan tier is valid: standard ($fx/.local/tasks/b-valid.md)" "$out"
  _plan_tiers_expect_not_contains "mixed archive never scans the live archive" "$live_root/.local/tasks" "$out"

  # 5. Only invalid plans: every failure is counted.
  fx="$scratch/invalid"
  _plan_tiers_fixture "$fx" "$wrapper_src" "$tier_src"
  _plan_tiers_write_plan "$fx/.local/tasks/a-invalid.md" fast "Edit drizzle config."
  _plan_tiers_write_plan "$fx/.local/tasks/b-invalid.md" ultrafast "Some content."
  rc=0; out=$(bash "$fx/scripts/check-plan-tiers.sh" 2>&1) || rc=$?
  _plan_tiers_expect_exit "invalid-only archive exits 1" 1 "$rc"
  _plan_tiers_expect_contains "invalid-only archive counts both failures" "2 plan file(s) failed the tier lint" "$out"

  rm -rf "$scratch/empty" "$scratch/absent" "$scratch/valid" "$scratch/mixed" "$scratch/invalid"
  return 0
}

# plan_tiers_make_broken_wrapper <wrapper-src> <dest> <kind>
#   aggregation — failures are counted but never propagated (always exit 0)
#   discovery   — the wrapper looks in a directory that never holds plans
# Returns 1 when the mutation did not change the copy, so a stale pattern
# cannot silently turn a negative control into a duplicate of the real wrapper.
plan_tiers_make_broken_wrapper() {
  local src="$1" dest="$2" kind="$3"
  case "$kind" in
    aggregation)
      sed 's/^if \[\[ "\$FAILURES" -gt 0 \]\]; then$/if false; then/' "$src" > "$dest" ;;
    discovery)
      sed 's#^PLAN_DIR=.*$#PLAN_DIR="$(cd "$SCRIPT_DIR/.." \&\& pwd)/.local/no-such-tasks"#' "$src" > "$dest" ;;
    *)
      echo "unknown broken-wrapper kind: $kind" >&2
      return 1 ;;
  esac
  if cmp -s "$src" "$dest"; then
    echo "broken-wrapper mutation '$kind' did not change the wrapper copy" >&2
    return 1
  fi
  return 0
}
