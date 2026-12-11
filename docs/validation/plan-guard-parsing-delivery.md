# Plan-guard parsing repair delivery

## Governing context

- Native task: 2410. Admitted local plan:
  `.local/tasks/8c6130e4-3fa5-4f12-98c3-9b66cbe0fabf.md`, revision 1,
  bound to `test-standard`.
- Failure Gate contract:
  `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`.
  Regression Guard contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: material validation error-path, evidence-integrity and
  exclusive-file-creation repair. Normal Regression Guard form; no deferrals.
- Preflight: supported `provision` with retry key `2410`, followed by
  identity/revision-scoped `check`, passed before implementation.
  The version-1 baseline catalog had no records; no failures are ignored.
- Scope excludes runtime ownership, timeouts, tier membership, admission
  identity/seal formats, historical seals and tier-advice changes.
- Separate read-only verification: not selected.

## Requirement-to-delivery map

| Label | Trigger and expected behavior | Actual guard and detecting assertion | Evidence / disposition |
| --- | --- | --- | --- |
| F-001 | A second Command line must reject; reordered fields must pass. | `scripts/test/task-admission.test.mjs` exercises conflicting, repeated and empty second commands through strict checking, provisioning and amendment; rejected candidates cannot acquire a seal or change the old revision/binding. All six field orders provision and amend successfully. `scripts/test/failure-gate-contract.test.mjs` additionally checks true EOF, section boundaries and CRLF parser input. | Delivered; owning maintenance suite passed. |
| F-002 | Empty Why or tier-switch values must reject without borrowing the next label. | Admission fixtures cover empty, horizontal-whitespace and blank-line values for Why and both current and historical tier-switch spellings. Strict mode must report non-empty metadata and leave bytes unchanged; provisioning and amendment must reject without publishing a new seal. A multiline-value positive control still round-trips. Existing placeholder cases remain active. | Delivered; owning maintenance suite passed. |
| F-003 | An existing plan or a competing creator's plan must never be overwritten. | Admission suite invokes the real scaffolder against an existing file and uses a preload hook to run a second real scaffolder immediately before the first filesystem write. The winner must succeed; the loser must exit 1 with an existing-file message, never report creation, and leave the winner byte-for-byte unchanged. | Delivered; both existing-file and competing-writer cases passed. |
| F-004 | A tier on a final unterminated line must be recognized. | `scripts/test/check-plan-tier.test.sh` asserts success and the correct tier for all four tiers, with and without final newlines. It runs from the standard Failure Gate contract suite. | Delivered; nested shell suite passed. |

The assertions detect the original defects: the old section regex overlooks the
second command and rejects non-first commands; substring checks accept empty
values; a non-exclusive write lets the deliberately delayed writer overwrite its
competitor; `wc -l` omits the unterminated tier line.

## Execution evidence

- **Gate maintenance: PASS.** The bounded serialized invocation of
  `node scripts/test/failure-gate-contract.test.mjs` exited 0:
  **76 checks passed**, including 39 invalid-plan provision/amendment cases,
  14 valid form round trips, exclusive scaffold creation, the shell suite,
  and all four historical-contract compatibility fixtures.
  Log: `/tmp/replit-background-tasks/cdb5c728-882e-47a5-97ec-3d59ac739bfc.log`.
- **Required `test-standard`: BLOCKED, not PASS.** Registered service run
  `QDzWwySNR7vX3QtVBOAjC`, local attempt
  `7560a9cf-8cf3-4cbf-b8ab-f0d9ad82b62e`, failed at
  `ci-validation-parity-contract` because a retained previous-boot
  `shared-test-results` lease blocked its fixture.
  Standing recovery quarantined that exact lease at
  `.local/lock-recovery/2026-11-29T03-26-16.381Z/`.
- The supported isolated retry, attempt
  `9633834e-02a1-40a0-b1ef-6f361045f3c4`, observed the parity check passing.
  Its deliberate diagnostic nonzero exit and `completionEligible:false`
  were preserved; it is not full-tier success.
- A supported resume rejected the changed input fingerprint before dispatch.
  No checkpoint was forced or reused. A fresh, task-locked background standard
  attempt, `74a632a5-18ca-4926-bd6a-b94a29fc73f7`, recorded **45 successful
  steps**, including type checks, lint, browser bundling and runtime contracts,
  before blocking at `codegen-check`.
- The codegen lease has an earlier boot identity and absent recorded processes,
  but the supported owner-quarantine command explicitly supports only
  `validation` and `shared-test-results`. It cannot recover `codegen`.
  The lease and its evidence were not edited, deleted or retargeted.
  This task does not authorize adding a runtime recovery capability.
- Only this task's waiting validation wrapper was cancelled by matching its
  exact PID/start ticks and lease token. Its supervisor recorded
  `phase:finished`, `reaped:true`, and released its own validation lease.
  Read-only reattach reports **INCOMPLETE**, not success. Log:
  `/tmp/replit-background-tasks/f676e24e-df9e-4daa-8731-d188051b2120.log`.

All implementation requirements and owning recurrence tests are delivered.
Full standard acceptance remains blocked on supported recovery of the retained
codegen lease. No baseline ignore or validation PASS was invented; the completion
request records this environmental validation exception explicitly.

Historical-contract fixtures remain in the owning suite; no historical plan or
contract source is rewritten. The tracked distribution is refreshed using the
existing publisher before validation; workload membership is unchanged.

## Admission recovery

Admission initially waited behind a previous-boot validation lease. The documented
standing owner-recovery command verified a different recorded boot and absent
recorded owner/worker PIDs, then returned `recovered`, `validationPass:false`.
The untouched evidence was quarantined under
`.local/lock-recovery/2026-11-29T03-18-11.640Z/`.
Recovery did not stop a live process or establish validation success.
