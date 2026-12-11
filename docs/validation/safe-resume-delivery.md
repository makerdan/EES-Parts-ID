# Safe resume and targeted retry: maintenance delivery

## Scope and authority

Runner/gate maintenance under the approved native assignment, outside live local
admission. No maintenance identity, seal, binding, baseline waiver or live task
record was allocated or changed. The baseline catalog was parsed successfully:
version 1, zero records. The selected canonical Unified and Regression Guard
sources and historical compatibility mappings are unchanged.

Classification: material lifecycle/recovery, reliability and validation-evidence
integrity. The approved R1–R4 normal guard remains applicable. Separate read-only
verification was **not selected**.

## Implemented boundary

The existing guarded tier dispatcher now records private full-step evidence for
sealed task runs. Explicit resume uses the existing one-shot completion context
and unchanged registered command. Diagnostics use the same admission, validation
resource and owned supervisor, select only registered names and return nonzero
through that transport even when the selected diagnostic succeeds.

Only the exact source-only audio-playback and API-fixture-ownership contract
commands are reusable. Every other step reruns, including the composite package
test, mutable database/health checks, generation and disposable-database work.
See [operator commands and retention](parts-id-bounded-retry-and-recovery.md).

## Requirement-to-evidence map

The named cases below are delivered assertions, not claims about historical live
runs. All runtime fixtures create their own Git repository, admitted disposable
plan, private lock, counters and retained worker proof. They never use the live
ledger. The full fixture is called by the existing `validation-runtime-contract`
step; no validation membership or command was added.

| Requirement | Actual cases and detecting assertions | Boundary and disposition |
|---|---|---|
| R1: interruption/unknown cleanup cannot allow overlap or false reuse | `scripts/test/helpers/validation-attempt-fixtures.mjs`, invoked by `scripts/test/validation-runtime-contract.test.mjs`: a live guarded predecessor blocks a successor; kill the actual coordinator after second-step readiness; wait for the independent supervisor to finalize; assert no invented terminal/second-step result and observe successful resume without incrementing the first-step counter. Remove/truncate proof, change worker identity, corrupt result, or leave pending publication: reject before dispatch. | Real registered fixture runner, serial resource and owned-child proof. No elapsed-time/process-absence substitution, lease deletion or fabricated live proof. |
| R2: changed inputs cannot reuse stale evidence | Same helper: change tracked working bytes with unchanged HEAD, relevant Node environment and current task revision; assert rejected resume and unchanged first-step counter. Mutable check must increment again, and package coverage must execute. Eligibility is exact-name/exact-command, source-only, without transient prerequisites. Existing admission/history cases retain stale-workload, contract, seal and revision rejection. | Source/configuration/environment/toolchain identity is checked around each execution, before reuse and at completion. No unchanged-DB inference or cross-environment claim. |
| R3: targeted retry is exact, bounded and diagnostic | Same helper: unknown step/unsupported filter rejection; three successful diagnostic observations each remain nonzero/non-completing; fourth dispatch rejected; original terminal bytes unchanged; diagnostic resume denied. `scripts/test/api-suite-floor-contract.test.mjs` extends selection resolution and per-original-step cap assertions and retains exact file/name, zero/different/multiple assertion, timeout and changed-source controls for the existing adapter. | One retry per invocation, at most three reservations per original failed step, no diagnostic checkpoint promotion or pre-existing-failure claim. |
| R4: resumed completion needs full coverage/final identity/cleanup and cannot reopen PASS | Same helper: valid resumed tier reports 3/3 with verified first-step reuse, freshly executed mutable/package work and unchanged counters; any later resume of that lineage rejects. In-execution source mutation cannot publish tier PASS. `scripts/test/task-admission.test.mjs` rejects diagnostic completion options and transports exactly one resume ID; `scripts/test/task-admission-history.test.mjs` proves that transport retains historical identities. | Existing registered-command success route only; full per-step evidence and final admission/input checks, with the unchanged outer supervisor still governing command success and cleanup. |

