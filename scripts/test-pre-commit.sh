#!/usr/bin/env bash
# Smoke test for scripts/pre-commit.sh.
#
# Runs only in a disposable Git repository. Real ESLint checks cover staged
# source/configuration; shims cover routing and failure propagation.
#
# Usage: bash scripts/test-pre-commit.sh
# Exit:  0 if routing and fail-closed regression cases pass, 1 otherwise.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/pre-commit-lint-test.XXXXXX")"
REPO_ROOT="$TMP_DIR/repo"
MOCK_BIN_DIR="$TMP_DIR/bin"
mkdir -p "$MOCK_BIN_DIR" "$REPO_ROOT/scripts" "$REPO_ROOT/lib/db/src"
cp "$SCRIPT_DIR/pre-commit.sh" "$SCRIPT_DIR/pre-commit-snapshot.mjs" "$REPO_ROOT/scripts/"
cp "$SOURCE_ROOT/package.json" "$SOURCE_ROOT/pnpm-workspace.yaml" "$REPO_ROOT/"
ln -s "$SOURCE_ROOT/node_modules" "$REPO_ROOT/node_modules"
for package in api-server parts-id mockup-sandbox; do
  mkdir -p "$REPO_ROOT/artifacts/$package/src"
  cp "$SOURCE_ROOT/artifacts/$package/package.json" "$REPO_ROOT/artifacts/$package/"
  if [[ -f "$SOURCE_ROOT/artifacts/$package/.eslintrc.cjs" ]]; then
    cp "$SOURCE_ROOT/artifacts/$package/.eslintrc.cjs" "$REPO_ROOT/artifacts/$package/"
  fi
  ln -s "$SOURCE_ROOT/artifacts/$package/node_modules" "$REPO_ROOT/artifacts/$package/node_modules"
done
printf 'node_modules\n' > "$REPO_ROOT/.gitignore"
printf 'export const shared = "staged shared source";\n' > "$REPO_ROOT/lib/db/src/probe.ts"
printf '{"name":"@workspace/db","version":"1.0.0"}\n' > "$REPO_ROOT/lib/db/package.json"
git -C "$REPO_ROOT" init -q
git -C "$REPO_ROOT" add .
git -C "$REPO_ROOT" -c user.name=Test -c user.email=test@example.invalid \
  -c core.hooksPath=/dev/null commit -qm baseline

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT HUP INT TERM

REAL_GIT="$(command -v git)"
cat > "$MOCK_BIN_DIR/git" <<MOCKEOF
#!/usr/bin/env bash
if [[ "\$1" == "diff" && "\$2" == "--cached" ]]; then
  if [[ "\${PRE_COMMIT_TEST_GIT_ERROR:-}" == all ||
        ( "\${PRE_COMMIT_TEST_GIT_ERROR:-}" == lint && "\$*" == *--diff-filter=* ) ]]; then
    echo "fatal: synthetic index read error" >&2
    exit 128
  fi
  if [[ "\$*" == *--diff-filter=* ]]; then
    # Model Git's exclusion of renamed/copied files unless requested.
    for arg in "\$@"; do
      [[ "\$arg" != --diff-filter=* ]] || filter="\${arg#--diff-filter=}"
    done
    [[ "\$filter" == *"\${PRE_COMMIT_TEST_STATUS:-A}"* ]] || exit 0
  fi
  printf '%s\n' "\${PRE_COMMIT_TEST_STAGED_PATH-}"
  exit 0
fi
exec "$REAL_GIT" "\$@"
MOCKEOF
chmod +x "$MOCK_BIN_DIR/git"

PASS=0
FAIL=0

pass() {
  echo "PASS: $1"
  ((PASS++)) || true
}

fail() {
  echo "FAIL: $1"
  ((FAIL++)) || true
}

