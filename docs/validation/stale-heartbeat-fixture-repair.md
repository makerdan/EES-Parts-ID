# Stale-heartbeat recovery fixture repair

## Approved scope and preflight
The owner requested resolution of the recovery test that stalled the prior
standard-plus rerun. This is owner-directed gate maintenance under the canonical
Failure Gate maintenance contract, outside new task admission. Application code,
runtime locking, canonical skills, tier membership, task states, historical
results and production data remain unchanged.

Unified Light comparison: retain the real recovery and non-overlap protections;
repair the fixture's readiness race and bound its owned workers rather than
remove the test, weaken locking, or increase the tier timeout. Regression Guard
classification is pure test-only self-satisfaction; the delivered readiness and
recovery assertions directly cover the fixture change.

An existing test-fast workflow had independently reached the same stalled
fixture. Only that affected validation workflow was stopped through the managed
workflow interface before editing or running maintenance checks. A subsequent
process inventory found no matching old fixture/workflow processes.

## Cause and repair
The fixture waited for a worker-written PID file, then aged the lease mtime.
Worker spawning precedes the wrapper's separate lease attachment operation.
Attachment rewrites the lease, refreshing its mtime and potentially undoing
the simulated stale heartbeat. The successor can then time out, while the old
fixture's `Promise.all` still waits for the indefinitely running holder.

Changes are limited to `scripts/test-port-authority.mjs`:
- Wait for the matching worker PID and complete start-tick field in the lease
  before aging it, including repeated crash/stale recovery rounds.
- Add readiness regression assertions: the PID file alone, a different worker,
  and incomplete worker identity do not satisfy readiness; complete matching
  lease attachment does.
- Give the affected fixture holders a six-second execution budget and a
  one-second termination grace through existing runtime controls. A missing
  reclaim therefore produces failure, not an indefinite worker.
- Check successor failures before waiting for holder completion; explicitly
  bound the wait for holder exit.
- Use graceful, bounded wrapper cleanup so it can terminate its detached worker.

The existing successful-recovery assertions still require
`old:start`, `old:term`, then `successor`, and preserve priority/exclusion checks.
Natural expiration of the holder's budget cannot satisfy these assertions.

## Maintenance verification
Executed under the existing validation resource:

    SERIAL_LOCK_BUDGET_MS=120000 node scripts/serial-lock.mjs \
      --resource validation --priority 2 -- node scripts/test-port-authority.mjs

Result: **48 passed, 0 failed**, including stale-heartbeat worker recovery,
repeated recovery/fairness, cancellation, descendant cleanup, and the new
attachment-readiness case. `git diff --check` passed.

These maintenance checks are not a full application-tier PASS. The prior
interrupted run remains incomplete in its historical report. The existing
history-fix admission was rechecked successfully with its unchanged
standard-plus binding before the newly authorized full rerun.

## Full rerun result
The bound standard-plus rerun completed with exit 1 after **475.9 seconds**
(about eight minutes). `port-authority-contract` passed in **39.1 seconds**,
with **48 checks passed and none failed**. The former recovery stall did not
recur. The suite-identity contract, TypeScript, lint command, browser checks,
codegen and packaged Failure Gate checks also completed before the failing step.
No tier definition or workload command was changed.

The tier failed later at `test`, with two separate API validation issues:
- `src/__tests__/bootstrapAdminClerkFetchFailed.test.ts:179` expects a logged
  raw `err: Error`, while the actual privacy-safe log contains `errorName`.
  The parallel API phase reported one failed test and 1,921 passed tests.
- The API phase merger rejected `db-serial` result metadata because an assertion
  duration was not a finite non-negative number. Its exact value and cause have
  not been investigated in this repair.

Parts ID and mockup-sandbox suites passed. The API aggregate was not published
because merging failed. The later diagnostic summary's “no tests ran” for the
API reflects unavailable aggregate evidence; the captured phase output shows
that API tests did execute. It must not be interpreted as literal zero execution.

**Current acceptance:** the requested stalled-fixture repair is delivered and
verified, including inside the required tier. Overall standard-plus is **FAIL**,
not PASS; downstream schema, coverage, security, proxy smoke and post-merge
checks were skipped by fail-fast. Neither new API issue was changed or given
a baseline exemption, and no additional broad run was started. No publishing
or production changes were initiated by the Agent.