## Observed maintenance checks before recovery

**At this point the delivery was blocked.** No live task-tier PASS is claimed.

Final changed implementation/test snapshot:
`b983db58d449ccc182e3c621accf649d7465ae9ff1cbb15b5f079b874cd462e1`.
This is SHA-256 over ordered `path + NUL + file-SHA256 + LF` entries for:

1. `scripts/lib/validation-attempts.mjs`
2. `scripts/run-tier.mjs`
3. `scripts/task-admission.mjs`
4. `scripts/lib/task-admission.mjs`
5. `scripts/lib/tier-lock-check.mjs`
6. `scripts/owned-command.mjs`
7. `scripts/publish-failure-gate.mjs`
8. `scripts/test/helpers/validation-attempt-fixtures.mjs`
9. `scripts/test/validation-runtime-contract.test.mjs`
10. `scripts/test/task-admission.test.mjs`
11. `scripts/test/task-admission-history.test.mjs`
12. `scripts/test/api-suite-floor-contract.test.mjs`
13. `scripts/test/failure-gate-contract.test.mjs`

Observed maintenance commands and finite bounds:

| Command | Observed result |
|---|---|
| `node scripts/test/validation-runtime-contract.test.mjs` | Passed during implementation (300-second transport bound). A later missing-dispatch-evidence fix was rechecked through the isolated owning helper below; no claim of a final whole-tier pass. |
| `node --input-type=module -e 'import {exerciseValidationAttempts} from "./scripts/test/helpers/validation-attempt-fixtures.mjs"; await exerciseValidationAttempts();'` with task context cleared | Passed against the final runtime/helper bytes (180-second outer bound; per fixture command 50 seconds, owned workload 30 seconds, queue 10 seconds). Covers deletion of dispatch evidence as well as missing/corrupt proof and interrupted checkpoint recovery. |
| `node scripts/test/api-suite-floor-contract.test.mjs` | Passed against final selector/budget implementation. Existing five-minute exact-test deadline retained. |
| `node scripts/test/task-admission.test.mjs` and `node scripts/test/task-admission-history.test.mjs` | Passed independently and again as dependencies of the final gate contract; disposable private admission/resources, finite command bounds. |
| `node scripts/test/failure-gate-contract.test.mjs` | Final run passed all 71 checks (240-second outer bound), including diagnostic completion rejection, original/historical admission and package integrity. A calendar-expiring CLI precedence fixture was repaired with its own relative-date catalog; fixed-assessment fixtures remain unchanged. No live baseline was added. |
| `node scripts/publish-failure-gate.mjs --sync` | Final archive refreshed and all 54 required entries verified. Canonical definitions and contract pins unchanged. |
| `git diff --check` | Passed. |
| `env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION -u VALIDATION_RESUME_ATTEMPT pnpm run test-standard` | Started unchanged 57-step maintenance workload with existing 30-minute execution budget. Interrupted during `lint`, before terminal tier success, to close the missing-dispatch-evidence edge case. **Not passed.** Log: ignored `generated-artifacts/safe-resume/standard.log`. |

The background stop ended the standard run's lock owner and independent cleanup
supervisor without publishing the supervisor's final reaped proof.
`.local/serial-validation.lock` therefore remains preserved. Its associated
worker state says `running`, with no `reaped.json` or authentic finalization.
Same-boot process absence was observed but is **not cleanup evidence**.
No lease deletion, force reclaim, fabricated proof or successor standard run
was attempted. This is the exact blocker for dependent validation.

At this point the required final standard maintenance workload remained
unavailable until separately authorized safe ownership recovery was established.
Independent private fixture checks above did not satisfy that acceptance
requirement. The subsequent owner-authorized amendment below resolves this specific
workspace blocker without changing the historical attempt or its evidence.

### Authorized read-only recovery investigation

The owner subsequently selected **Investigate recovery**, with no authorization
to delete the lease or change ownership records. Bounded inspection confirmed:

