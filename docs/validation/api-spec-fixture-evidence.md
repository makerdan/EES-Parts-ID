# API-spec fixture evidence lifetime repair

## Scope and authority

The owner requested fixing `test-standard` after authorizing evidence-preserving
recovery in this task environment. This is scoped gate-maintenance work under
Failure Gate Unified's maintenance exception, not a new live task admission or
a change to the assigned Admin task's binding. No gate contract, workload,
timeout, authorization, baseline, ledger, lease format or production behavior
was relaxed. Separate independent verification was not selected.

## Observed defect

The task-bound full standard attempt
`93b8790a-2382-4109-a072-445f0f965773` passed 51 checks, including
`port-authority-contract`, typecheck and lint. API-spec Jest then reported all
86 existing tests passed. Its enclosing supervisor failed because
`ensure-codegen.test.ts` removed its enrolled lock-worker proof directories in
`afterEach`. Nested finalization still needed those files after Jest completed.

The missing proof triggered `owned work has missing, corrupt, live or
unfinalized cleanup proof`. The runner's generic catch printed
`disposable-database-setup`; no disposable database setup was involved. The
actual workload boundary was `spec-check-tests`.

The task attempt and standard result remain **FAILED**. Later successful
maintenance checks do not rewrite that attempt.

## Delivered regression guard

Classification: material lifecycle and validation-evidence integrity repair.

| Requirement | Delivery and detecting assertion |
|---|---|
| Fixture teardown must not delete proof needed by its enclosing supervisor | Both API codegen and stale-owner replacement fixtures now originate in the existing private retained-worker fixture directory, outside OS temporary scratch. Teardown drops only the Jest tracking references, not the directory or its authentic evidence. |
| A passing Jest result must also permit authentic outer finalization | `ensure-codegen.test.ts` — `retains authentic worker proof after fixture teardown for enclosing supervisors` launches the real wrapper, checks finished state and matching reaping records, invokes actual fixture teardown and asserts every record remains byte-identical. The suite was also run under the real owned-command supervisor, which exited zero. |
| Uncertain and historical ownership must remain protected | No existing worker record, guard, lease or failed result was removed, reconstructed or relabelled successful. No new lock path was substituted for the canonical validation lease. |

Restoring recursive fixture deletion would make the retention assertion fail
and would again prevent the enclosing supervisor from finalizing. Retaining
successful records is intentional: successful inner exit is earlier than the
last ancestor proof read. This does not introduce automatic pruning; uncertain
evidence must not be removed by test teardown.

## Maintenance validation

Executed with a 120-second workload budget and the existing 15-second cleanup
grace:

```sh
env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION \
  -u VALIDATION_RESUME_ATTEMPT \
  node scripts/owned-command.mjs 120000 15000 \
  pnpm --filter @workspace/api-spec test --runInBand
```

Result: **3 suites / 87 tests passed**, and the enclosing supervisor exited
zero, confirming its authentic finalization rather than relying only on Jest's
printed counts. API-spec typecheck and `git diff --check` passed. ESLint
reported this test file is ignored; it is not claimed as lint-validated.

## Recovery and final bound validation

The original retained lease was retired using the supported prior-boot
owner-recovery operation, preserving exact snapshots and explicitly recording
cleanup/PASS as false. The next full run exposed three Admin test files whose
Expo Router mocks did not provide the newly used `useNavigation` hook, plus a
user-filter assertion that reused a stale rendered TextInput after the FlatList
header updated. The mocks were updated and the test now resolves the current
input before each interaction. All affected Admin suites passed in the focused
retry (3 suites, 20 passed, 10 intentionally skipped).

After the owner-selected compute restart, the recorded failed supervisor boot
no longer matched the current boot. The conflicting `test-fast` workflow was
stopped through its managed control, then the supported recovery command
rechecked the now-empty queue and exact lease/state digests. It archived the
same-boot failed run without asserting cleanup or PASS; the recovery record says
`workerCleanupConfirmed: false` and `validationPass: false`.

The final full task-bound run selected standard plan revision 1 and completed
all **57/57** registered steps successfully. Its terminal attempt is
`21c43429-becb-4aa5-a41b-22978d72f7cf` (`PASSED`, applicability
`47594011c92ff4d99befd1afe858ad069ccb620f58b005f013950eb1f271e718`).
The workspace test step passed, including 203 Parts ID suites (2,546 passed,
10 skipped), 125 API server suites, and the Canvas package (9 passed, 1 skipped).
The validation lock was released normally with authentic finished/reaped proof.

**Repair implementation and full assigned-tier validation: PASS.** The earlier
interrupted and failed attempts remain failed historical records; they were not
rewritten as successes.
