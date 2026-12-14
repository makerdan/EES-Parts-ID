#!/bin/sh
# Pre-commit hook: run fast checks on staged files before commit.
# Run manually to test: sh scripts/pre-commit.sh

# Read Git's status separately from path filtering: a failed index read must
# never look like an empty staged set.
if ! ALL_STAGED=$(git diff --cached --name-only); then
  echo "[pre-commit] ERROR: Cannot read staged files from the Git index." >&2
  exit 1
fi

# 1. If any API-spec or generated-client files are staged, verify codegen
#    output is up-to-date with the OpenAPI source.
if printf '%s\n' "$ALL_STAGED" | grep -qE \
  '^lib/api-spec/openapi\.yaml$|^lib/api-client-react/src/generated/|^lib/api-zod/src/generated/'; then
  if ! pnpm codegen:check; then
    echo "[pre-commit] ERROR: Codegen check failed; regenerate and stage the API clients before committing." >&2
    exit 1
  fi
fi

# 2. Lint staged .ts/.tsx files to catch ESLint violations (e.g.
#    @typescript-eslint/no-unused-vars) before they reach the test-fast tier.
#
#    Strategy: if any staged files belong to a known package, run that
#    package's full lint step. This avoids per-file ESLint config-resolution
#    issues while keeping the hook scoped to only affected packages.
#
#    Smoke-test both package paths (without changing the Git index):
#      bash scripts/test-pre-commit.sh
#    The smoke test creates a temporary no-unused-vars violation in each
#    package and confirms this hook rejects it.

if ! LINT_CANDIDATES=$(git diff --cached --name-only --diff-filter=ACMR --find-renames --find-copies); then
  echo "[pre-commit] ERROR: Cannot read staged lint candidates from the Git index." >&2
  exit 1
fi
STAGED=$(printf '%s\n' "$LINT_CANDIDATES" | grep -E '\.(ts|tsx)$' || true)

if [ -z "$STAGED" ]; then
  exit 0
fi

set --

# parts-id
if echo "$STAGED" | grep -q '^artifacts/parts-id/'; then
  set -- "$@" parts-id
fi

# api-server
if echo "$STAGED" | grep -q '^artifacts/api-server/'; then
  set -- "$@" api-server
fi

# mockup-sandbox
if echo "$STAGED" | grep -q '^artifacts/mockup-sandbox/'; then
  set -- "$@" mockup-sandbox
fi

# shared libs
if echo "$STAGED" | grep -q '^lib/'; then
  set -- "$@" libs
fi

if [ "$#" -eq 0 ]; then
  exit 0
fi

# Never hide unstaged changes with stash/reset. The helper reads raw index blobs
# into a disposable workspace and runs these same lint commands there.
# pnpm's node shim forks instead of execing on some installations. Resolve the
# binary so signals sent to the hook reach the owner of the temporary checkout.
if ! NODE_EXECUTABLE=$(node -p 'process.execPath'); then
  echo "[pre-commit] ERROR: Cannot resolve the Node.js executable." >&2
  exit 1
fi
exec "$NODE_EXECUTABLE" "$(dirname "$0")/pre-commit-snapshot.mjs" "$@"
