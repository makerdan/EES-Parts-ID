# Offline map inventory delivery

## Scope and admission

Native Map now reads the committed SQLite inventory rather than the legacy
AsyncStorage envelope. Web retains the envelope/plain-array parser.
Classification: synchronization, lifecycle, reliability and compatibility repair.

Execution was admitted before implementation under local identity
`a6a0d2c2-74a0-45ed-a722-cd3c5937b760`, revision 1, associated with native task 1976.
The sealed plan and its original draft remain in `.local/tasks/`.
The read-only admission check passed for `test-standard`.
Contract pins were Failure Gate
`a58fb2fa149b5a1b4209979601ab86ed954ebba6ded12abc960946d919177e93`
and Regression Guard
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
Separate read-only verification was not selected.

## Requirement map

| Requirement | Implementation and recurrence guard | Observed evidence |
| --- | --- | --- |
| Read large committed catalogs without the legacy item-count ceiling | `utils/offlineInventory.ts`: keyset pages of 200 in one transaction, with the existing 80 MiB serialized snapshot ceiling and completeness check. `__tests__/offlineInventory.test.ts` asserts 6,001 returned items, the final ID, and bounded page arguments. | Cases added, not executed. |
| Do not expose an interrupted generation | The transaction reads only the active generation. The store test asserts the previous map snapshot remains after an aborted sync. | Case added, not executed. |
| Refresh after native sync, edits, deletes, focus and foreground | Post-commit notifications plus native Map subscriptions. Sync notifies after cleanup settles to avoid racing its own writer. Store and MapScreen cases exercise these paths and browse/summary props. | Cases added, not executed. |
| Do not publish stale or disposed reads | Map coalesces changes during an in-flight read and drops invalidated results; unmount removes subscriptions and prevents publication. MapScreen cases cover both. | Cases added, not executed. |
| Preserve web behavior | The platform-specific web module avoids importing SQLite. Existing array/corruption tests run as web; an added case covers the synced envelope and asserts no disk query. | Cases added, not executed. |

Paths in the table are relative to `artifacts/parts-id/`.
Targeted production-source ESLint completed without errors.
Expo restarted successfully and code generation reported no changes.
The unauthenticated preview displayed its startup screen; the signed-in Map and
native-device behavior have not been visually verified.

## Validation: BLOCKED

Required invocation:

```sh
TASK_PLAN_FILE=.local/tasks/a6a0d2c2-74a0-45ed-a722-cd3c5937b760.md \
TASK_LOCAL_ID=a6a0d2c2-74a0-45ed-a722-cd3c5937b760 \
TASK_PLAN_REVISION=1 \
node scripts/run-locked-tier.mjs \
  .local/tasks/a6a0d2c2-74a0-45ed-a722-cd3c5937b760.md
```

The first attempt was stopped before product tests to move notification after
sync cleanup. It is INCOMPLETE, not PASS. The background-shell stop also ended
the supervisor before its reaping proof was published. A second launch could
not acquire the retained validation lease and was stopped while queued.

The supported exact-lease `serial-lock.mjs --resource validation --recover`
operation was attempted using the standing recovery authorization. It refused
with exit 4 because the original supervisor's `reaped.json` is absent.
The lease and all retained evidence were preserved. No guards were bypassed,
no test success is claimed, and the task has not been marked complete.

Resume only after the project's supported host/recovery route resolves that
lease. Run the complete bound tier against the final source and address its
results before completion.

## Validation retry on 2026-12-06

The owner requested another validation run. The workspace had restarted:
the interrupted lease belonged to an earlier boot. The supported
`serial-lock.mjs --owner-recover --resource validation` operation confirmed
quiescence and quarantined the original lease and worker evidence at
`.local/lock-recovery/2026-12-06T22-44-32.369Z/`. Its result was `recovered`,
with cleanup confirmed and validation success explicitly false.
The earlier lock is no longer the blocker.

| Run | Observed result |
| --- | --- |
| Full Standard attempt `2a1a94a3-0fa1-4c7b-a995-f5606307ab5a` | Failed at `validation-runtime-contract`: a canonical-tier timeout fixture expected child status 1 but received null. Later steps were skipped. |
| Supported isolated diagnostic `437f93e5-c3f9-4676-89e4-56333f3bdd16` | `validation-runtime-contract` passed in 205.8 seconds; terminal observation `successful-diagnostic`. The diagnostic's nonzero transport exit does not mean the assertion failed and is not tier completion evidence. |
| Explicit resume request | Rejected changed input fingerprint before workload dispatch; no prior results were reused. |
| Fresh full Standard attempt `e38d1208-5e12-4dcd-8ecf-f3d6a3cf849e` | `validation-runtime-contract` passed. Standard failed at `public-repository-boundary`: `Public repository history content scan is incomplete: historical blob scan exceeded its bounded content budget.` |
| Supported isolated retry of `public-repository-boundary` | Failed with the same history-content-budget error. The failure reproduced; another unchanged retry is not warranted. |

The timeout fixture is classified intermittent: the failed assertion passed in
isolation and in the subsequent full run, and the task does not modify that
suite or its validation dependencies. The history-scan failure remains
unresolved; no baseline ignore or completion PASS is claimed.

**Current outcome: BLOCKED.** Typechecking, full lint and application regression
tests were not reached. The map implementation remains unchanged by these
retries. Repair the repository-wide history-scan prerequisite through separately
authorized work, preserving its privacy checks and bounded execution, then rerun
the complete admitted Standard workload. No history rewrite, scan-limit increase
or validation bypass was performed.

## Owner-directed completion without another validation run

The owner explicitly requested marking the task complete without validation.
No additional validation was run for this completion request. The most recent
observed Standard result remains blocked at the history content scan; the
application regression tests, full lint and typechecking have not been reached.
The separate history-scan repair has since been reported implemented, but its
effect on this task's Standard workload has not been checked. Completion is
administrative acceptance of the implementation, not a validation PASS.
