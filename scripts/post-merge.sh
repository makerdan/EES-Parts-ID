#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ---------------------------------------------------------------------------
# API Server health check — confirm the server is up after every merge and
# automatically restart it if it is not responding.
#
# Worst-case timing budget (must fit within [postMerge] timeoutMs in .replit):
#   DB push (conditional):  90s + FTS check: 15s          = 105s
#   codegen:fix (timeout):                                 = 120s
#   codegen settle poll (max window, early-exit typical):  =  20s
#   GitHub sync:                                           =   5s
#   Health check pass 1:  6 × 2s curl + 5 × 4s sleep      =  32s
#   SVG viewBox sync check (timeout 30s, typical <2s):     =  30s
#   SIGTERM/SIGKILL wait:                                  =  10s
#   Health check pass 2:  6 × 2s curl + 5 × 4s sleep      =  32s
#   SVG viewBox sync check (post-restart, typical <2s):    =  30s
#   Total worst case:                                      = 379s
#   Recommended [postMerge] timeoutMs in .replit:          = 420000 (420s)
# ---------------------------------------------------------------------------

if [[ -n "${PORT:-}" ]]; then
  HEALTH_URL="http://localhost:${PORT}/api/healthz"
else
  echo "[post-merge] WARNING: PORT is not set — falling back to HTTPS proxy URL for health check."
  HEALTH_URL="https://${REPLIT_DEV_DOMAIN}/api/healthz"
fi
MAX_RETRIES=6
SLEEP_SECS=4

is_healthy_api_body() {
  # Parse the response instead of matching a substring: an HTML SPA fallback
  # or {"status":"error"} must never count as backend health.
  printf '%s' "$1" | node -e '
    let body = "";
    process.stdin.on("data", (chunk) => { body += chunk; });
    process.stdin.on("end", () => {
      try {
        const status = JSON.parse(body).status;
        process.exit(status === "ok" || status === "degraded" ? 0 : 1);
      }
      catch { process.exit(1); }
    });
  '
}

# Codegen settle window — see wait_for_codegen_settle below.
#   FLOOR : minimum pause so the file-watcher can notice the codegen writes and
#           *begin* reloading (polling immediately would see the still-up
#           pre-reload process and return before the reload even starts).
#   MAX   : upper bound on the settle window; on a slow container that takes
#           longer than the old fixed 4s to reload, we keep polling up to here.
#   POLL  : interval between health probes inside the settle window.
# All three are env-overridable so a notably slow container can widen the
# window without editing this script (e.g. CODEGEN_SETTLE_MAX_SECS=40).
CODEGEN_SETTLE_FLOOR_SECS="${CODEGEN_SETTLE_FLOOR_SECS:-2}"
CODEGEN_SETTLE_MAX_SECS="${CODEGEN_SETTLE_MAX_SECS:-20}"
CODEGEN_SETTLE_POLL_SECS="${CODEGEN_SETTLE_POLL_SECS:-2}"

# ---------------------------------------------------------------------------
# check_generated_files — detect a partial/missing codegen state left by a
# previously crashed task and emit a clear diagnostic before proceeding.
#
# Orval runs with `clean: true`, so it wipes the generated directories before
# writing.  If a task agent is killed between the wipe and the write the dirs
# are left empty (or missing key sentinel files).  Without this guard the
# failure surfaces as cryptic TypeScript import errors on the next run, with no
# indication that a codegen crash was the root cause.
#
# The function checks the complete generated-output inventory shared with
# codegen:check and ensure-codegen. It covers every generated source file,
# required barrel, non-empty generated directory, unexpected file, and (when
# running inside the repository) untracked generated file.
#
# Returns:
#   0 — the complete generated-output inventory is valid
#   1 — one or more outputs are missing, empty, unexpected, or untracked
#
# The caller decides what to do; post-merge uses this for:
#   • pre-flight: warn that codegen was interrupted before re-running it
#   • post-flight: assert that codegen has fixed the state, exit 1 if not
# ---------------------------------------------------------------------------
check_generated_files() {
  local output
  if output=$(GENERATED_OUTPUT_ROOT="${GENERATED_OUTPUT_ROOT:-$PWD}" \
    node "$SCRIPT_DIR/../lib/api-spec/scripts/check-generated-output.mjs" 2>&1); then
    echo "$output"
    return 0
  fi
  echo "$output"
  return 1
}

