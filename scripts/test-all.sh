#!/usr/bin/env bash
set -uo pipefail

# ── Serialization lock ────────────────────────────────────────────────────────
# The three suites share run-specific result and manifest paths; concurrent
# invocations would contend for CPU (making budgets lie). Re-exec under the
# crash-safe serial lock so concurrent runs queue instead of racing.
# The lock wrapper exports ownership context. Only accept that context when
# the owner is live and the lock file still identifies that exact owner.
# IMPORTANT: everything below — including the outer watchdog budget — only
# starts AFTER the lock is acquired, so queue-wait time is never counted
# against any budget.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
HELD_RESOURCES=",${SERIAL_LOCK_HELD_RESOURCES:-},"

has_valid_lock_context() {
  local owner_pid="${SERIAL_LOCK_HELD_PID:-}"
  local owner_token="${SERIAL_LOCK_HELD_TOKEN:-}"
  local lock_file="${SERIAL_LOCK_FILE:-}"
  local file_pid file_start_ticks file_token file_resource process_stat process_start_ticks
  local -a process_fields

  [[ "$HELD_RESOURCES" == *,global,* ||
     "$HELD_RESOURCES" == *,shared-test-results,* ]] || return 1
  [[ "$owner_pid" =~ ^[1-9][0-9]*$ && -n "$owner_token" && -n "$lock_file" ]] || return 1
  kill -0 "$owner_pid" 2>/dev/null || return 1
  [[ -r "$lock_file" ]] || return 1

  {
    IFS= read -r file_pid || return 1
    IFS= read -r _ || return 1
    IFS= read -r _ || return 1
    IFS= read -r file_start_ticks || return 1
    IFS= read -r file_token || return 1
    IFS= read -r _ || return 1
    IFS= read -r _ || return 1
    IFS= read -r _ || return 1
    IFS= read -r file_resource || file_resource=""
  } < "$lock_file"
  [[ "$file_pid" == "$owner_pid" &&
     "$file_start_ticks" =~ ^[0-9]+$ &&
     "$file_token" == "$owner_token" ]] || return 1

  # Older lock files do not have an explicit resource field. Accept those
  # only when their canonical path identifies one of the two supported locks.
  if [[ -z "$file_resource" ]]; then
    case "$lock_file" in
      "${SCRIPT_ROOT}/.local/serial.lock") file_resource="global" ;;
      "${SCRIPT_ROOT}/.local/serial-shared-test-results.lock") file_resource="shared-test-results" ;;
      *) return 1 ;;
    esac
  fi
  case "$file_resource" in
    global) [[ "$HELD_RESOURCES" == *,global,* ]] || return 1 ;;
    shared-test-results) [[ "$HELD_RESOURCES" == *,shared-test-results,* ]] || return 1 ;;
    *) return 1 ;;
  esac

  # A live PID can be reused after its original owner exits. Compare the
  # process start tick recorded by serial-lock with the current /proc entry.
  process_stat="$(cat "/proc/${owner_pid}/stat" 2>/dev/null)" || return 1
  process_stat="${process_stat##*) }"
  read -r -a process_fields <<< "$process_stat"
  process_start_ticks="${process_fields[19]:-}"
  [[ "$process_start_ticks" == "$file_start_ticks" ]]
}

if ! has_valid_lock_context; then
  # The serial-lock wrapper has its own reentrancy shortcut. Do not pass
  # rejected ownership claims into it, or an invalid matching label could
  # make that shortcut re-enter this script without acquiring the lock.
  exec env \
    -u SERIAL_LOCK_HELD_PID \
    -u SERIAL_LOCK_HELD_RESOURCES \
    -u SERIAL_LOCK_HELD_TOKEN \
    -u SERIAL_LOCK_FILE \
    -u SERIAL_LOCK_INHERITED_FILE \
    -u SERIAL_LOCK_WAIT_SECS \
    -u SERIAL_LOCK_ACQUIRED_AT \
    -u SERIAL_LOCK_RESOURCE \
    -u SERIAL_LOCK_PRIORITY \
    -u OWNED_WORKER_LEASE \
    -u OWNED_WORKER_TOKEN \
    -u OWNED_WORKER_STALE_MS \
    node "${SCRIPT_DIR}/serial-lock.mjs" --resource shared-test-results --priority 2 -- bash "${BASH_SOURCE[0]}" "$@"
