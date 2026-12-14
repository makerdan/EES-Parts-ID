# Git hook fail-closed delivery

## Context

Assigned native reference: 2411. Admitted local plan:
`.local/tasks/4f4766e7-a811-4111-8832-701496ab1e68.md`, revision 1.
Preflight passed before implementation. The baseline catalog was version 1
with no records; no failures are ignored.

This is a material error-path and data-integrity repair. It uses the normal
Regression Guard declaration. The admitted contract fingerprints are
`aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`
(Failure Gate) and
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`
(Regression Guard). Separate read-only verification was not selected.

Validation is bound to `test-standard-plus`, whose
`post-merge-health-test` step in `scripts/validation-steps.mjs` runs
`scripts/test-post-merge.sh`. That script already invokes
`scripts/test-pre-commit.sh`; registration and parity inventories are unchanged.

## Requirement map

| Label | Required recurrence prevention | Delivered guard | Evidence / disposition |
| --- | --- | --- | --- |
| R1 | Failed codegen must block a commit | `test-pre-commit.sh`: each of the spec, React client, and Zod client paths triggers failing shimmed codegen; assert nonzero hook exit and explicit error | Passed in the final bound-tier run below |
| R2 | Renamed/copied TS and TSX must receive the existing lint checks | `test-pre-commit.sh`: Git shim honors ACMR status filtering; real unused-variable lint failures for renamed API and copied Canvas files; failing lint shims cover all four package routes for both statuses | Passed in the same run |
| R3 | Git index failures must not look like an empty staged set | `test-pre-commit.sh`: fail the initial or lint-candidate index read; require nonzero exit, clear error, and no pnpm call; empty/docs-only controls still pass | Passed in the same run |
| R4 | Multi-commit fast-forwards must sync changes from an earlier commit | `test-post-merge.sh`: real isolated repository fast-forwards two commits with lockfile/schema changes only in the first; real Git range reads and harmless pnpm call logs assert install, schema push, and FTS verification | Passed in the same run |
| R5 | Missing revision range or failed diff must not mean unchanged | `test-post-merge.sh`: missing revision shim requires both syncs and warning; failed diff shim requires nonzero exit and no unchanged message; genuinely unchanged range still skips sync | Passed in the same run |

## Implementation boundary

The pre-commit hook reads Git results before filtering them and propagates
codegen failure. Existing package lint commands and their scope are unchanged.
The post-merge hook captures `ORIG_HEAD` and `HEAD` once before any auto-commit,
then shares one checked diff between dependency and schema decisions.
Unknown revisions run both syncs; failed diffs abort. Rename collapsing is
disabled for this range so moves out of watched paths also count.

The full-run range fixture does not install dependencies, touch a database,
alter the live Git index, or change global Git identity. All writes belong to
its disposable repository or call logs. Existing paused-API and install-order
fixtures now explicitly supply revision reads so their unrelated skip paths
remain isolated.

Prior-boot validation-lock recovery used the standing owner-authorized route;
its retained receipt is
`.local/lock-recovery/2026-11-29T03-18-23.771Z/recovery.json`.
That recovery is not validation success.

## Earlier blocked validation outcome

**BLOCKED — not complete.** Shell syntax checks and `git diff --check` passed,
but the required `test-standard-plus` workload has not passed. The hook
regression runner was not reached; the requirement-map cases above remain
unverified, not delivered passing coverage.

- The first registered run stopped at `ci-validation-parity-contract` because
  a previous-boot shared-results lease prevented its fixture from acquiring
  the resource. Standing-authorized recovery quarantined that exact lease;
  receipt: `.local/lock-recovery/2026-11-29T03-22-27.923Z/recovery.json`.
  The supported diagnostic retry passed; this was diagnostic evidence only.
- A registered full run was stopped by the service observation limit. Its
  result is not a PASS. The attempted checkpoint continuation was rejected
  for changed applicability; no results were reused.
- The final managed background full run used the same sealed plan, revision
  and standard-plus tier, attempt `00bd16b0-62f6-4093-be60-fd1104c88bcd`.
  It exited **124** at the unchanged 2,700,000 ms execution deadline while
  `codegen-check` waited for `.local/serial-codegen.lock`.
  Its owning validation lease was released and no run remains active.

The codegen lease's worker record is from a previous boot, with absent numeric
owner and worker PIDs, but has only unfinished `running` state and no original
reaping proof. The current owner-authorized quarantine route supports
`validation` and `shared-test-results`, not `codegen`. No unsupported recovery,
manual lease deletion, alternate lock path, tier downgrade or completion
exception was used.

**Next prerequisite:** owner authorization for narrowly scoped gate maintenance
to support safe prior-boot codegen-lease recovery, or another supported recovery
capability for that exact lease. After recovery, rerun the complete bound
standard-plus workload before claiming completion.

## Owner-approved recovery maintenance

On 2026-11-29 the owner approved the scoped code-generation lock recovery
update in this conversation. This was gate maintenance outside admission;
it did not create a task identity, amend a seal, change tier membership or
waive the original standard-plus requirement. Separate verification was not
selected.

The existing owner-recovery route now accepts the canonical `codegen` lease
for prior-boot quarantine only, matching the existing shared-results route.
Same-boot recovery remains unavailable for these two resources. Identity,
absent-PID, private evidence, exact-hash and persistent-guard requirements
are unchanged.

| Maintenance requirement | Delivered regression | Observed result |
| --- | --- | --- |
| M1: recover a valid prior-boot unfinished codegen lease without erasing evidence or claiming validation success | `test-port-authority.mjs`: codegen/shared resource matrix checks original bytes, all sibling worker directories, false validation success, idempotency and a real successor | Passed in the bounded owner-recovery selection |
| M2: refuse same-boot, live owner/worker and malformed records without mutation | Same matrix checks unchanged lease/state and no inhibition, request or quarantine publication | Passed in the same selection |
| M3: public CLI accepts only supported canonical recovery, not just the internal helper | Disposable workspace executes the actual copied CLI for codegen/shared resources; existing custom-lock/inheritance denial stays covered | Passed in the final selection |

Maintenance command:
`node scripts/owned-command.mjs 180000 2000 node scripts/test-port-authority.mjs --owner-recovery-only`.
Final result: **10 passed, 0 failed**, exit 0. The earlier internal-helper
selection passed 9 cases but did not cover a second public CLI allowlist;
the real recovery attempt correctly refused at that boundary without
changing the lease. The final repair adds public-route regression coverage.
These are maintenance results, not an ordinary task-tier PASS.

The supported public recovery then returned `status: recovered`,
`workerCleanupConfirmed: true`, `validationPass: false`. Exact original
evidence was quarantined at
`.local/lock-recovery/2026-11-29T13-32-50.569Z/`, with `recovery.json`.
The earlier blocker is resolved in this execution environment; no propagation
to another environment or workspace restart is claimed.

## Final validation outcome

**PASS.** The complete original `test-standard-plus` workload passed on the
updated executable source, using the supported task-locked runner with the
original plan ID, revision 1, and tier. No checks were filtered or downgraded.

- Managed background task: `e2B4MlEs`, exit **0**.
- Full attempt: `b5c7c517-acaa-4662-a4b9-0b47529316b8`.
- Retained terminal evidence:
  `.local/validation-attempts/b5c7c517-acaa-4662-a4b9-0b47529316b8/terminal.json`.
- Applicability fingerprint:
  `d0f20fa9e16ee93e18f255fad1b7d0a6ec3320aeef21139c22872c8de42f1478`.
- **62/62 steps passed**, **533 files rerun**, **0 reused**.
- `post-merge-health-test`: **129 passed, 0 failed**, including the pre-commit
  regression runner and real multi-commit fast-forward cases.
- Execution after acquisition: 1,654.7 seconds within the original 2,700-second
  bound; queue wait was 447.8 seconds.
- Final raw output at execution time:
  `/tmp/replit-background-tasks/d259efb8-01a4-46c8-b8d6-9d0f71324759.log`.
  Per-step retained records remain with the full attempt above.

This final handoff update records results only; it changes no executable code,
test, workload, dependency, configuration, seal or binding measured by that run.
Earlier failed, stopped and timed-out attempts remain unsuccessful history.
