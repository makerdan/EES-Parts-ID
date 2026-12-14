# Serial-Lock Timing Delivery

## Admission and contract pins

- Native task: #1772, “Prevent contradictory lock timings from interrupting healthy validation”.
- Local task identity: `cdaafef9-bd59-4f28-90b5-9ce6739d9878`, revision 1.
- Bound tier: `standard`.
- The admission check and completion-context check passed for revision 1.
- The admitted Failure Gate pin is `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- The admitted Regression Guard pin is `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e`. The unsealed draft cited an older Regression Guard hash; execution used the current manifest pin captured by the admitted revision.

## Requirements and outcome

1. **Reject unsafe timing relationships before side effects.** `SERIAL_LOCK_STALE_HEARTBEAT_MS` must be strictly greater than `SERIAL_LOCK_HEARTBEAT_MS`. Failure exits with status 2 and names both settings, their values, and the required relation before queue publication, lease writes, or workload dispatch.
2. **Keep valid configurations usable.** The documented defaults, the strict safe boundary (`heartbeat=100`, `stale=101`), and independent polling, queue-timeout, priority-grace, max-hold, and termination-grace settings remain accepted.
3. **Preserve recovery authority.** No stale lease-reclaim, live-process signaling, or recovery-policy behavior was changed.

Only the heartbeat/stale relationship affects the reported failure: recovery compares lease mtime to the stale threshold, while the holder refresh is scheduled at the heartbeat interval. Queue polling controls when a waiter checks again; the queue timeout limits a waiter, not a holder. Priority grace orders waiters. Max-hold refuses a live owner, and termination grace applies after cleanup has already been selected. These values therefore do not require arbitrary pairwise restrictions for this failure.

## Regression coverage

- `scripts/test-port-authority.mjs`
  - Below-boundary (`heartbeat=30000`, `stale=100`) and equal-boundary (`heartbeat=30000`, `stale=30000`) pairs reject before a queue entry, lease/guard file, or workload marker appears.
  - The diagnostic is checked for both environment variable names, their values, and “must be greater than”.
  - `heartbeat=100`, `stale=101` completes normally.
  - Independent short poll/timeout/grace/max-hold/termination values remain accepted.
  - Existing stale-recovery fixtures now use valid timing pairs and age only their private temporary lease files to trigger stale recovery deterministically.
- `scripts/test/validation-runtime-contract.test.mjs`
  - Asserts the relation check appears before queue/lease operations and that the diagnostic identifies both settings and the required relation.
- `lib/api-spec/src/__tests__/ensure-codegen.test.ts`
  - Preserves the stale-owner/successor behavior test with `heartbeat=1000`, `stale=2000`; it ages the private test lease only after the successor is queued.

## Validation evidence

- Registered command: `test-standard` (`pnpm run test-standard:observed`).
- Validation run: `-0JtVFpkcLU9BNPRb21tq`; terminal status `PASSED`, exit code 0, 451,492 ms.
- Observed tier run: `2b91c653-2a7b-45b5-86b0-62b5899a51c0`; terminal status `PASSED`, exit code 0.
- Standard tier summary: **56/56 steps passed**.
- `port-authority-contract`: **47 passed, 0 failed**, including all three new timing cases.
- `validation-runtime-contract`: passed.
- Workspace tests: passed; the standard tier reported 2,489 tests passed in its main workspace test step.
- `public-repository-boundary` passed in this run; no pre-existing-failure waiver was used.

## Completion callback status

- The task-completion callback subsequently launched all four registered tiers, although the admitted plan selected only `standard` and explicitly prohibited escalation.
- That automatic run reached its 1,800-poll observation limit and ended `STOPPED`; `test-fast`, `test-standard`, `test-standard-plus`, and `test-heavy` were all stopped. Its nested standard observer was queued behind the callback's validation lock and exited without terminal test evidence.
- A process check found no remaining validation or serial-lock runner processes. This callback fan-out is not treated as passing evidence and was not retried. The admitted, plan-scoped `test-standard` run above remains the validation result for this task.

## Limitations

No contradictory production setting was observed or runtime-reproduced. The new relation prevents an invalid configuration from expiring before its first nominal heartbeat; it does not change recovery behavior when a live owner is delayed beyond a valid stale window.