check_api_health() {
  local label="$1"
  echo "[post-merge] Starting API health check ($label) — up to ${MAX_RETRIES} attempts..."
  for i in $(seq 1 "$MAX_RETRIES"); do
    echo "[post-merge] Health check attempt ${i}/${MAX_RETRIES}: GET ${HEALTH_URL}"
    BODY=$(curl -s --max-time 2 "$HEALTH_URL" 2>/dev/null || true)
    # Require both a successful response and the exact expected JSON body.
    if is_healthy_api_body "$BODY"; then
      echo "[post-merge] API Server is healthy."
      return 0
    fi
    echo "[post-merge] Not healthy yet (body=${BODY:-<no response>})."
    # Skip sleeping after the last attempt to avoid adding unnecessary delay.
    if [ "$i" -lt "$MAX_RETRIES" ]; then
      sleep "$SLEEP_SECS"
    fi
  done
  return 1
}

# ---------------------------------------------------------------------------
# wait_for_codegen_settle — replaces the old fixed 4s sleep after codegen.
#
# The dev server's file watcher reloads when codegen writes new generated
# files.  A fixed sleep is fragile: on a fast container it wastes time, and on
# a slow one (large codegen write, loaded container) the reload can still be
# in progress when the sleep ends, so the first health-check pass catches the
# server mid-reload, fails, and needlessly kills + restarts it.
#
# Instead we sleep a short floor (so the watcher has time to notice the writes
# and *begin* reloading) and then poll the health endpoint, returning as soon
# as the server responds — up to CODEGEN_SETTLE_MAX_SECS.  Fast containers
# proceed in ~2s; slow ones get the extra time they need before the real
# health check runs.  Always returns 0: this is a best-effort pre-warm, and
# the authoritative gate is the health-check pass that follows.
# ---------------------------------------------------------------------------
wait_for_codegen_settle() {
  echo "[post-merge] Settling ${CODEGEN_SETTLE_FLOOR_SECS}s so the file-watcher can begin reloading after codegen..."
  sleep "$CODEGEN_SETTLE_FLOOR_SECS"

  local waited="$CODEGEN_SETTLE_FLOOR_SECS"
  while [ "$waited" -lt "$CODEGEN_SETTLE_MAX_SECS" ]; do
    local body
    body=$(curl -s --max-time 2 "$HEALTH_URL" 2>/dev/null || true)
    if is_healthy_api_body "$body"; then
      echo "[post-merge] API Server responsive after ~${waited}s — codegen settle complete."
      return 0
    fi
    sleep "$CODEGEN_SETTLE_POLL_SECS"
    waited=$((waited + CODEGEN_SETTLE_POLL_SECS))
  done
  echo "[post-merge] Settle window (${CODEGEN_SETTLE_MAX_SECS}s) elapsed without a healthy response — proceeding to health check anyway."
  return 0
}