run_case() {
  local name="$1"
  local relative_fixture="$2"
  local status="$3"
  local fixture="$REPO_ROOT/$relative_fixture"
  local output
  local exit_code

  cat > "$fixture" <<'FIXTUREEOF'
/* eslint no-unused-vars: "error" */
const deliberatelyUnusedPreCommitProbe = 'this must fail lint';
FIXTUREEOF
  git -C "$REPO_ROOT" add "$relative_fixture"
  # The original bug accepts this unstaged correction.
  printf 'export const corrected = true;\n' > "$fixture"

  output=$(
    cd "$REPO_ROOT" &&
      PRE_COMMIT_TEST_STAGED_PATH="$relative_fixture" \
      PRE_COMMIT_TEST_STATUS="$status" \
      PATH="$MOCK_BIN_DIR:$PATH" \
      sh scripts/pre-commit.sh 2>&1
  )
  exit_code=$?
  rm -f "$fixture"
  git -C "$REPO_ROOT" rm -q --cached "$relative_fixture"

  if [[ "$exit_code" -eq 0 ]]; then
    fail "$name — hook rejects deliberate no-unused-vars violation"
    echo "$output" | sed 's/^/    /'
    return
  fi
  pass "$name — hook exits non-zero for deliberate no-unused-vars violation"

  if [[ "$output" == *"deliberatelyUnusedPreCommitProbe"* ]]; then
    pass "$name — failure comes from the deliberate unused variable"
  else
    fail "$name — output did not identify the deliberate unused variable"
    echo "$output" | sed 's/^/    /'
  fi
}

run_case "renamed api-server file" \
  "artifacts/api-server/src/__pre_commit_lint_probe.ts" R
run_case "copied mockup-sandbox file" \
  "artifacts/mockup-sandbox/src/__pre_commit_lint_probe.ts" C

# Byte-for-byte preservation includes the index itself (not just its tree),
# tracked/unstaged files, and untracked work. atime changes are not content.
fingerprint() {
  (
    cd "$REPO_ROOT" || exit
    sha256sum .git/index
    find . -path './.git' -prune -o -path '*/node_modules' -prune -o -type f -print0 |
      sort -z | xargs -0 sha256sum
  )
}

snapshot_case() {
  local name="$1" expected="$2" before after output rc
  before=$(fingerprint)
  output=$(cd "$REPO_ROOT" && sh scripts/pre-commit.sh 2>&1)
  rc=$?
  after=$(fingerprint)
  if [[ "$rc" -eq "$expected" && ( "$expected" -eq 0 || "$output" == *stagedUnused* ) ]]; then
    pass "$name — exit $expected with expected lint result"
  else fail "$name — exit $rc, expected $expected"; printf '%s\n' "$output"; fi
  if [[ "$before" == "$after" ]]; then pass "$name — index and worktree bytes preserved"
  else fail "$name — developer work changed"; fi
}

# Keep the same routing but make a small, real-ESLint package for success cases;
# full package lint failure integration is exercised above.
node - "$REPO_ROOT/artifacts/mockup-sandbox/package.json" <<'NODE'
const fs = require("node:fs");
const path = process.argv[2];
const pkg = JSON.parse(fs.readFileSync(path, "utf8"));
pkg.scripts.lint = "eslint . --ext .ts,.tsx";
fs.writeFileSync(path, JSON.stringify(pkg));
NODE
PROBE="artifacts/mockup-sandbox/src/probe.ts"
printf 'export const valid = true;\n' > "$REPO_ROOT/$PROBE"
git -C "$REPO_ROOT" add artifacts/mockup-sandbox
printf 'untracked developer work\n' > "$REPO_ROOT/untracked.txt"
snapshot_case "clean staged snapshot" 0
printf 'const unstagedUnused = true;\n' > "$REPO_ROOT/$PROBE"
snapshot_case "unstaged violation cannot fail valid staged source" 0
printf 'const stagedUnused = true;\n' > "$REPO_ROOT/$PROBE"
git -C "$REPO_ROOT" add "$PROBE"
printf 'export const corrected = true;\n' > "$REPO_ROOT/$PROBE"
snapshot_case "staged violation cannot hide behind unstaged correction" 1

# Staged configuration must win over an unstaged rule relaxation.
printf 'module.exports = {root:true, parserOptions:{ecmaVersion:2022,sourceType:"module"}, rules:{"no-unused-vars":"error"}};\n' \
  > "$REPO_ROOT/artifacts/mockup-sandbox/.eslintrc.cjs"
git -C "$REPO_ROOT" add artifacts/mockup-sandbox/.eslintrc.cjs
printf 'module.exports = {root:true, parserOptions:{ecmaVersion:2022,sourceType:"module"}};\n' \
  > "$REPO_ROOT/artifacts/mockup-sandbox/.eslintrc.cjs"
snapshot_case "staged configuration rejects violation" 1

# Package scripts and workspace imports must also come from the index.
printf '{"name":"@workspace/mockup-sandbox","scripts":{"lint":"true"}}\n' \
  > "$REPO_ROOT/artifacts/mockup-sandbox/package.json"
