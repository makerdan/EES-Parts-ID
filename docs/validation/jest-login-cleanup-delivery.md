# Jest login cleanup delivery handoff

## Context

- Task: **2260 — Clean up Jest login accounts and prevent leftovers**
- Admitted plan: `.local/tasks/bebe49ac-791a-4771-89c8-807637952c42.md`
- Local admission: `bebe49ac-791a-4771-89c8-807637952c42`, revision **1**
- Bound validation tier: **standard**
- Regression Guard contract pin: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`
- Scope classification: data integrity and test lifecycle/cleanup.
- Approved scope: invocation-owned Jest login rows in the verified `jest-admin-user` and `jest-reference-admin` families. No auth-route behavior, schema, production data, Clerk accounts, or unrelated `jest-*` identities were changed.
- Separate read-only verification: **not selected**.
- Native authorization observation in the admission record: `NOT_OBSERVED`.

## Requirement map

| Label | Recurrence / expected outcome | Planned guard | Actual delivery and evidence | Disposition |
|---|---|---|---|---|
| RG-1 | Reference authentication must not leave an unowned synthetic admin after suite/command completion. | Exercise the reference identity creation path and assert persisted-row cleanup while preserving another invocation. | `reference.integration.test.ts` now creates an invocation-qualified reference admin and tracks the prior row before auth can create it. `testIsolation.integration.test.ts` inserts an auth-created-style row, cleans its owner, and asserts the row is absent while a second invocation remains. The focused run passed **59 tests**; the admitted standard run passed. | Delivered |
| RG-2 | Cleanup and recovery must retain active, real, configured-admin, malformed, mismatched-email, and otherwise unproven rows. | Test exact cleanup, dry-run, idempotency, stale/interrupted recovery, both verified email suffixes, protected decoys, production refusal, and a deletion-time eligibility change. | `adminTestUserCleanup.ts` recognizes only strict current/legacy IDs for the two confirmed families, requires an exact synthetic test email, protects live invocation PIDs and unqualified legacy IDs, and locks/rechecks each row before deletion. Integration assertions inspect database rows for active and old-but-active invocations, configured bootstrap admin, malformed IDs, mismatched emails, unrelated accounts, dry-run behavior, recovery, and the eligibility-change race. | Delivered |
| RG-3 | Cleanup errors must remain visible without replacing the original test failure. | Run a failing command and force cleanup failure for its owned identity. | The API wrapper now reports exact login-cleanup failures and returns nonzero if cleanup fails after otherwise successful tests. The nested failure probe confirms the original Jest failure and cleanup failure are both present in output, the command exits nonzero, and the row remains when deletion is blocked. | Delivered |

## Observed validation and cleanup

- Post-admission, pre-change focused baseline: `adminTestUserCleanup.integration.test.ts`, `testIsolation.integration.test.ts`, and `reference.integration.test.ts`; **3 suites, 55 tests passed**.
- Post-change focused run through the admitted `focused` route: the same three suites; **3 suites, 59 tests passed**.
- Admitted `standard` validation on the final tree: **PASSED**, command `pnpm run test-standard:observed`, run `KJWvlnjW5vaC1EHbwHEd0`, exit 0. Recorded output: `.local/state/workflow-logs/KJWvlnjW5vaC1EHbwHEd0/validation.shell.exec.1`.
- The standard completion run followed the final test-fixture change that makes decoy invocation IDs process-qualified. The same focused suites were rerun afterward and passed **59/59**.
- The completion gate also launched `test-standard-plus` and `test-heavy`, outside this task's admitted tier. `test-standard-plus` passed; `test-heavy` was recorded as stopped when the aggregate run exceeded its polling budget. No further higher-tier run was requested.
- The one-time preview explicitly targeted `DATABASE_ENV=development` with `--all` in dry-run mode. It reported `before=0 eligible=0 deleted=0 protected=0 remaining=0`; no deletion was applied.
- The reported `jest-reference-admin-7281-6` identity was absent from the development database. Its test-email match was therefore not applicable. Process inspection found no process with PID 7281, and the database reported zero active `api-jest-*` sessions at the time of the check.
- No production database was queried or modified, and no Clerk operation was performed.

## Remaining gaps

- No matching development rows remained to delete. The report therefore records the example as absent, not deleted.
- Active invocation detection uses process identity on the current host. Cross-host sharing of the development/test database was not established or tested.
- No separate verifier was selected.