fi
echo "[test-all] serialized run — lock held (waited ${SERIAL_LOCK_WAIT_SECS:-0}s in queue; budgets start now)."

# ── Suite definitions: name:pnpm-filter:budget-seconds:runner ────────────────
# runner: jest | vitest
SUITES=(
  # Budget rationale: ~25-30s idle, but validation runs execute ~10 checks
  # (typechecks, lint, coverage, jest suites) concurrently and measured wall
  # time reached 90s+ under that contention (observed 90.16s overrun of the
  # old 90s budget). 180s is ~2× the loaded ceiling.
  "mockup-sandbox:./artifacts/mockup-sandbox:180:vitest"
  # Budget rationale: the full jest suite completes in ~70-120s on an idle
  # machine, but validation runs share CPU with three dev-server workflows and
  # measured wall time reached 150s+ under that load. 300s is ~2× the loaded
  # ceiling; a genuine hang still fails fast enough to be useful.
  "parts-id:./artifacts/parts-id:300:jest"
  # Budget rationale: ~60-90s idle, but observed >120s under validation-run
  # CPU contention (dev servers running concurrently). 240s is ~2× the loaded
  # ceiling. The old 600s budget was sized for DB-hang scenarios that no
  # longer apply.
  "api-server:./artifacts/api-server:240:jest"
)

# Total outer wall-clock cap (18 min).
TOTAL_BUDGET_SECONDS="${TEST_ALL_TOTAL_BUDGET_SECONDS:-1080}"
WATCHDOG_GRACE_SECONDS="${TEST_ALL_WATCHDOG_GRACE_SECONDS:-15}"