snapshot_case "unstaged package script cannot bypass staged lint" 1
rm "$REPO_ROOT/artifacts/mockup-sandbox/node_modules"
mkdir -p "$REPO_ROOT/artifacts/mockup-sandbox/node_modules/@workspace"
ln -s "$SOURCE_ROOT/artifacts/mockup-sandbox/node_modules/.bin" \
  "$REPO_ROOT/artifacts/mockup-sandbox/node_modules/.bin"
ln -s "$SOURCE_ROOT/artifacts/mockup-sandbox/node_modules/@typescript-eslint" \
  "$REPO_ROOT/artifacts/mockup-sandbox/node_modules/@typescript-eslint"
ln -s "$SOURCE_ROOT/artifacts/mockup-sandbox/node_modules/eslint" \
  "$REPO_ROOT/artifacts/mockup-sandbox/node_modules/eslint"
ln -s ../../../../lib/db "$REPO_ROOT/artifacts/mockup-sandbox/node_modules/@workspace/db"
printf 'module.exports = {"no-unused-vars":"error"};\n' > "$REPO_ROOT/lib/db/rules.cjs"
printf 'module.exports = {root:true, parserOptions:{ecmaVersion:2022,sourceType:"module"}, rules:require("@workspace/db/rules.cjs")};\n' \
  > "$REPO_ROOT/artifacts/mockup-sandbox/.eslintrc.cjs"
git -C "$REPO_ROOT" add lib/db/rules.cjs artifacts/mockup-sandbox/.eslintrc.cjs
printf 'module.exports = {};\n' > "$REPO_ROOT/lib/db/rules.cjs"
snapshot_case "workspace dependency resolves staged shared configuration" 1

# Reset only this disposable fixture before the control-flow matrix.
git -C "$REPO_ROOT" reset --hard -q HEAD

# Isolated pnpm shim: no index mutation, dependency install, or code generation.
# Real lint integration above remains in place; these cases test hook control
# flow, including failures that occur before lint can run.
CONTROL_BIN="$TMP_DIR/control-bin"
mkdir -p "$CONTROL_BIN"
cat > "$CONTROL_BIN/pnpm" <<'MOCKEOF'
#!/usr/bin/env bash
if [[ -n "${PRE_COMMIT_TEST_WAIT:-}" ]]; then
  exec node -e '
    require("node:fs").writeFileSync(process.env.PRE_COMMIT_TEST_WAIT, process.cwd()+"\n"+process.pid);
    process.on("SIGTERM", () => {});
    setInterval(() => {}, 1000);
  '
fi
printf '%s\n' "$*" >> "${PRE_COMMIT_TEST_CALLS:?}"
if [[ "$*" == codegen:check ]]; then
  exit "${PRE_COMMIT_TEST_CODEGEN_EXIT:-0}"
fi
exit "${PRE_COMMIT_TEST_LINT_EXIT:-0}"
MOCKEOF
chmod +x "$CONTROL_BIN/pnpm"

control_case() {
  local name="$1" expected="$2" path="$3" status="$4" git_error="$5"
  local codegen_exit="$6" lint_exit="$7" expected_call="$8" expected_message="$9"
  local output exit_code
  : > "$TMP_DIR/calls"
  output=$(cd "$REPO_ROOT" &&
    PRE_COMMIT_TEST_STAGED_PATH="$path" PRE_COMMIT_TEST_STATUS="$status" \
    PRE_COMMIT_TEST_GIT_ERROR="$git_error" PRE_COMMIT_TEST_CODEGEN_EXIT="$codegen_exit" \
    PRE_COMMIT_TEST_LINT_EXIT="$lint_exit" PRE_COMMIT_TEST_CALLS="$TMP_DIR/calls" \
    PATH="$CONTROL_BIN:$MOCK_BIN_DIR:$PATH" sh scripts/pre-commit.sh 2>&1)
  exit_code=$?
  if [[ "$exit_code" -eq "$expected" && "$output" == *"$expected_message"* ]] &&
     { [[ -z "$expected_call" ]] || grep -qFx -- "$expected_call" "$TMP_DIR/calls"; }; then
    pass "$name"
  else
    fail "$name (exit $exit_code, expected $expected)"
    printf '%s\n' "$output" | sed 's/^/    /'
    cat "$TMP_DIR/calls"
  fi
  if [[ -z "$expected_call" && -s "$TMP_DIR/calls" ]]; then
    fail "$name — unexpectedly ran pnpm"
  fi
}

