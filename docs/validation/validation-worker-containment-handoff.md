# Validation worker containment delivery

## Subsequent nested-finalization maintenance

See [the stranded-lease delivery map](stranded-validation-leases-handoff.md) for
coordinated nested shutdown, failed-launch proof, private boundary checks and
the separate unresolved live-acceptance boundary. Earlier evidence below is
historical and has not been rewritten.

## Scope and authority

This is the delivery record for the approved **Prevent validation workers from
outliving their lock** plan, addressing RUNTIME-F001/F002/F003/F007. Starting
source: `ccf0c4ae4b5cca97a9049a01206dfffb43056955`. The audit's earlier
source-only findings are not claimed as runtime reproduction.

Execution uses the canonical Failure Gate **owner-directed gate-maintenance
exception**: only gate runners, gate tests, packaged dependencies and guidance
change. No ordinary task ID, seal, binding or ledger entry was minted.
The intended workload remains `test-standard`; any execution here is reported
as maintenance evidence, not an admitted ordinary-task PASS.

Full canonical contract fingerprints verified at preflight:

- Failure Gate: `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Regression Guard: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
  This current adopted package supersedes the draft's older fingerprint.

Classification: material lifecycle/reliability and error-path repair.
Guard form: normal coverage, with deterministic private process barriers.
Baseline catalog: valid version 1, empty; no ignored failures. A passing retry
shows intermittency, never pre-existing provenance.

## Requirement map

| Requirement | Delivered boundary and detecting assertion | Result |
|---|---|---|
| R1: nested/detached work cannot escape normal exit, timeout or cancellation | `scripts/owned-worker.py` is a Linux subreaper. `scripts/test-port-authority.mjs`, `subreaper contains detached descendants through normal/timeout/cancel/wrapper-loss/term-reparent`, queues a successor behind a registered detached leaf, then checks exact status, leaf death before successor dispatch, and unrelated fixture survival. | See execution evidence below. |
| R2: executable work follows recoverable registration | `scripts/lib/owned-worker.mjs` publishes the startup barrier, `serial-lock.mjs` attaches its state under the tokenized kernel guard, then dispatches. `registration failure never dispatches and hung helpers finish finitely` rejects attach and hangs attach behind a bounded helper; the workload marker stays absent. | See execution evidence below. |
| R3: finite queue, execution, helpers, drain and cleanup | `serial-lock.mjs` bounds helpers with independently supervised `owned-command.mjs`; `run-tier.mjs` bounds every step by remaining tier time. Fast gets 900,000 ms. Existing queue/budget/cancellation/output fixtures remain, plus the hung-helper case. Cleanup expiry returns 4 without releasing unknown ownership. | See execution evidence below. |
| R4: lost watchdog retains exclusion and state | `serial-lock-critical.mjs` only releases/reclaims an explicit never-dispatched reservation or positively finalized worker. `unknown watchdog state retains exclusion without age-based recovery` and `watchdog loss ends supervision nonzero and preserves its uncertain lease` assert queue timeout, absent successor marker and retained state. The real lost-watchdog fixture independently stops only its recorded test incarnation and retains the uncertain lease directory. | See execution evidence below. |
| R5: Bash reparenting cannot evade escalation | `test-all.sh` runs every preflight, suite, publisher and reporter through `owned-command.mjs` under one remaining global budget. Its exit trap has finite waiting and retains uncertain runtime directories. `validation-runtime-contract.test.mjs` covers hung preflight/report and exact setup status; the detached/TERM-time reparent cases exercise the shared owning boundary. | See execution evidence below. |
| R6: preserve unrelated workloads and resource order | Named resources, priority scale, same-resource reentry and parent-path isolation are unchanged. Existing serialization/FIFO/priority/codegen tests remain; new fixtures assert an unrelated child survives. No live development service was stopped or restarted and no live lease was manually reclaimed. | See execution evidence below. |

## Runtime design and limits

The independent supervisor stays alive after the command leader exits and uses
kernel `waitpid(...)=ECHILD`, not a process-group rescan, as final cleanup proof.
TERM and KILL repeatedly address current owned descendants, including adopted
children after reparenting. PID/start-tick checks prevent signaling reused
incarnations. The watchdog has private output pipes; diagnostic writes tolerate
a disappeared reader so wrapper loss cannot abort cleanup. Output draining is
bounded separately after a positively finalized worker exits.

Unknown, corrupt, missing, legacy or interrupted worker state never means
stopped. A failed release retains finalization evidence so a successor can
recover safely; successful release removes only that worker's terminal state.
An unfinished watchdog or unconfirmed cleanup needs a separately authorized
recovery operation; this repair adds no recovery authority, adapter or coordinator.

That successful-release deletion describes the original delivery, not the current
contract. Subsequent maintenance in
[`worker-finalization-proof-handoff.md`](worker-finalization-proof-handoff.md)
retains resource/token-associated terminal proof through release and recovery,
requires exact matching reaping proof plus worker termination, and distinguishes
confirmed release from an already-missing lease. It does not reconstruct missing
historical proof or change the failed/passed results recorded below.

This is cooperative, local Linux process containment, not a hostile-code sandbox,
remote-job ownership, cross-host lock or guarantee against uninterruptible
kernel/filesystem failure. A lost watchdog can leave work needing recovery, but
cannot make its uncertain lease available to a successor.

## Execution evidence

- Focused `validation-runtime-contract.test.mjs`: PASSED, including preflight
  timeout/failure summaries and canonical tier setup fixtures.
- Focused `test-port-authority.mjs`: 55 passed, 0 failed before the additional
  inherited-deadline regression was added. This alone is not ancestor-context
  acceptance.
- Registered `test-standard`, run `T-wCsWhzChQABHfJwiL5P`, observer
  `fd002a96-c547-4b3d-9efa-2aaecee0874a`: FAILED at `port-authority-contract`.
  Earlier steps including runtime contracts, public boundary, typechecks and
  lint passed; all later steps were skipped. Do not claim standard passed.
- That run exposed inherited lease timing being read from a nested caller's
  resource settings. The repair binds timing to the issuing lease and adds
  `nested resource settings cannot change the inherited lease deadline`.
  Final scoped ancestor-context results and any explicitly authorized standard
  retry will be recorded here. No baseline waiver was added.

- Scoped ancestor-context `test-port-authority.mjs`: 55 passed, 1 failed in
  the new inherited-deadline fixture, whose inner resource accidentally reused
  the outer fixture's queue directory. The inner queue is now explicitly
  private; a bounded reproduction of that exact case passed, checked the
  workload marker and confirmed both leases were released. The other 55
  ancestor-context cases passed, including real watchdog loss.
- Focused `failure-gate-contract.test.mjs`: PASSED, 62 checks. Its disposable
  admission fixture now includes all three supervisor dependencies. No live
  admission records were created.
- Packaged distribution: 30 required entries verified against current sources.
- `git diff --check`: PASSED.

The owner explicitly authorized one standard retry in the active conversation.
Registered run `AYLugD4E-zJ_X0opekAml`, observer
`451f16da-adc6-42c5-8fa2-0188ed5843ae`, FAILED at
`validation-runtime-contract` after 308.8 seconds of queue wait and 45.9 seconds
of execution. It did not reach the previously failing port contract or later
standard members. The missing preflight PID file showed that the one-second
fixture deadline expired before its intended hung child was dispatched; it
was not evidence of a leaked child. The two hung-preflight fixtures now allow a
three-second inner budget, still bounded independently by ten/twenty-second
outer deadlines. They continue to require recorded children and confirmed
cleanup rather than accepting a timeout before launch as cleanup evidence.

The standard runs remain FAILED, not waived. No further broad run is authorized.
Implementation is delivered locally; final acceptance and task completion remain
unresolved. The corrected `validation-runtime-contract.test.mjs` PASSED in the
same ancestor-supervised context using the private
`runtime-contract-acceptance-private` resource and a 180-second outer bound.
Bash, Python and Node syntax checks also passed. A scoped pass does not convert
either failed standard run into a successful standard result.

The owner subsequently authorized another standard attempt. Registered run
`6CtgzIFydyX0c4hUTKFaJ`, observer
`a131ff6b-694a-4033-a7da-85100fadb27d`, reached `spec-check-tests` and failed one
existing token-replacement assertion. Before that failure all 56 process
ownership cases, the runtime contracts, public boundary, lint, typechecks,
bundle, codegen and other preceding standard members PASSED. The independent
watchdog can correctly detect a replaced lease before the internal codegen
runner rejects it. The codegen fixture now requires either the exact runner
exit-2/rejection pair or the watchdog exit-1/lease-loss pair, no generation
marker, and preservation of the successor token. The unchanged direct-runner
test still requires exit 2.

Focused `pnpm --filter @workspace/api-spec test` then PASSED all 3 suites / 86
tests. This is an existing ownership/error-path test update, not an application
change or baseline waiver. Only the five fail-fast-skipped standard members are
being checked next, under the existing `validation` resource with a finite
30-minute execution budget and the original commands, in original order:
package sync, Failure Gate contract, protected-map authorization, workspace tests
under `shared-test-results`, and serve-proxy smoke. No coordinator, adapter,
additional workload, or heavier tier was introduced. All prior failed run
results remain failed; assembled maintenance evidence is not a clean ordinary
task-tier PASS.

The scoped remainder finished with these results:

- Package sync: PASSED, 30 required entries verified.
- Failure Gate contract: PASSED, 62 checks.
- Protected-map authorization: PASSED, 30 tests.
- Workspace tests: FAILED. Canvas passed; Parts ID passed all 201 suites /
  2,489 tests. API db-serial ran 9 passing suites / 98 passing tests with one
  skipped suite/test. API parallel ran 124 passing suites / 1,917 passing tests,
  and failed `bootstrapAdminClerkFetchFailed.test.ts`, assertion
  `bootstrap write failure is logged`: the test expects an `err: Error`
  payload, whereas the actual logger emits `{errorName, requestId}`. The API
  phase combiner also rejected a db-serial assertion duration as non-finite or
  negative, so no valid aggregate API result was published. The outer harness
  correctly rejected the missing API result rather than reporting success.
- Serve-proxy smoke, run separately after fail-fast: PASSED, 12 checks.

Neither the auth middleware/test nor the API phase combiner was changed by
this repair. No pre-existing provenance waiver is asserted, no baseline entry
was added, and these failures remain unresolved. They block an overall standard
acceptance claim, despite passing containment-specific checks. Further changes
outside the authorized gate scope or an administrative closure with acceptance
deferred require the owner's direction.

An unrelated working-tree `.replit` removal of one `exposeLocalhost` setting was
already present before the last approved attempt and was left untouched.

## Owner-directed closure and separated API work

The owner explicitly chose `Close with acceptance deferred` for this task.
Record closure as `completionMode: owner_direction`, not validation PASS.
The bounded worker and lock changes are delivered, but standard validation did
not pass because of the unresolved API workspace failures above.

At the owner's later direction, the two independent API blockers were separated
for follow-up:

- Task #2284, **Fix API phase result timing** — Draft. It covers the invalid
  db-serial duration, root-cause diagnosis and repair while retaining fail-closed
  result validation. Run this first.
- Task #2287, **Keep admin failure tests aligned with safe logs** — Draft. It
  covers the stale test expectation without changing the logger or admin behavior.
  It must be locally admitted before any implementation or validation. Its
  full standard result also depends on the phase-duration blocker being resolved.

These drafts are not completed fixes and do not retroactively validate this
task. The API test files remain unchanged. The owner must accept/start and
locally admit the relevant task before its code can be changed.

Current source snapshot digest:
`f43390a7ae1847f9de0c54c3069ca13bc9f97c0d8714326e8b08bc1433b8ef24`.
This is SHA-256 of the newline-delimited `sha256sum` output, in this order:
`package.json`, `scripts/serial-lock.mjs`, `scripts/serial-lock-critical.mjs`,
`scripts/owned-worker.py`, `scripts/owned-command.mjs`,
`scripts/lib/owned-worker.mjs`, `scripts/run-tier.mjs`, `scripts/test-all.sh`,
`scripts/test-port-authority.mjs`,
`scripts/test/validation-runtime-contract.test.mjs`,
`scripts/test/task-admission.test.mjs`, `scripts/validation-steps.mjs`,
`scripts/publish-failure-gate.mjs`,
`lib/api-spec/src/__tests__/ensure-codegen.test.ts`.

## Downstream ownership

The existing runtime follow-up #2088 must consume these shared repairs rather
than reimplement them. #2097 concerns a different bundled engine; its cleanup
acknowledgement work is not duplicated here. No additional overlapping follow-up
batch is needed.

Separate read-only verification: not selected. Required completion review, if
configured by the platform, belongs to task completion rather than this record.

## Subsequent API phase result timing delivery

The earlier record above captures the state of the workspace validation
containment work before its separate API tasks were admitted. The API timing
repair was implemented at locally admitted revision 1 with the following
evidence; overall task acceptance remained incomplete:

- The historical failing phase artifact was unavailable in the accessible
  validation-run records, so its original assertion could not be identified.
  A deterministic API wrapper fixture now reproduces a malformed string
  duration in `fixture-0.test.ts`, assertion
  `inventory edit saves the updated description`.
- The installed Jest Circus source computes duration from the test start time;
  the shared validator continues to accept `null` only for pending, skipped
  and todo assertions. A string duration is invalid evidence and is rejected.
- The error report names only the phase, source basename, bounded assertion
  label and duration shape. It omits raw failure details and absolute paths.
- The fixture proves invalid evidence is non-passing, is not copied to the
  caller, and leaves no phase directory or internal result artifact. Valid
  `db-serial` and `parallel` results still merge.
- `scripts/test/api-suite-floor-contract.test.mjs` and
  `scripts/test/validation-runtime-contract.test.mjs` passed. The focused API
  auth-log blocker suite passed 1 suite / 4 tests before the registered
  `test-standard` run.
- Before syncing with the latest project version, registered `test-standard`:
  **PASSED**, run `G0SdqicKcalJugINq109D`, 527,474 ms. Its log is
  `.local/state/workflow-logs/G0SdqicKcalJugINq109D/validation.shell.exec.0`.
- After syncing, the completion check's `test-standard` run failed before the
  workspace test step at `ci-validation-parity-contract`. Its bounded
  `test-all` fixture could not find `run_timeout_report`
  (`scripts/test/ci-validation-parity-contract.test.mjs:225`). The callback
  also ran the other configured tiers, which failed at the same shared
  contract. This path is outside the task diff; no baseline waiver or unrelated
  fix was made. The latest tree therefore does not have a passing standard run.

The exact historical assertion remains unknown because the original artifact
was not retained. The regression fixture and new safe diagnostic identify the
source assertion for any future malformed result.

### Authorized aggregate-report fixture repair

The owner subsequently authorized repairing the shared report fixture. The
supported amendment preserved the task identity and standard tier at revision 2,
resealing against the current validation workload.

- `scripts/test-all.sh` now supervises an executable `bash -o pipefail -c`
  pipeline instead of trying to execute a parent-shell function by name. Report
  and manifest paths are positional arguments, and both the reporter and `tee`
  remain inside the owned process tree.
- The CI parity source contract now checks that executable invocation and its
  argument boundary. Existing executable fixtures cover successful retained
  diagnostics, rejected evidence and stalled reporter termination.
- API suite-floor, CI validation parity and validation-runtime contracts all
  passed after this repair.
- Registered **standard** run `9pt3iEEhDnRvdFCQCB1sQ` failed at
  `port-authority-contract`, after the repaired contracts, type checking and
  linting passed. Its observer log is
  `validation-runs/f8fe7d32-48d9-40e6-8c8c-cd35402434cf.log`.
- A bounded, isolated retry under the validation lock preserved revision 2
  context and reproduced the same result: 55 cases passed and two failed:
  `serial lock reclaims a stale-heartbeat worker group before successor execution`
  and `serial lock bounds repeated crash recovery and preserves priority fairness`.
  Both timed out waiting for worker attachment.

The serial-lock implementation and its tests were not changed by this repair.
No failure was waived, and no extra tier was selected. The fixture repair is
delivered, but overall task acceptance remains incomplete because the required
standard workload is not passing.

### Authorized serial-lock recovery fixture repair

The owner subsequently authorized repair of the two recovery tests. Supported
plan amendment revision 3 retains the standard tier and adds the readiness
recurrence guard; it does not waive the earlier failed run.

The readiness helper had compared the fixture command PID with the lease's
registered subreaper PID. It now verifies the supervisor's live start ticks,
running state and the command's actual parent relationship. Controlled negative
cases reject partial identity, stale ticks, mismatched state, undispatched state
and unrelated command ancestry. The real stale-heartbeat and repeated crash
fixtures retain all their original non-overlap, cleanup and priority assertions.
The lock implementation is unchanged.

The bounded serial-lock contract passed **57 cases, 0 failures** under revision 3
context. Registered standard run `nTEVmrkcgFIxkRdU-5q66` then **PASSED**, exit 0,
in 542,188 ms against that same admitted revision and repaired tree. Its terminal
log is `.local/state/workflow-logs/nTEVmrkcgFIxkRdU-5q66/validation.shell.exec.0`;
the observed workload log is
`validation-runs/b04e5e27-fcd0-4c43-a83c-b442620a4f19.log`.
This supersedes the earlier failed runs for current acceptance without erasing
their evidence. No baseline waiver or additional validation tier was used.
