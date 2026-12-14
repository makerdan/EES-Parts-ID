#!/usr/bin/env bash
# check-plan-tier.sh
#
# Lints a task plan markdown file to ensure it declares a valid validation tier.
#
# Usage: bash scripts/check-plan-tier.sh <path-to-plan-file>
#
# The plan file must contain exactly one line:
#   ## Validation tier
#
# Followed (on the next non-blank line) by exactly one of:
#   fast
#   standard
#   standard-plus
#   heavy
#
# Plans with a detailed "## Validation" section are parsed by the canonical
# tier parser (scripts/lib/tier-lock-check.mjs), so duplicate or conflicting
# declarations fail here as they do before sealed dispatch. LF and CRLF are
# equivalent. Plans with neither a Validation section nor a **Command:** line
# are accepted as the historical tier-only form.
#
# Low tiers hard-fail only when migration/Drizzle/SQL terms appear in active
# scope; mentions confined to Out of scope/excluded sections, quoted text or
# negated lines produce a non-blocking warning. Logic lives in
# scripts/lib/plan-tier-authoring.mjs.
#
# Exits 0 on success, 1 with a clear error on failure.
#
# This script is NOT wired into CI (plan files are gitignored). Task agents
# must run it on their plan file before calling bulkCreateProjectTasks.
# See replit.md § "Validation tier conventions" for the full convention.

set -euo pipefail

PLAN_FILE="${1:-}"

if [[ -z "$PLAN_FILE" ]]; then
  echo "Usage: bash scripts/check-plan-tier.sh <path-to-plan-file>"
  exit 1
fi

if [[ ! -f "$PLAN_FILE" ]]; then
  echo "ERROR: Plan file not found: $PLAN_FILE"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AUTHORING="$SCRIPT_DIR/lib/plan-tier-authoring.mjs"
if [[ ! -f "$AUTHORING" ]]; then
  echo "ERROR: tier authoring checker not found at $AUTHORING"
  exit 1
fi

rc=0
out=$(node "$AUTHORING" "$PLAN_FILE" 2>&1) || rc=$?
printf '%s\n' "$out"
# A zero exit without the success marker means the checker never ran its
# decision (for example a skipped CLI entrypoint); never report that as valid.
if [[ "$rc" -eq 0 && "$out" != *"✓ Plan tier is valid: "* ]]; then
  echo "ERROR: tier authoring checker exited 0 without a tier decision"
  exit 1
fi
exit "$rc"