- `serial-lock-critical.mjs` supports only `acquire`, `attach`, `heartbeat` and
  `release`; release/reclaim requires authentic finalized proof or an explicit
  never-dispatched reservation. No uncertain-owner recovery command is present.
- The retained lease has an attached, previously dispatched worker. Its state
  remains `running`; the owner and supervisor have terminated; no matching
  `reaped.json` or authentic finalization is available.
- A complete readable `/proc` snapshot observed 25 processes, zero unreadable
  entries and no members of the original worker's session/process group. These
  are current observations, not a substitute for the missing cleanup record.
- The existing interrupted-standard recovery handoff documents the same boundary
  and supplies no force-recovery capability. Its earlier owner-directed closure
  applies only to that historical work, not this task.

**Finding at that time:** no supported in-scope recovery path was identified.
Waiting, a missing PID, changing lock paths, restarting compute or writing a
replacement proof cannot reconstruct the original finalization. No signals,
ownership changes, lease deletions, new workloads or historical-record edits
were performed by that investigation. The implementation remained preserved and
the task was BLOCKED at that time.

### Subsequent owner-authorized recovery amendment — 2026-11-10

The owner later authorized recovery of this exact stale lease and explicitly
allowed adding a guarded recovery operation if the existing runner had none. This
amends the earlier read-only finding; it does not turn owner recovery into worker
cleanup proof, native host attestation, task admission or validation success.

#### Exact environment and recovery evidence

- Execution occurred in the **isolated Task #2332 workspace** at
  `/home/runner/workspace`, revision
  `88cb05baf812d75d929ec9764c3ae0ede9a91049`. Git names the local branch `main`,
  but this is the isolated task workspace, not connected main at `1d9a7000`.
- The resolved validation lease was
  `/home/runner/workspace/.local/serial-validation.lock`. Its exact owner was PID
  `69952` / start ticks `150756`; its worker was PID `70005` / start ticks
  `150803`. Both incarnations were absent. Worker state still matched the lease
  token and exact owner/worker identity, and remained `running` with `code: null`.
- The recorded boot ID `f3961c89-babe-4ad4-bcba-f3459260ac45` differed from the
  current boot ID `da2da37b-17ff-4bf2-8c42-1505cb840b29`. No matching `reaped.json`
  existed. The validation queue was empty and no validation runner process
  remained. The stopped `test-fast` workflow was `finished`; the
  `test-standard` workflow was `not_started`.
- `.local/serial-validation.lock.guard` existed as an empty persistent guard file;
  it was not treated as an active lease. The baseline catalog was reread as
  version 1 with zero records. No main runtime records were copied.

The operation used `node scripts/serial-lock.mjs --owner-recover` with the exact
lease, embedded-token and state digests, owner/worker start ticks, recorded boot,
task reference, reason and workspace evidence. It ran under the existing
validation `.guard`, archived the exact lease and state, then retired only the
reviewed active lease. It returned `status: recovered`. The private archive is
under `.local/serial-validation.lock.recoveries/<token-sha256>/`; the original
worker state remains unchanged and no `reaped.json` was created. The recovery
record states `workerCleanupConfirmed: false`, `validationPass: false`, and
`scopeEvidenceIsHostAttestation: false`. The permanent `.guard` remains. This is
owner-authorized stale-lease recovery, **not** successful worker cleanup.

#### Recovery amendment requirement-to-evidence map