if ! [[ "$TOTAL_BUDGET_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  echo "[test-all] ERROR: TEST_ALL_TOTAL_BUDGET_SECONDS must be a positive integer." >&2
  exit 2
fi
if ! [[ "$WATCHDOG_GRACE_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
  echo "[test-all] ERROR: TEST_ALL_WATCHDOG_GRACE_SECONDS must be a positive integer." >&2
  exit 2
fi

# ── Helpers ───────────────────────────────────────────────────────────────────
timestamp_ms() {
  date +%s%3N 2>/dev/null || echo "0"
}

# The watchdog records the currently running command so it can terminate only
# this harness's process tree. Killing process group 0 would also terminate an
# enclosing validation runner when this script is launched from one.
RUNTIME_DIR="$(mktemp -d "${TMPDIR:-/tmp}/test-all-${BASHPID}.XXXXXX")"
RUN_ID="$(basename "$RUNTIME_DIR")"
DIAGNOSTICS_ROOT="${TEST_ALL_DIAGNOSTICS_ROOT:-/tmp}"
DIAGNOSTICS_DIR="${DIAGNOSTICS_ROOT}/test-all-diagnostics-${RUN_ID}"
RESULTS_DIR="$DIAGNOSTICS_DIR"
JSON_DIR="$RESULTS_DIR"
MANIFEST_FILE="${RESULTS_DIR}/manifest.json"
TIMEOUT_REPORT_FILE="${DIAGNOSTICS_DIR}/timeout-report.txt"
CURRENT_PID_FILE="${RUNTIME_DIR}/current-pid"
mkdir -p "$DIAGNOSTICS_DIR"

# Each command has an independent subreaper watchdog. It remains alive when
# its command leader exits, so TERM-time reparenting cannot escape cleanup.
HARNESS_DEADLINE=$(( SECONDS + TOTAL_BUDGET_SECONDS ))
# Bindings and output are immutable per command. Keep them outside disposable
# runtime scratch, with the ancestor that must still finalize this harness.
OWNERSHIP_DIR="${DIAGNOSTICS_DIR}/ownership"
if [[ -n "${OWNED_WORKER_PARENT_STATE:-}" ]]; then
  OWNERSHIP_DIR="$(dirname "$OWNED_WORKER_PARENT_STATE")/harness-${RUN_ID}"
fi
mkdir -m 700 "$OWNERSHIP_DIR"
printf '%s\n' "$OWNERSHIP_DIR" > "${DIAGNOSTICS_DIR}/ownership-directory"
OWNED_COMMAND_SEQUENCE=0

# Clean up the watchdog whenever we exit normally.
cleanup_runtime() {
  # EXIT also runs after an interrupted wait. Never discard the private
  # directory while a runner, publisher, or reporter still owns its files.
  local current_pid
  current_pid="$(cat "$CURRENT_PID_FILE" 2>/dev/null || true)"
  if [[ "$current_pid" =~ ^[1-9][0-9]*$ ]]; then
    kill -TERM "$current_pid" 2>/dev/null || true
    local cleanup_deadline=$(( SECONDS + 2 * WATCHDOG_GRACE_SECONDS + 12 ))
    while kill -0 "$current_pid" 2>/dev/null && (( SECONDS < cleanup_deadline )); do
      sleep 0.05
    done
    if ! kill -0 "$current_pid" 2>/dev/null; then
      wait "$current_pid" 2>/dev/null || true
    fi
  fi
  # Unknown supervisor state is evidence, not disposable scratch.
  if [[ ! -f "$CURRENT_PID_FILE" ]]; then
    rm -rf "$RUNTIME_DIR"
  else
    echo "[test-all] ERROR: cleanup unconfirmed; retained runtime state: $RUNTIME_DIR" >&2
  fi
}
trap cleanup_runtime EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

run_owned() {
  local label="$1"
  shift
  local remaining=$(( HARNESS_DEADLINE - SECONDS ))
  if (( remaining <= 0 )); then
    echo "[test-all] ERROR: outer wall-clock cap expired during ${label}." >&2
    return 124
  fi
  OWNED_COMMAND_SEQUENCE=$(( OWNED_COMMAND_SEQUENCE + 1 ))
  local ownership_pointer="${OWNERSHIP_DIR}/command-${OWNED_COMMAND_SEQUENCE}"
  OWNED_WORKER_STATE_ROOT="${OWNERSHIP_DIR}/workers" OWNED_COMMAND_STATE_POINTER="$ownership_pointer" \
    node "${SCRIPT_DIR}/owned-command.mjs" "$((remaining * 1000))" \
      "$((WATCHDOG_GRACE_SECONDS * 1000))" "$@" &
  local child_pid=$!
  printf '%s\n' "$child_pid" > "$CURRENT_PID_FILE"

  local exit_code=0
  wait "$child_pid" || exit_code=$?

  if [[ "$exit_code" -eq 124 ]]; then
    rm -f "$CURRENT_PID_FILE"
    echo "[test-all] ERROR: outer wall-clock cap expired during ${label}; terminating the stalled process tree." >&2
    return 124
  fi
  if [[ "$exit_code" -ne 4 ]]; then rm -f "$CURRENT_PID_FILE"; fi
  return "$exit_code"
}

run_preflight_phase() {
  local phase="$1"
  shift

  local exit_code=0
  set +e
  run_owned "$phase" "$@"
  exit_code=$?
  set -e

  if [ "$exit_code" -eq 0 ]; then
    return 0
  fi

  local timed_out=false
  local status=FAILED
  if [ "$exit_code" -eq 124 ]; then
    timed_out=true
    status=TIMED_OUT
  fi

  # Keep setup failures fail-closed and machine-readable. Package suites have
  # not been entered when this helper runs, so the report must make that
  # evidence explicit rather than leaving consumers to infer it from missing
  # result files.
  if [[ -n "${VALIDATION_SETUP_REPORT_FILE:-}" ]]; then
    printf '%s\n' \
      "[test-all] PREFLIGHT_REPORT phase=\"${phase}\" status=${status} exit-status=${exit_code} timeout=${timed_out} suite-started=false child-status=${exit_code}" \
      > "$VALIDATION_SETUP_REPORT_FILE"
  fi
  echo "[test-all] PREFLIGHT_REPORT phase=\"${phase}\" status=${status} exit-status=${exit_code} timeout=${timed_out} suite-started=false child-status=${exit_code}" >&2
  echo "" >&2
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >&2
  echo "  Validation Setup Summary" >&2
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >&2
  echo "  SETUP_${status}  ${phase}" >&2
  echo "    child-status=${exit_code}  timeout=${timed_out}  suite-started=false" >&2
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >&2
  if [ "$timed_out" = true ]; then
    exit 124
  fi
  echo "[test-all] ERROR: ${phase} failed (exit code ${exit_code})." >&2
  exit "$exit_code"
}

# Ensure generated API clients are present and current before any suite reads
# them. codegen:ensure is itself idempotent and file-locked (see
# lib/api-spec/scripts/ensure-codegen.mjs), so this cannot race a concurrent
# dev-workflow boot; running it here while we hold the serial lock also means
# no other test run can observe a mid-regeneration state.
run_preflight_phase \
  "codegen:ensure preflight" \
  pnpm --filter @workspace/api-spec run codegen:ensure

# Keep the API Jest wrapper's focused/full-run selection contract exercised by
# the canonical workspace test command.
run_preflight_phase \
  "API suite-floor preflight" \
  node scripts/test/api-suite-floor-contract.test.mjs

# ── Run suites ────────────────────────────────────────────────────────────────
declare -A RESULTS
declare -A WALL_CLOCKS

MANIFEST_ENTRIES=()

for entry in "${SUITES[@]}"; do
  IFS=: read -r name filter budget runner <<< "$entry"
  json_file="${JSON_DIR}/jest-results-${name}.json"
  json_staging_file="${JSON_DIR}/jest-results-${name}.json.staging"
  rm -f "$json_file" "$json_staging_file"

  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  Running: $name  (budget: ${budget}s, runner: ${runner})"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

  # Never let a prior invocation satisfy the report if this child exits
  # successfully without producing a fresh result artifact.
  rm -f "$json_file"
  start_ms=$(timestamp_ms)

  set +e
  # --kill-after=15s: if the runner doesn't exit after SIGTERM within 15s,
  # send SIGKILL to guarantee the process is forcibly terminated.
  if [ "$runner" = "vitest" ]; then
    # Vitest: pass flags directly to the binary so pnpm's arg pass-through
    # does not swallow --outputFile.  Also redirect stderr so JSON is clean.
    run_owned "suite ${name}" timeout --kill-after=15s "${budget}s" \
      pnpm --filter "$filter" exec vitest run \
        --reporter=json \
        --outputFile="${json_staging_file}" \
      2>&1
  else
    # Jest: standard --json --outputFile pass-through via pnpm run test
    run_owned "suite ${name}" timeout --kill-after=15s "${budget}s" \
      pnpm --filter "$filter" run test -- \
        --json \
        --outputFile="${json_staging_file}" \
      2>&1
  fi
  exit_code=$?
  # The suite budget applies to runner execution, not result publication.
  # Publication remains bounded by run_owned and the whole-harness deadline.
  end_ms=$(timestamp_ms)
  wall_ms=$(( end_ms - start_ms ))
  # timeout --kill-after exits 124 for SIGTERM and 137 for SIGKILL;
  # treat both as TIMED_OUT.
  if [ "$exit_code" -eq 137 ]; then exit_code=124; fi
  set -e

  # Never let a runner's partial output become report evidence. The publisher
  # parses the staging file, stamps the current run ID, and renames it into
  # place atomically. Missing or invalid output remains absent so the report
  # can classify the suite as unavailable instead of treating it as passed.
  publish_exit=1
  if [ -f "$json_staging_file" ]; then
    set +e
    run_owned "publication ${name}" node "${SCRIPT_DIR}/publish-test-result.mjs" \
      "$json_staging_file" "$json_file" "$RUN_ID" "$name"
    publish_exit=$?
    set -e
    if [ "$publish_exit" -eq 124 ]; then
      exit 124
    fi
    if [ "$publish_exit" -ne 0 ]; then
      echo "[test-all] WARNING: could not publish result evidence for ${name}." >&2
    fi
  fi

  if [ "$exit_code" -eq 124 ]; then
    RESULTS[$name]="TIMED_OUT"
  elif [ "$exit_code" -eq 0 ] && [ "$publish_exit" -eq 0 ] && [ -f "$json_file" ] &&
    node -e '
      const data = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
      if (data.success === false || data.numFailedTests > 0 ||
          data.numFailedTestSuites > 0 || (data.numRuntimeErrorTestSuites ?? 0) > 0 ||
          data.numPassedTests + data.numFailedTests === 0) process.exit(1);
    ' "$json_file"; then
    RESULTS[$name]="PASSED"
  else
    RESULTS[$name]="FAILED"
  fi

  WALL_CLOCKS[$name]=$wall_ms

  budget_ms=$(( budget * 1000 ))
  MANIFEST_ENTRIES+=("{\"suite\":\"${name}\",\"runId\":\"${RUN_ID}\",\"jsonPath\":\"${json_file}\",\"startedAtMs\":${start_ms},\"wallClockMs\":${wall_ms},\"budgetMs\":${budget_ms},\"exitCode\":${exit_code}}")
done

# ── Write manifest ────────────────────────────────────────────────────────────
MANIFEST_TMP_FILE="${MANIFEST_FILE}.staging"
{
  printf '[\n'
  first=1
  for entry in "${MANIFEST_ENTRIES[@]}"; do
    if [ "$first" -eq 1 ]; then
      first=0
    else
      printf ',\n'
    fi
    printf '%s' "$entry"
  done
  printf '\n]\n'
} > "$MANIFEST_TMP_FILE"
mv -f "$MANIFEST_TMP_FILE" "$MANIFEST_FILE"

# ── Suite summary ─────────────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Test Suite Summary"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

overall=0
for entry in "${SUITES[@]}"; do
  IFS=: read -r name filter budget runner <<< "$entry"
  result="${RESULTS[$name]:-UNKNOWN}"
  wall_ms="${WALL_CLOCKS[$name]:-0}"
  wall_s=$(( wall_ms / 1000 ))

  if [ "$result" = "PASSED" ]; then
    echo "  PASSED     $name  (${wall_s}s / budget ${budget}s)"
  elif [ "$result" = "TIMED_OUT" ]; then
    echo "  TIMED_OUT  $name  (${wall_s}s / budget ${budget}s)"
    overall=1
  else
    echo "  FAILED     $name  (${wall_s}s / budget ${budget}s)"
    overall=1
  fi
done
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# ── Timeout report ────────────────────────────────────────────────────────────
echo "Generating timeout diagnostic report…"
echo ""
set +e
# The supervisor executes programs, not functions in this parent shell. Keep
# both sides of the pipeline inside its owned process tree and retain pipefail.
run_owned "aggregate report" bash -o pipefail -c \
  'TIMEOUT_REPORT_FILE="$1"; shift; node scripts/test-timeout-report.mjs "$@" 2>&1 | tee "$TIMEOUT_REPORT_FILE"' \
  test-all-report "$TIMEOUT_REPORT_FILE" "$MANIFEST_FILE" \
  --expected-suites=mockup-sandbox,parts-id,api-server
report_exit=$?
set -e

if [ "$report_exit" -ne 0 ]; then
  overall=1
fi
if [ "$report_exit" -eq 124 ]; then
  exit 124
fi

exit $overall