for path in lib/api-spec/openapi.yaml \
  lib/api-client-react/src/generated/probe.ts lib/api-zod/src/generated/probe.ts; do
  control_case "codegen failure blocks $path" 1 "$path" A "" 42 0 \
    "codegen:check" "Codegen check failed"
done
control_case "index read failure blocks before checks" 1 "" A all 0 0 "" "Cannot read staged files"
control_case "lint index read failure blocks" 1 "artifacts/api-server/src/probe.ts" A lint 0 0 "" \
  "Cannot read staged lint candidates"

for status in R C; do
  control_case "$status api-server file is linted" 1 "artifacts/api-server/src/probe.ts" "$status" "" 0 1 \
    "--filter @workspace/api-server run lint" "Linting artifacts/api-server"
  control_case "$status parts-id file is linted" 1 "artifacts/parts-id/probe.tsx" "$status" "" 0 1 \
    "--filter @workspace/parts-id run lint" "Linting artifacts/parts-id"
  control_case "$status mockup file is linted" 1 "artifacts/mockup-sandbox/src/probe.tsx" "$status" "" 0 1 \
    "--filter @workspace/mockup-sandbox run lint" "Linting artifacts/mockup-sandbox"
  control_case "$status shared library file is linted" 1 "lib/db/src/probe.ts" "$status" "" 0 1 \
    "run lint:libs" "Linting lib/"
done
control_case "empty index passes without checks" 0 "" A "" 0 0 "" ""
control_case "documentation-only commit passes without checks" 0 "README.md" A "" 0 0 "" ""
control_case "successful lint permits commit" 0 "artifacts/api-server/src/probe.ts" M "" 0 0 \
  "--filter @workspace/api-server run lint" "Linting artifacts/api-server"
control_case "successful codegen permits commit" 0 "lib/api-spec/openapi.yaml" A "" 0 0 \
  "codegen:check" ""

# Controlled interruption of a lint process that ignores TERM. The hook must
# kill its process group and remove its checkout without modifying user bytes.
printf 'export const interruptProbe = true;\n' > "$REPO_ROOT/artifacts/api-server/src/interrupt.ts"
git -C "$REPO_ROOT" add artifacts/api-server/src/interrupt.ts
before=$(fingerprint)
(
  cd "$REPO_ROOT" || exit
  export PRE_COMMIT_TEST_WAIT="$TMP_DIR/ready"
  export PATH="$CONTROL_BIN:$PATH"
  exec sh scripts/pre-commit.sh
) > "$TMP_DIR/interruption.out" 2>&1 &
hook_pid=$!
for ((attempt=0; attempt<200; attempt++)); do
  [[ -s "$TMP_DIR/ready" ]] && break
  sleep 0.05
done
if [[ -s "$TMP_DIR/ready" ]]; then
  snapshot=$(head -n1 "$TMP_DIR/ready")
  lint_pid=$(tail -n1 "$TMP_DIR/ready")
  kill -TERM "$hook_pid"
  wait "$hook_pid"; rc=$?
  after=$(fingerprint)
  if [[ "$rc" -eq 143 && "$before" == "$after" ]]; then
    pass "interruption — nonzero exit and unchanged index/worktree bytes"
  else fail "interruption — exit $rc or developer bytes changed"; fi
  # A container's PID 1 may retain a dead grandchild briefly as a zombie.
  # Distinguish that terminated process from a surviving lint workload.
  lint_state=$(ps -o stat= -p "$lint_pid" 2>/dev/null || true)
  if [[ ! -d "$snapshot" && ( -z "$lint_state" || "$lint_state" == Z* ) ]]; then
    pass "interruption — checkout and TERM-resistant lint process cleaned up"
  else
    fail "interruption — temporary checkout or lint process survived"
    printf '    checkout=%s exists=%s lint_pid=%s state=%s\n' "$snapshot" \
      "$([[ -d "$snapshot" ]] && echo yes || echo no)" "$lint_pid" "$lint_state"
    cat "$TMP_DIR/interruption.out"
  fi
else
  kill -TERM "$hook_pid" 2>/dev/null || true
  wait "$hook_pid"
  fail "interruption — lint did not become ready"
  cat "$TMP_DIR/interruption.out"
fi

echo ""
echo "Results: ${PASS} passed, ${FAIL} failed."
if [[ "$FAIL" -gt 0 ]]; then
  exit 1
fi
exit 0