| Recovery safeguard | Regression evidence | Result |
|---|---|---|
| Same-boot uncertainty, live owner/worker PIDs, missing reason/scope or an uncertain workspace boundary must block recovery. | `owner recovery rejects same-boot, live-owner, live-worker and uncertain-boundary cases`; each asserts the active lease and worker state remain byte-identical. | Passed in the final 75-case Port Authority suite. |
| Queue entries, changed lease bytes and failed evidence publication must retain exclusion and not publish a successful recovery record. | `owner recovery rejects queued work, changed leases and failed evidence publication`; assertions check the active lease/state and absence of a recovery record. | Passed. |
| Exact evidence must be preserved without fabricating worker cleanup or task success. | `owner-authorized recovery preserves evidence without creating cleanup proof`; verifies exact lease/state snapshots, unchanged worker state, missing `reaped.json`, false cleanup/PASS flags, idempotency and a normal successor acquisition/release. | Passed. Actual recovery preserved the same evidence and made no PASS claim. |
| Concurrent or stale recovery must not affect a replacement lease; custom paths and inherited lock contexts must be rejected. | `concurrent owner recovery is guarded and leaves newer lease evidence untouched`; `owner recovery CLI rejects custom locks and inherited lock context`. | Passed. |

The first run of the expanded Port Authority suite found two implementation
failures in the new fixtures/argument wiring; they were corrected. The final
`node scripts/test-port-authority.mjs` run passed **75 checks, 0 failures**.
Separate focused maintenance checks also passed: task admission, task-admission
history, API/Parts ID selector, validation runtime, and Failure Gate contracts
(**71 checks**). `node scripts/publish-failure-gate.mjs --sync` verified and
refreshed **55 required package entries**, including the new recovery dependency.

#### Required standard maintenance workload

The unchanged command
`env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION -u VALIDATION_RESUME_ATTEMPT pnpm run test-standard`
completed with exit 0: **57/57 registered steps passed**, with no test-budget,
suite-budget or timeout violations. Queue wait was `0.1s`; execution after lock
was `758.2s` against the existing `1800s` budget. The command used the existing
`--allow-no-plan` maintenance route. Afterward the active lease and validation
queue were absent, and no validation process remained.

This is observed **maintenance evidence**, not a live task-bound tier PASS:
Task #2332 remains unadmitted, and no local ID, seal, binding, baseline waiver or
live task record was created or changed. No second completion command, new tier,
or deployment was used.

#### Amended source snapshot

The current implementation/test snapshot is
`cdbc04745d4728d16dd3292c3be0c8d94840b29e80979afe73a7381d9e775011`, computed as
SHA-256 over these 17 ordered `path + NUL + file-SHA256 + LF` entries:

1. `scripts/lib/validation-attempts.mjs`
2. `scripts/run-tier.mjs`
3. `scripts/task-admission.mjs`
4. `scripts/lib/task-admission.mjs`
5. `scripts/lib/tier-lock-check.mjs`
6. `scripts/owned-command.mjs`
7. `scripts/publish-failure-gate.mjs`
8. `scripts/test/helpers/validation-attempt-fixtures.mjs`
9. `scripts/test/validation-runtime-contract.test.mjs`
10. `scripts/test/task-admission.test.mjs`
11. `scripts/test/task-admission-history.test.mjs`
12. `scripts/test/api-suite-floor-contract.test.mjs`
13. `scripts/test/failure-gate-contract.test.mjs`
14. `scripts/serial-lock.mjs`
15. `scripts/serial-lock-critical.mjs`
16. `scripts/lib/serial-lock-owner-recovery.mjs`
17. `scripts/test-port-authority.mjs`

## Activation and limitations

This source enables recording only for newly executed current sealed task runs.
No historical checkpoint was fabricated or recovered. Pre-feature and no-plan
logs cannot supply reusable evidence. Delivery in this task workspace does not
establish merge/main activation, cross-workspace transfer, host restart recovery,
production acceptance or platform-native authorization enforcement. The separate
owner-authorized stale-lease recovery is not host attestation or a general
recovery service.

Storage remains cooperative, bounded and private. Recoverable lineages are not
automatically pruned; capacity exhaustion rejects rather than deleting referenced
evidence. Missing, corrupt or uncertain retained records can block dependent
recovery and require a fresh full tier or separately authorized evidence recovery,
never manual lease removal. Native task status is separate from these maintenance
results.

## Merge retry maintenance observation — 2026-11-11 UTC

