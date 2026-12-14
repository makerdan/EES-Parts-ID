# Worker finalization proof delivery

Subsequent maintenance: [nested shutdown and failed-launch finalization](stranded-validation-leases-handoff.md).
That record preserves, rather than reinterprets, the historical results below.
Boundary-fixture maintenance is recorded in the final section of this document;
it does not replace any historical recovery disposition below.

## Disposition and authority

Implementation and bounded maintenance checks are delivered for **Preserve worker
finalization proof through lease release**. Ordinary `test-standard` validation
and dependent activation remain **BLOCKED**, not passed. This delivery does not
resolve the historical interrupted-worker cleanup described in
[`interrupted-standard-recovery.md`](interrupted-standard-recovery.md).
Task #2309 remains the sole standard-continuation owner.

The approved execution scope is the canonical owner-directed Failure Gate
maintenance exception, not admission of an ordinary task. No live task ID,
reservation, seal, tier binding, ledger, baseline waiver or completion context
was created or modified. Classification: material concurrency/lifecycle,
reliability and existing error-path repair. Regression Guard uses the approved
normal R1–R3 declaration. Separate verification was not selected.

Preflight checked the canonical contracts against the adopted package pins:

- Failure Gate: `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Regression Guard: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Baseline catalog: valid version 1, zero records, no validation errors.

Starting source revision: `7d0e80e84189e3477bcd30d657a85b0514dc4c2e`.
The initial worktree was clean. Accessible local lease paths contained persistent
guard files, but no serial lease file. This local inventory neither proves
historical cleanup nor describes an inaccessible isolated executor. The earlier
handoff's missing original identities and terminal records remain unknown.
No pre-existing live worker was signaled and no live lease or guard was deleted.
Application code, development services, validation tiers and production budgets
were not changed.

## Confirmed evidence-loss boundary

Source inspection established the smallest problematic sequence:

1. The Python subreaper publishes `phase: finished` after `waitpid` confirms
   ECHILD.
2. Guarded release removes the lease.
3. The wrapper's `cleanOwned` recursively deletes the sole worker directory,
   normally under temporary storage.

Separately, an already-absent lease made the old release helper exit zero,
allowing the caller to run that same evidence deletion without observing its own
matching release. Atomic replacement synced file contents but not the containing
directory. These are source-level paths, not a reconstruction of the historical
interruption or evidence of historical worker overlap.

## Delivered transition

### Retained private proof

An acquiring wrapper explicitly supplies the lease association to `spawnOwned`.
Its retained directory is deterministically discoverable as:

```text
<absolute-lease-path>.workers/<sha256(lease-token)>/
```

The directory contains `state.json`, `reaped.json`, and any uncertain transition
artifacts. Resource roots/directories are private to the current UID; JSON files
are private regular files. `worker-proof.mjs` bounds JSON size and refuses symlinks,
non-regular files, incompatible shapes and unreadable evidence. No garbage
collection is introduced. Lease-associated proof is never recursively removed by
normal release or stale recovery. After release, an original token locates its
directory; the retained documents also carry the original ownership identities.

Version-1 state remains version 1, with a required `proofVersion: 1` extension for
the new finalization boundary. Exact association includes lease path/token,
worker PID/start ticks, boot identity and original owner PID/start ticks. Legacy
state without the complete proof remains unknown; it is not upgraded or passed.
Nested helper workers may monitor an inherited lease but cannot publish as its
registered worker.

### Publication and guarded release

Every publication syncs the temporary file, replaces its destination, and syncs
the containing directory. For terminal publication, the subreaper first
re-confirms ECHILD and durably publishes a separate `reaped.json`. Only then does
it publish matching `state.json` with `phase: finished` and `reaped: true`.
A visible candidate produced before successful reaping-proof durability is
insufficient. Publication exceptions retain original state and nonzero outcomes.

Attachment is an atomic, synced lease replacement before the dispatch barrier.
It checks the registered worker identity and resource/token association; work
cannot start on a partially written attachment.

Under the existing flock guard, release/recovery requires both matching terminal
documents and termination of the exact worker incarnation. A live or stopped
worker is not terminated merely because its descendants were reaped. A zombie
worker has terminated; only its parent can reap it. Missing or unreadable process
identity is handled conservatively, and another boot is not silently accepted.

The helper re-syncs proof and its directories before lease unlink, then syncs the
lease parent before emitting an exact token/worker/state-path release receipt.
Missing lease returns 6 without a receipt; token mismatch remains 5; uncertain
proof/storage remains non-successful. A helper's zero exit without its matching
receipt is not confirmed release. Interrupted release is not retried by an exit
hook. Raw command failures remain nonzero, including when release also fails.
Once the sole publisher has exited without proof, cleanup reports uncertainty
immediately rather than waiting for proof that can no longer be published.

An interrupted helper may have unlinked a lease without delivering its receipt.
The caller remains non-successful and retains proof. This does not imply unsafe
overlap: unlink was reachable only after durable proof and worker termination.
An intact lease can be recovered only through the existing guarded route.

This remains cooperative local Linux containment, not hostile-code attestation,
cross-environment recovery, a host-restart acceptance claim or a new authority.

## Requirement-to-delivery evidence

The black-box entry point is `scripts/test-port-authority.mjs`; focused new cases
are factored into `scripts/test/worker-finalization-fixtures.mjs`.

| Requirement | Actual cases and detecting assertions | Result / remaining limitation |
|---|---|---|
| R1: invalid proof cannot authorize release/recovery | `invalid finalization never authorizes release or successor dispatch`: missing, malformed, truncated, legacy, incompatible, unfinished, wrong PID/ticks/token/owner/boot, missing/mismatched reaping proof, invalid code, unreadable and symlink records. Each requires release exit 4, byte-preserved lease, queue timeout and no successor marker. Both documents agree in wrong-identity controls, forcing comparison against the lease. `publication boundary after-finished` separately refuses release while the real matching worker is still alive. | Passed. Synthetic controls are disposable negatives only, never recovery evidence. |
| R2: interrupted publication/release preserves exclusion and no overlap | `publication boundary before-reaped`, `after-reaped`, `file-sync-failure`, `rename-failure`, `storage-failure`, `after-finished`: command-dispatch and publication barriers separate work startup, reaping, publication and worker exit. Unfinished proof retains the exact lease and blocks successors after worker termination. Complete proof permits recovery only after termination. `guarded release before-unlink`, `after-unlink`, `wrapper-loss` interrupt the actual helper at unlink; retained proof stays byte-identical and valid recovery completes. | Passed. New uncertain fixture roots remain under `.local/retained-worker-fixtures/`; no cleanup-success claim is made for intentionally lost proof. |
| R2: detached-descendant controls and unrelated work | Existing `subreaper contains detached descendants through normal/timeout/cancel/wrapper-loss/term-reparent` cases now additionally require retained, lease-token/start-tick-matched reaping proof after successor completion. Existing assertions require leaf death before successor dispatch and survival of an unrelated fixture. | Passed; no second recovery platform or process-group-only inference added. |
| R3: success cannot discard proof; absent/helper/output failure cannot impersonate release | `finalization proof remains private and discoverable after normal guarded release` checks both documents and private modes, then absent-lease exit 6 and unchanged proof. `unacknowledged release cannot turn zero into success or erase a raw failure` checks zero-without-receipt → exit 4 and raw command exit 7 retained through release failure. Existing failed-release and successor-token cases remain; recovery now must retain old proof. `closed output readers report failure without discarding authentic finalization` requires non-success, independent finalization and proof-preserving recovery. | Passed. No absent-process, elapsed-time or log-line evidence substitutes for finalization. |
| Package/runtime boundary | Failure Gate distribution contract requires the complete supervisor/proof/serial-lock dependency set. Admission fixtures copy the new proof module. Existing runtime contracts exercise the actual wrappers, timeout/reporting and completion-evidence boundaries. | Runtime contract passed; Failure Gate contract passed 69 checks; package verified 33 required entries. |

## Observed maintenance commands

All commands ran in the isolated maintenance checkout, against private fixture
leases/state, with independent subreaper supervision and finite outer deadlines:

| Exact command | Bound | Observed outcome |
|---|---|---|
| `node scripts/owned-command.mjs 240000 1000 node scripts/test-port-authority.mjs` | 240,000 ms execution, 1,000 ms cleanup grace; shell observation 265,000 ms | Final source: **70 passed, 0 failed**, exit 0 |
| `node scripts/owned-command.mjs 180000 1000 node scripts/test/validation-runtime-contract.test.mjs` | 180,000 ms execution, 1,000 ms grace; shell observation 205,000 ms | **Passed**, exit 0 |
| `node scripts/owned-command.mjs 60000 1000 node scripts/publish-failure-gate.mjs --sync` | 60,000 ms execution, 1,000 ms grace | **Passed**, archive refreshed |
| `node scripts/owned-command.mjs 180000 1000 node scripts/test/failure-gate-contract.test.mjs` | 180,000 ms execution, 1,000 ms grace | **69 checks passed**, exit 0 |
| `node scripts/owned-command.mjs 60000 1000 node scripts/publish-failure-gate.mjs --check` | 60,000 ms execution, 1,000 ms grace | **33 required entries verified**, exit 0 |
| `node --check` on all changed JavaScript modules; Python `ast.parse` on `scripts/owned-worker.py`; `git diff --check` | Finite shell invocation | **Passed** |

Retained final logs are under
`.local/maintenance-evidence/worker-finalization/`: `port-authority.log`,
`runtime-contract.log`, and `failure-gate-contract.log`. The final ownership log
identifies every retained uncertain fixture directory. These local records are
not transported into another executor and are not admitted-tier results.

Earlier attempts remain failures, not ignored baselines or passing retries:
the initial new fixtures reported 63/4 because their observation limit did not
cover the configured cleanup deadline and an independently supervised helper;
the corrected intermediate cases passed 67/0, and the expanded suite passed
70/0. A later retained-root run reported 69/1 when a short helper deadline
prevented attachment. Another reported 69/1 when a positive successor inherited
the short negative-case queue window. The final fixtures require actual command
dispatch before fault injection, use the harness's unchanged normal queue window
for positive recovery, and retain short windows only for negative exclusion.
Those two later failure logs are retained alongside the final logs. No
pre-existing provenance, retry waiver, production budget increase or tier change
is asserted.

## Delivered snapshot

The delivered executable/test snapshot digest is
`5376a9338ac5da68be1cd220acd510a11a291ae28679440e0eb7bb4e137fde7f`.
It is SHA-256 of newline-delimited `sha256sum` output in this exact order:

1. `scripts/owned-worker.py`
2. `scripts/lib/owned-worker.mjs`
3. `scripts/lib/worker-proof.mjs`
4. `scripts/owned-command.mjs`
5. `scripts/serial-lock.mjs`
6. `scripts/serial-lock-critical.mjs`
7. `scripts/test-port-authority.mjs`
8. `scripts/test/worker-finalization-fixtures.mjs`
9. `scripts/test/task-admission.test.mjs`
10. `scripts/test/failure-gate-contract.test.mjs`
11. `scripts/publish-failure-gate.mjs`
12. `scripts/validation-steps.mjs`
13. `scripts/test/validation-runtime-contract.test.mjs`

The refreshed `artifacts/failure-gate-skill.zip` SHA-256 is
`09cb3a3721c03004cb34e8ae342fbdea0dbdb10b582e324c1f4909b4972ef056`.
Package checking compares all required archive bytes with current source.

## Downstream handoff

**Ready:** source repair, detecting assertions, private durable proof retention,
bounded isolated maintenance results and refreshed distributed dependencies.

**Blocked:** historical cleanup and ordinary standard continuation. No authentic
missing historical record was recovered or manufactured. No local process/lease
inventory, fixture pass or new proof schema clears the isolated-environment
blocker. Activation of dependent ordinary validation is not established here.

Follow [`interrupted-standard-recovery.md`](interrupted-standard-recovery.md):
keep the earlier executor idle, obtain authentic exact ownership/finalization
evidence or an actually supported separately authorized exact-scope recovery,
then reconcile checkout/admission and continue through #2309 only. Do not launch
standard from this maintenance task or let automatic completion dispatch it.
If the host cannot record scoped maintenance delivery without that dispatch,
native completion must remain BLOCKED.

Follow-up guidance was read. No new suggestions are needed: #2309 already owns
the downstream standard continuation, and #2097 owns the separate bundled engine.
Neither is duplicated, replaced, admitted or completed by this work.

## Boundary-fixture proof lifetime maintenance (2026-11-15)

### Scope, preflight and source boundary

Task #2377 implements the approved **Preserve Boundary Worker Completion Proof**
draft under owner-directed gate maintenance. No live admission, reservation, ID,
seal, binding, completion context or ledger entry was allocated or edited.
Separate independent verification was **not selected**. The material
concurrency/lifecycle, reliability and existing-error-path classification and
normal R1/R2 Regression Guard declaration remain unchanged.

The selected canonical Failure Gate pin is
`cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135`;
Regression Guard remains
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog parsed as version 1 with zero records. No failure is waived.
Starting source: `4fff1e34`, initially clean, in the isolated task checkout.
The existing design is still needed and proportionate: retain the existing
supervisors/helpers, repair fixture ownership only, defer historical recovery.

Only `public-repository-boundary.test.mjs` and
`worker-finalization-fixtures.mjs` change executable behavior. No shared runtime,
recovery rule, scanner detection/reporting, workload membership, execution
budget, application, service or dependency changed.

### Verified ordering and limits of the historical claim

The real nested-wrapper regression observes this ordering:

1. An outer acquiring wrapper starts an owned-command supervisor. Its workload
   imports and calls the actual GitHub-sync fixture assertions.
2. The actual `sync-github.sh --locked-verify` calls enroll acquiring workers
   under that immediate supervisor. The ordering-release enrollment contains
   the actual lock path, worker/owner incarnations and token. Helpers are not
   substituted for the registered resource worker.
3. The sync calls finish and publish authentic matching terminal/reaped proof.
   The fixture's `finally` removes Git/shim scratch, including on a deliberately
   thrown assertion. While the ancestor is held at a readiness barrier, all
   enrolled terminal/reaped documents remain readable and match enrollment.
4. The barrier opens. Success remains zero; an assertion failure remains 7.
   Inner and ancestor supervision can finalize, release exclusion and admit a
   successor. The nested proof bytes remain unchanged after ancestor completion.
5. The old-behavior control instead deletes the retained directory after
   workload exit but before the immediate supervisor can finish. The supervisor
   reports `FileNotFoundError` and exits 4; its ancestor cannot finalize either.
   No ancestor `reaped.json` is invented, its lease remains byte-identical and
   a successor times out without dispatch. A real nested reaped-record token
   mismatch independently produces the same fail-closed exclusion.

This reproduces the causal mechanism at the reported lifetime boundary, not a
complete reconstruction of the original automatic run. The task's supplied
22-step/missing-state/nested-publication account remains historical evidence.
No original missing publication was recovered or retroactively manufactured.

### Delivered ownership and recurrence coverage

GitHub-sync fixtures now use `createFixtureProofRoot` with private locks, queues
and proof outside a disposable `scratch` directory. All Git repositories and
Git shims are under scratch, so both normal and assertion-error teardown remove
them without removing any enrolled proof. `finishFixtureProofRoot` reports the
retained root even if scratch removal throws.

The standalone boundary suite imports the supported private-fixture root before
running assertions. This clears enrollment/result pointers, not kernel
descendant containment or lease protection. Importing scanner exports does
**not** run that reset: the nested regression retains real enrollment inside
its fixture. Per-fixture lock/queue paths and result-pointer isolation avoid
borrowing live public-release coordination or the enclosing command result.
The assertion callback is confined to the test module, after real sync checks
and inside the same `try/finally`; production supervision has no new fault hook.

| Requirement | Actual case / detecting assertions | Disposition |
|---|---|---|
| R1: proof survives boundary teardown | `nested boundary fixture teardown preserves authentic completion: success` and `assertion-error`, in `worker-finalization-fixtures.mjs`: actual sync assertions run under real acquiring/owned wrappers; repository and shim scratch absent at barrier; ordering worker genuinely enrolled; every nested state/reaped pair matches enrollment before release and remains byte-identical after ancestor finalization. | Delivered; execution results recorded below. |
| R2: failure cannot become validation success | `assertion-error` requires raw 7, finalized ancestor code 7 and safe successor; deletion/mismatch require code 4, no finalized ancestor or synthetic reaped publication, exact retained lease, unchanged original ancestor state after successor denial, and absent successor marker. | Delivered; negative controls are private failures, not successful cleanup claims. |
| Existing real nested/error paths | Existing `--nested-only` Port Authority cases cover normal/error suite teardown, pointer collisions, pre-registration signals, nested cancellation/escalation, wrapper loss and supervisor loss. | Scoped maintenance only; no broad tier result. |
| Scanner policy and historical reporting | The unfiltered standalone boundary entry point remains registered unchanged; historical path/content observations remain reported, never suppressed or waived. | Results recorded below; historical findings are not a clean-release claim. |

### Tested snapshot and rollback

Executable/test snapshot digest:
`3fa8fd339363bddb2d5588ec9d980a0e4128b716ebfac4201ec776cbf4c283d9`.
This is SHA-256 of newline-delimited `sha256sum` output in this order:

1. `scripts/test/public-repository-boundary.test.mjs`
2. `scripts/test/worker-finalization-fixtures.mjs`
3. `scripts/test/fixture-proof-lifetime.mjs`
4. `scripts/test/private-fixture-root.mjs`
5. `scripts/test/nested-finalization-fixtures.mjs`
6. `scripts/test-port-authority.mjs`
7. `scripts/lib/owned-worker.mjs`
8. `scripts/lib/worker-proof.mjs`
9. `scripts/owned-worker.py`
10. `scripts/owned-command.mjs`
11. `scripts/serial-lock.mjs`
12. `scripts/sync-github.sh`
13. `scripts/test/validation-runtime-contract.test.mjs`
14. `scripts/validation-steps.mjs`

Changed source identities:

```text
90b63b6ffd8d69d1c9ba7f72adec3460d36d834c78aaa2ceda7cd0047ddd0ff9  scripts/test/public-repository-boundary.test.mjs
9be582b1f8c9d76ca9927959720f029e6739e46b55ef14b653080b50d228a903  scripts/test/worker-finalization-fixtures.mjs
```

Source rollback consists of reverting these two source changes and this handoff
addition. Do not roll back or delete fixture/live runtime directories, guards,
queues or proof. Reverting source would restore the fixture lifetime defect and
does not repair any historical ownership record.

### Observed maintenance and recovery disposition

Evidence is retained locally under
`generated-artifacts/boundary-proof-maintenance/` (ignored by Git and deployment).
Fixture evidence remains under `.local/retained-worker-fixtures/`. These are
isolated task observations, not transported proof or Main acceptance.

All workload commands below used `node scripts/owned-command.mjs <budget> 1000`
with private fixture resources. The two boundary invocations were consecutive;
the two focused nested invocations used the same delivered executable snapshot,
with no manual lease/proof cleanup between runs.

| Actual command after the owned-command prefix | Execution budget | Terminal outcome / evidence |
|---|---|---|
| `node scripts/test-port-authority.mjs --nested-only` (first) | 240,000 ms | Exit 0; **24 passed, 0 failed**, `nested-1.log`. Includes four new boundary cases and existing nested lifecycle cases; not the full Port Authority workload. |
| `node scripts/test/public-repository-boundary.test.mjs` (first and second) | 180,000 ms each | Both exit 0; `boundary-1.log`, `boundary-2.log`. Each scanned 1,656 tracked paths and 11,879 reachable blobs, reporting **9 historical private-path categories and 63 protected-content findings**. Those historical security observations remain unresolved, not waived or declared clean. |
| `node scripts/test-port-authority.mjs --nested-only` (second) | 240,000 ms | Exit 0; **24 passed, 0 failed**, `nested-2.log`. No manual cleanup after the first sequence. |
| `node scripts/test/validation-runtime-contract.test.mjs` (supplemental) | 180,000 ms | **Exit 124**, execution deadline; `runtime-1.log`. This is incomplete full-runtime coverage, not a passing check or a pre-existing baseline. Its supervisor published matching authentic terminal/reaped proof with code 124. No assertion failure or successful full-suite terminal report was established. |
| Second full runtime invocation | Not dispatched | Stopped after the first diagnostic's timeout. No tier/budget change or passing retry is claimed. |
| `node scripts/publish-failure-gate.mjs --check` | 60,000 ms | Exit 0; **62 required entries verified**, `package-check.log`. No packaged content changed, so the archive was not regenerated. |
| `node --check` on both changed JavaScript files; `git diff --check` | Finite shell check | Passed. |

The boundary, second nested, runtime-timeout and package-check wrapper pointers
were separately resolved to actual matching `finished`/`reaped` publications.
Recorded codes are respectively 0, 0, 124 and 0 (both boundary pointers: 0).
The first nested invocation's owned-command returned zero after confirming
finalization; its individual acquiring fixture proofs remain retained. No
passing workload text alone is used to claim supervisor success.

The extra full runtime diagnostic exceeded the chosen maintenance observation
bound. Its complete result is unverified; the failure is retained without a
pre-existing classification, retry waiver or budget extension. No runtime source
was changed to obtain the targeted results. The required boundary and
worker-finalization recurrence sequences completed twice; broader runtime
acceptance remains explicitly unverified. None of these results is an automatic
`test-fast` PASS, application-tier completion or Main activation.

Before/after inventory compared the accessible validation lease, persistent
guard, workers, queue and recovery records, including names, bytes, modes,
inodes and modification times: **all 2,464 entries unchanged**.
`initial-runtime-inventory.json` and `runtime-preservation-result.json` retain
that observation. This inventory concerns the isolated copy only.
The final handoff and memory-note additions also passed a supervised targeted
`scanPaths` source-boundary check after the two full boundary invocations.

The copied accessible validation record is `phase: cleaning`, lacks a matching
`reaped.json`, and has different boot, PID namespace and mount namespace from
this executor. Existing recovery therefore fails the required authentic
current-boot/current-namespace terminal-and-reaped predicate, independently of
PID absence. No recovery, cancellation, signaling or mutation of that resource
was attempted. Main is inaccessible here: neither this copy nor private fixture
success establishes Main's present state, historical cleanup or activation.
Ordinary validation and dependent Main acceptance remain blocked pending
legitimate availability through the existing applicable recovery rules.

Delivery state: **source repair and targeted maintenance delivered; broader
runtime acceptance unverified; Main-dependent validation BLOCKED; historical
recovery not eligible here**. No Main resource was probed or changed.
Two separate, unadmitted test-only follow-ups were proposed, not executed:
#2378 (boundary-setup cancellation) and #2379 (scratch-removal filesystem refusal).
They do not defer any of the success/assertion/deletion/mismatch guards above
and do not expand recovery policy.