# ---------------------------------------------------------------------------
# run_viewbox_sync_check — run the SVG viewBox sync Jest test against the
# live local API server, with EXPO_PUBLIC_API_BASE set explicitly so the
# check can never be silently skipped by a missing env var.
#
# Wraps the Jest invocation in `timeout 30` so a slow server boot cannot
# produce a silent CI hang.  A 404 response (no floor plan uploaded yet) is
# treated as a skip by the test itself; any other non-zero exit is a hard
# failure that prints a fix hint before propagating the error.
# ---------------------------------------------------------------------------
run_viewbox_sync_check() {
  local api_base
  if [[ -n "${PORT:-}" ]]; then
    api_base="http://localhost:${PORT}/api"
  else
    api_base="https://${REPLIT_DEV_DOMAIN}/api"
  fi
  echo "[post-merge] Running SVG viewBox sync check (EXPO_PUBLIC_API_BASE=${api_base})..."
  local viewbox_output viewbox_exit
  viewbox_exit=0
  viewbox_output=$(EXPO_PUBLIC_API_BASE="$api_base" \
    timeout 30 pnpm --filter @workspace/parts-id exec jest \
      --testPathPatterns=svgViewBoxApiSync --passWithNoTests 2>&1) || viewbox_exit=$?
  echo "$viewbox_output" | sed 's/^/[post-merge][viewbox-sync] /'
  if [[ "$viewbox_exit" -eq 124 ]]; then
    echo "[post-merge] ERROR: SVG viewBox sync check timed out after 30s — ensure the API server is reachable."
    return 1
  elif [[ "$viewbox_exit" -ne 0 ]]; then
    echo "[post-merge] ERROR: SVG viewBox sync check failed — SVG_VIEWBOX_W/H in mapViewport.ts may not match the server SVG."
    echo "[post-merge] Fix: update SVG_VIEWBOX_W / SVG_VIEWBOX_H in artifacts/parts-id/utils/mapViewport.ts to match the server viewBox, then rebuild (npx expo export -p web) and commit."
    return 1
  fi
  echo "[post-merge] SVG viewBox sync check passed."
}

# ---------------------------------------------------------------------------
# check_sibling_services — warn-only liveness probes for the two non-API
# services. Both are probed through their proxy domains because their local
# PORT values are dynamic and not visible to this script:
#   • mockup-sandbox Vite server:  https://$REPLIT_DEV_DOMAIN/__mockup/@vite/client
#   • Expo dev server:             https://$REPLIT_EXPO_DEV_DOMAIN/status
#     (returns "packager-status:running" — a genuine dev-server response,
#     not an SPA HTML fallback, so it cannot lie).
# Warn-only by design: the workflow supervisor owns restarts for these
# services, and a transient blip here must not fail the whole merge. Budget:
# at most 2 probes × 2 attempts × 4s = 16s added to the post-merge window.
# ---------------------------------------------------------------------------
check_sibling_services() {
  local ok=0
  for attempt in 1 2; do
    canvas_body=$(curl -s --max-time 4 "https://${REPLIT_DEV_DOMAIN}/__mockup/@vite/client" 2>/dev/null || true)
    if [[ "$canvas_body" == *"@vite/client"* ]]; then
      echo "[post-merge] mockup-sandbox Vite server is responding with its Vite client."
      ok=1
      break
    fi
    [ "$attempt" -lt 2 ] && sleep 2
  done
  if [ "$ok" -ne 1 ]; then
    echo "[post-merge] WARNING: mockup-sandbox Vite server did not respond at /__mockup/ — workflow supervisor should restart it."
  fi

  ok=0
  for attempt in 1 2; do
    if curl -s --max-time 4 "https://${REPLIT_EXPO_DEV_DOMAIN}/status" 2>/dev/null | grep -q 'packager-status:running'; then
      echo "[post-merge] Expo dev server is responding (packager-status:running)."
      ok=1
      break
    fi
    [ "$attempt" -lt 2 ] && sleep 2
  done
  if [ "$ok" -ne 1 ]; then
    echo "[post-merge] WARNING: Expo dev server did not report packager-status:running — workflow supervisor should restart it."
  fi
  return 0
}

