# Timeout cleanup repair

Owner-authorized gate maintenance, separate from the admitted parity-report
rebuild. The original isolated task worker remains paused. This work does not
change task identities, bindings, baselines, or uncertain retained leases.
Independent review is not selected.

## Scope and starting evidence

The prior full fast run failed cancellation and detached-child timeout cleanup.
Its supported isolated retry passed cancellation but repeated timeout exit 4
instead of 124 (108/109 cases passed). This does not establish a pre-existing
failure or waive either case.

The current runtime is a fresh environment; earlier temporary shell logs are no
longer available. Retained fixture state and the earlier handoff are preserved.
A bounded, owner-directed maintenance run of the existing Port Authority suite
is collecting current evidence before changing runtime behavior.

## Regression Guard

**Covers:** A timed-out worker with detached, TERM-ignoring descendants must
finish bounded cleanup, preserve timeout status, and release exclusion only
after authentic kernel reaping and durable proof.

**Test location:** `scripts/test/timeout-cleanup-latency.test.mjs`, invoked by
`scripts/test/worker-finalization-fixtures.mjs` in the existing Port Authority
suite; the detached-descendant timeout case remains unchanged.

**What it checks:** Exit 124, no surviving owned incarnations, a finalized
incarnation-bound proof, no early successor dispatch, and an unrelated process
left alive. Missing proof must continue to retain exclusion.

## Delivery status

The deterministic regression delays durable cleaning-state publication by
350ms, with a 100ms TERM grace and a signal-ignoring command. The old worker
returned 4 rather than 124, reproducing the same failure class independently
of host load. This does not prove that every earlier timeout had that cause.

The repair makes the existing wrapper finalizer-drain allowance available to
all workers, not only those with registered nested callers. It does not extend
execution or TERM/KILL grace, reset inherited parent deadlines, waive ECHILD
or durable proof, or alter the wrapper's outer bound. It also removes redundant
full-process discovery previously used only to choose that allowance.

The focused regression passed twice consecutively after the repair:
`node scripts/owned-command.mjs 20000 1000 node scripts/test/timeout-cleanup-latency.test.mjs`.
The same command failed against the old implementation. The distributed
Failure Gate archive was synchronized and its 62 required entries verified.

The fresh pre-repair Port Authority maintenance run returned 107/109, with
different failures at the strict heartbeat/stale boundary and completion
before budget. Its detached timeout and cancellation cases passed; these
observations do not waive the earlier failures. Post-repair suite results and
the admitted report's full-tier acceptance remain pending.

Post-repair maintenance returned **109/110**, including the new regression,
timeout, cancellation, uncertain-proof retention and nested finalization cases.
The normal detached-child case failed waiting for its startup marker (before
cleanup). The strict heartbeat and completion-budget cases passed on this run,
which establishes intermittency only. No failure is waived or baselined.
The remaining startup observation prevents claiming suite-wide acceptance.

The failed normal fixture retained a finished/reaped supervisor proof but no
workload PID ledger or ready marker. Its four-second readiness timer began
before acquisition and attachment, whose existing bounds are five and ten
seconds. The test now allows 20 seconds for that combined startup observation.
No worker budget, queue limit, cleanup grace, expected exit or successor-safety
assertion changed. This prevents fixture teardown from killing a publisher
before its legitimate startup allowance elapses.

## Final acceptance

The admitted report's full fast tier passed **45/45** steps, including
**110/110** Port Authority cases, in 681.2 seconds. The supervisor exited zero
and the main validation lease was absent afterward. Source tested:
`ad92cfbd840becc39dd609915774af861e60ccef`, with the refreshed report and project
memory note present. Subsequent edits only record these results.

Evidence: `.local/validation-attempts/3f033dac-d7b6-464b-b32a-f02bcaaed9be`.
Command: `TASK_PLAN_FILE=.local/tasks/e8db2456-6128-41b8-a705-4ad9ddc33c06.md TASK_LOCAL_ID=e8db2456-6128-41b8-a705-4ad9ddc33c06 TASK_PLAN_REVISION=1 node scripts/run-locked-tier.mjs .local/tasks/e8db2456-6128-41b8-a705-4ad9ddc33c06.md`.

An earlier attempt stopped on input drift because the executor edited a project
memory note during validation; that attempt is not a passing run. The final run
used an unchanged workspace. Earlier failures remain recorded and no baseline
waiver was used. This repairs an existing control, not a new runtime activation.
Native task status has not been changed; the original worker remains paused.