The supported merge continuation restarted a pending rebase against incoming
main after local Git metadata alone showed no active rebase. The resolution
retained both main's private-request `--recover` path and this task's exact
validation-only `--owner-recover` path, their dependencies, and the incoming
clock-relative baseline fixture. The archive was regenerated by its publisher,
not manually merged.

Two integration defects were corrected:

- The incoming operation allowlist initially rejected `owner-recover` before
  its handler. The merged allowlist now admits that explicit operation while
  continuing to reject unknown operations.
- The new resume fixture initially omitted main's `lease-recovery.mjs`
  dependency. Its private fixture inventory now includes both recovery helpers.

The current implementation/test fingerprint is
`21714e1e9d0eb65038a706a9becf43a7c81fa378233b6037d7b98d401c25bad7`,
using the same algorithm and the original 17 ordered paths above, followed by:

18. `scripts/lib/lease-recovery.mjs`
19. `scripts/test/lease-recovery-fixtures.mjs`
20. `scripts/test/worker-finalization-fixtures.mjs`

### Observed checks and requirement coverage

- The merged Failure Gate contract passed **71 checks**, including admission,
  historical preservation, completion selection and the combined dependency
  boundary. The publisher verified **57 required entries** after refreshing
  the archive.
- After the dispatch correction, Port Authority reported **78 passed,
  1 failed**. Both recovery modes' positive and negative cases passed. The
  remaining failure was the watchdog-loss fixture timing out before its
  command barrier; its retained worker evidence was finished/reaped with
  code 1, and its active fixture lease was absent. This is not classified as
  pre-existing, ignored, or a passing watchdog-loss observation.
- The first merged standard attempt failed at `validation-runtime-contract`
  because of the missing disposable-fixture dependency. After the dependency
  correction, the real attempt-recovery cases passed, including stale-input
  rejection, bounded diagnostics, between-step reuse and full coverage.
  A direct runtime-suite observation was cut off at its 120-second shell bound;
  it is not a whole-suite PASS.
- The subsequent unchanged `pnpm run test-standard`, with unrelated task and
  inherited lock context cleared, failed at `validation-runtime-contract`
  after **136.3 seconds** in that step (**154.0 seconds** total execution).
  The canonical setup-report fixture waited on the actual shared-test-results
  lease until its finite child deadline returned no terminal status. Later
  standard steps were skipped by fail-fast. No timeout was increased.

R1 and R2 retain the observed rejection/ownership cases, but the missed watchdog
barrier remains an unverified failure path for this merged observation. R3's
attempt/selection diagnostics were observed passing without becoming completion
evidence. R4 correctly remains non-success: the full merged standard workload
has not passed. The earlier 57/57 standard result belongs to its documented
pre-rebase source, not this merged snapshot.

### Separate resource blocker

The validation lease was absent and no validation workload process remained.
The active file blocking the fixture was instead:
`/home/runner/workspace/.local/serial-shared-test-results.lock`.
Its SHA-256 was
`9834031fab47710657dba0247bede683e4129aa9d4db89ba99e80caf0d7f28f6`.
Its owner was PID `360239`, start ticks `626399`; its worker was PID `360267`,
start ticks `626433`. Both process numbers were absent, and the shared-resource
queue was empty.

The exact state and reaped proof matched the lease token, owner and worker,
with finished/reaped code 1, but belonged to boot
`da2da37b-17ff-4bf2-8c42-1505cb840b29`. The execution boot was
`de661d2e-d685-42f4-8b02-c93cb8f9d20c`. The existing proof validator and
private-request recovery route require current-boot finalization, so this
prior-boot proof did not authorize reclaim. PID absence was not substituted
for that missing proof.

This is a different resource from the exact validation lease covered by the
owner's earlier recovery authorization. No lock or queue record was deleted,
no proof was rewritten or fabricated, no resource was bypassed, and the
validation-only owner recovery was not broadened. Further dependent validation
is **BLOCKED** pending separately scoped supported recovery. No merged-snapshot
standard PASS, live task-bound PASS, deployment or final activation is claimed.