# ---------------------------------------------------------------------------
# run_github_sync — invoke the protected synchronization helper without
# suppressing its result. Routine post-merge recovery expects the helper's
# policy refusal because direct synchronization is forbidden; verification
# failures and unexpected helper failures must remain visible and stop the
# flow. No branch here performs a write or bypasses the snapshot-PR boundary.
# ---------------------------------------------------------------------------
run_github_sync() {
  local sync_script="${1:-$SCRIPT_DIR/sync-github.sh}"
  local sync_output sync_exit=0

  sync_output=$(bash "$sync_script" 2>&1) || sync_exit=$?
  if [[ -n "$sync_output" ]]; then
    printf '%s\n' "$sync_output" | sed 's/^/[post-merge][github-sync] /'
  fi

  case "$sync_exit" in
    0)
      echo "[post-merge] GitHub synchronization verification completed."
      return 0
      ;;
    2)
      echo "[post-merge] WARNING: GitHub synchronization refused by protected-branch policy; no synchronization evidence was produced. Use the protected snapshot PR flow."
      return 0
      ;;
    3)
      echo "[post-merge] ERROR: GitHub synchronization verification failed; no synchronization evidence was produced. Use the protected snapshot PR flow."
      return 1
      ;;
    *)
      echo "[post-merge] ERROR: GitHub sync helper failed with exit ${sync_exit}; no synchronization evidence was produced."
      return 1
      ;;
  esac
}

# ---------------------------------------------------------------------------
# Capture one full merge range before codegen can create another commit.
# ORIG_HEAD is the pre-merge tip for ordinary merges and multi-commit fast
# forwards. If unavailable, run both syncs conservatively, never HEAD~1.
detect_merge_changes() {
  local before after changed path
  LOCKFILE_CHANGED=true
  SCHEMA_CHANGED=true
  if ! before=$(git --no-optional-locks rev-parse --verify 'ORIG_HEAD^{commit}') ||
     ! after=$(git --no-optional-locks rev-parse --verify 'HEAD^{commit}') ||
     [[ -z "$before" || -z "$after" ]]; then
    echo "[post-merge] WARNING: Cannot determine the full pre-merge revision range; running dependency and schema sync."
    return 0
  fi
  # Disable rename collapsing so moves into or out of a watched path count.
  if ! changed=$(git --no-optional-locks diff --name-only --no-renames "$before" "$after" --); then
    echo "[post-merge] ERROR: Cannot read changes across the full merge range; refusing to skip required sync." >&2
    return 1
  fi
  LOCKFILE_CHANGED=false
  SCHEMA_CHANGED=false
  while IFS= read -r path; do
    case "$path" in
      pnpm-lock.yaml) LOCKFILE_CHANGED=true ;;
      lib/db/src/schema|lib/db/src/schema/*) SCHEMA_CHANGED=true ;;
    esac
  done <<< "$changed"
}

# Main — only runs when the script is executed directly, not sourced.
# This guard allows test scripts to source and unit-test the functions above.
# ---------------------------------------------------------------------------
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  # Post-merge setup runs before workflow reconciliation. A paused API has no
  # live server to probe; do not turn an intentional validation pause into a
  # setup failure or a destructive port sweep. Capture this before codegen can
  # trigger a reload. A probe error takes the strict path rather than skipping
  # verification of a potentially running API.
  API_ACTIVE_AT_ENTRY=true
  if [[ -z "${PORT:-}" ]]; then
    if node "$SCRIPT_DIR/check-post-merge-api-active.mjs"; then
      :
    else
      activity_exit=$?
      if [[ "$activity_exit" -eq 1 ]]; then
        API_ACTIVE_AT_ENTRY=false
        echo "[post-merge] API was paused at entry; live checks will be deferred to workflow reconciliation."
      else
        echo "[post-merge] WARNING: API activity could not be determined; retaining strict live checks."
      fi
    fi
  fi

  # Cleanup: never leave the background install running as an orphan.  On a
  # normal successful run the install has already been wait-ed on before this
  # fires (kill -0 fails, no-op).  On an early abort (exit 1 paths) or an
  # external SIGTERM/SIGINT, the still-running backgrounded install child is
  # terminated so it cannot keep loading the machine after this script is
  # gone.  The `timeout` wrapper forwards the signal to its child process.
  cleanup_background_install() {
    if [[ -n "${INSTALL_PID:-}" ]] && kill -0 "$INSTALL_PID" 2>/dev/null; then
      echo "[post-merge] Cleaning up background install (PID ${INSTALL_PID}) before exit..."
      kill -TERM "$INSTALL_PID" 2>/dev/null || true
    fi
  }
  trap cleanup_background_install EXIT TERM INT

  wait_for_background_install() {
    if [[ -z "${INSTALL_PID:-}" ]]; then
      return 0
    fi

    echo "[post-merge] Waiting for background install (PID ${INSTALL_PID}) before dependency-sensitive steps..."
    local install_exit=0
    wait "$INSTALL_PID" || install_exit=$?
    INSTALL_PID=""

    if [[ "$install_exit" -eq 124 ]]; then
      echo "[post-merge] ERROR: background install timed out after 120s. See /tmp/post-merge-install.log."
      return 1
    elif [[ "$install_exit" -ne 0 ]]; then
      echo "[post-merge] ERROR: background install exited with code ${install_exit}. See /tmp/post-merge-install.log."
      return 1
    fi

    echo "[post-merge] Background install completed successfully."
    return 0
  }

  detect_merge_changes || exit 1

  # Only run pnpm install if the lockfile changed (or the range is unknown).
  # Run it in the background so cleanup and timeout handling remain centralized,
  # then wait for it before any dependency-sensitive work below.
  if [[ "$LOCKFILE_CHANGED" == true ]]; then
    echo "[post-merge] Lockfile changed — installing dependencies in background..."
    timeout 120 sh -c 'CI=true pnpm install --frozen-lockfile' >> /tmp/post-merge-install.log 2>&1 &
    INSTALL_PID=$!
    echo "[post-merge] Install running in background (PID ${INSTALL_PID}). See /tmp/post-merge-install.log for output."
  else
    echo "[post-merge] Lockfile unchanged — skipping install."
  fi

  # Codegen and schema operations resolve workspace dependencies. Never let
  # them run against the pre-merge node_modules after a lockfile change.
  wait_for_background_install || exit 1

  # Only run db push + FTS verification if schema files changed in the merge.
  # drizzle-kit push --force takes ~60s and the FTS index check takes ~15s even
  # with no changes; skipping both when the schema is untouched is critical for
  # staying within the 20s post-merge budget.
  if [[ "$SCHEMA_CHANGED" == true ]]; then
    echo "[post-merge] Schema changed — running db push..."
    timeout 90 env DATABASE_ENV=development pnpm --filter db push --force || {
      DB_EXIT=$?
      if [[ "$DB_EXIT" -eq 124 ]]; then
        echo "[post-merge] ERROR: db push timed out after 90s. Aborting."
      else
        echo "[post-merge] ERROR: db push failed (exit ${DB_EXIT}). Aborting."
      fi
      exit 1
    }

    # Verify the FTS index after every schema push — a missing or drifted
    # inventory_fts_idx would silently break keyword search.
    echo "[post-merge] Verifying FTS index..."
    env DATABASE_ENV=development pnpm --filter @workspace/db run verify-fts || {
      echo "[post-merge] ERROR: FTS index check failed. Run 'pnpm --filter @workspace/db run push-force' to rebuild the index."
      exit 1
    }
    echo "[post-merge] FTS index OK."
  else
    echo "[post-merge] Schema unchanged — skipping db push and FTS check."
  fi

  # Pre-flight: detect a partial/missing/unexpected codegen state left by a
  # previously crashed task agent. Orval uses clean:true, so a mid-run crash
  # wipes the generated dirs and leaves them empty. Without this check the downstream
  # failure (TypeScript import errors) has no obvious cause; naming the problem
  # here makes it immediately actionable.
  if ! check_generated_files; then
    echo "[post-merge] WARNING: Generated output inventory is incomplete or unexpected — a previous codegen run appears to have been interrupted or left stale files. Proceeding with codegen:fix to restore it."
  else
    echo "[post-merge] Pre-flight: generated files present."
  fi

  # Regenerate API client files and auto-commit any drift.
  # codegen:fix runs orval, rebuilds the lib declarations (tsc --build), then
  # commits any changes to the generated directories so a merge that carries a
  # stale generated file is fixed automatically rather than failing post-merge.
  # codegen:check (unchanged) is still used by CI/PR gates.
  #
  # git commit requires a user identity in the container; set it if missing.
  git config --global user.email "post-merge@replit.local" 2>/dev/null || true
  git config --global user.name "Post-Merge Bot" 2>/dev/null || true

  echo "[post-merge] Regenerating API client and auto-committing any drift..."
  timeout 120 node scripts/serial-lock.mjs --resource codegen --priority 2 -- pnpm --filter @workspace/api-spec run codegen:fix || {
    CODEGEN_EXIT=$?
    if [[ "$CODEGEN_EXIT" -eq 124 ]]; then
      echo "[post-merge] ERROR: codegen:fix timed out after 120s. Aborting."
    else
      echo "[post-merge] ERROR: codegen:fix failed (exit ${CODEGEN_EXIT}) — codegen or spec:check encountered an error."
    fi
    exit 1
  }
  echo "[post-merge] API client regenerated and any drift auto-committed."

  # Post-flight: assert that codegen:fix produced the complete inventory.
  # If codegen completed but a file is still missing or unexpected output
  # remains, fail loudly rather than letting consumers receive a partial
  # contract.
  if ! check_generated_files; then
    echo "[post-merge] ERROR: Generated output inventory is still invalid after codegen:fix — codegen may have completed with a different output layout or stale files may remain. Manual investigation required."
    exit 1
  fi

  # Give the API server's file watcher time to settle after codegen writes new
  # generated files.  Rather than a fixed sleep — which is either wasteful on a
  # fast container or too short on a slow one — poll the health endpoint and
  # proceed as soon as the server responds (up to a bounded max window).  This
  # prevents the first health-check pass from catching the server mid-reload.
  if [[ "$API_ACTIVE_AT_ENTRY" == true ]]; then
    wait_for_codegen_settle
  fi

  # The Failure Gate distribution is tracked output. Refresh it when merged
  # validation tooling changes, then commit only the generated archive so the
  # next merge starts from a clean and self-consistent repository.
  node scripts/publish-failure-gate.mjs --sync || {
    echo "[post-merge] ERROR: Failure Gate package could not be refreshed."
    exit 1
  }
  if [[ -n "$(git status --porcelain -- artifacts/failure-gate-skill.zip)" ]]; then
    git add artifacts/failure-gate-skill.zip
    git commit -m "chore: refresh Failure Gate package [post-merge]"
    echo "[post-merge] Failure Gate package refreshed and committed."
  fi

  # Enforce the protected snapshot-PR synchronization boundary. The helper is
  # intentionally a safe no-op; routine post-merge recovery must never publish
  # local Git history or push directly to protected GitHub main.
  run_github_sync || exit 1

  if [[ "$API_ACTIVE_AT_ENTRY" != true ]]; then
    echo "[post-merge] Live API health, sibling service, and SVG viewBox checks deferred: API was paused at entry. Workflow reconciliation owns startup."
    exit 0
  fi

  # First health check pass.
  if check_api_health "initial"; then
    check_sibling_services
    run_viewbox_sync_check
    exit 0
  fi

  # All retries failed — gracefully stop any stale process and let the
  # workflow supervisor restart it automatically.
  API_PORT_FOR_CLEANUP="${PORT:-$(node -e 'const fs=require("fs"); const r=JSON.parse(fs.readFileSync("scripts/dev-ports.json","utf8")); process.stdout.write(String(r.workflowPorts.api));')}"
  echo "[post-merge] API Server did not respond. Sweeping registered port ${API_PORT_FOR_CLEANUP} via Port Authority..."
  if ! node scripts/free-ports.mjs "$API_PORT_FOR_CLEANUP"; then
    echo "[post-merge] ERROR: canonical cleanup could not free API port ${API_PORT_FOR_CLEANUP}; refusing to claim restart succeeded."
    exit 1
  fi
  echo "[post-merge] Stale API holder stopped. Workflow supervisor will restart the server."

  # Second health check pass after restart.
  if check_api_health "post-restart"; then
    check_sibling_services
    run_viewbox_sync_check
    exit 0
  fi

  echo "[post-merge] ERROR: API Server is still not healthy after restart. Manual investigation required."
  exit 1
fi
