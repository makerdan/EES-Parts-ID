# Safe tier resume and bounded diagnostic retry

Cancellation must keep the owning supervision tree alive long enough to publish
authentic cleanup evidence. See [nested-finalizer guidance](stranded-validation-leases-handoff.md).
Host-wide SIGKILL and process absence cannot authorize resume or release.

## Boundary

For explicit, read-only capacity inspection and optional whole-lineage archival,
see [validation attempt archival](attempt-history-archival.md). Ordinary runs
never automatically archive history; partial archival blocks recording/reuse.

Ordinary invocation still executes a fresh complete registered tier. Only an
explicit resume can reuse evidence. No new tier, command registration, admission
service, native lifecycle authentication or automatic retry is introduced.
Legacy plans and explicit no-plan maintenance remain fresh full runs without
reusable checkpoints. Pre-feature logs cannot be imported into attempt records.

Use the current sealed plan's three returned context variables:
`TASK_PLAN_FILE`, `TASK_LOCAL_ID`, `TASK_PLAN_REVISION`. The executing Agent must
honor actual task closure, cancellation and scope; these scripts do not
authenticate platform approval or reopen tasks.

## Resume

After the prior registered validation command has terminated, prepare its
single completion transport with the attempt ID printed by `run-tier`:

```bash
node scripts/task-admission.mjs check "$TASK_PLAN_FILE"
node scripts/task-admission.mjs completion "$TASK_PLAN_FILE" --resume <attempt-id>
```

Then start **only the plan-selected registered command** through the existing
validation service, exactly as for ordinary completion. Its runner consumes the
one-shot transport and rechecks current admission under the validation lock.
Do not run a second broad completion command. A shell operator who is not
using that service can instead select the same registered command with:

```bash
node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE" --resume <attempt-id>
```

These are alternatives, not two successive runs. Never queue both. Clear any
previously exported `VALIDATION_RESUME_ATTEMPT` before requesting a fresh run;
the completion service normally sets it only inside the consumed transport.

Reuse is deliberately limited to `audio-playback-worklet-contract` and
`api-fixture-ownership-contract`. Both inspect source using Node builtins and
temporary isolated fixture files. Neither needs generated outputs, a live
service, an installed-package runtime, a database, network state or surviving
temporary prerequisites. All other checks rerun, including plan guards, mutable
targets, health, generation, typechecks/lint and the entire composite `test`
step. Heavy recreates its disposable database; no database check is reused.

A reusable result must come from a full registered **sealed bound-tier**
attempt, with complete successful result, retained output and exact independent
supervisor finalization. Reuse is labelled `REUSED` with its original attempt ID,
never relabelled as fresh execution. Full required coverage and final admission,
input and per-step cleanup checks still precede the tier success message.

## When resume is denied

The runner explains the blocker and does not dispatch successor work when:

- The predecessor or any retained lineage workload is live, unknown or lacks
  authentic finalization, including a missing pointer, binding or reaped proof.
- Task identity, sealed revision, governing contracts, tier or resolved commands
  differ; source/configuration, relevant environment or actual interpreter/tool
  identity differs; required evidence is missing, malformed or conflicting.
- The lineage already contains a passing full attempt, or the selected parent
  is a diagnostic rather than a full tier.

Missing results with otherwise verified cleanup are not reusable and run again.
Missing prerequisite outputs can never be justified by an unchanged filename or
connection setting. The only eligible checks have no transient prerequisites.

Applicability covers actual tracked and non-ignored working-tree bytes, paths,
file modes, HEAD, installed dependency manifests, actual Node/interpreter/tool
bytes and versions, workspace path and kernel boot identity. Relevant environment
values are salted and hashed, never written or logged. Identity is checked
before and after execution, before reuse, and at full-tier completion. This is
cooperative same-environment evidence, not hostile-code attestation or a
machine-bound admission requirement. Fresh validation does not require an old
checkpoint. Cross-environment or post-restart recovery is not claimed.

Never manually remove a lease, force-unlock, infer termination from elapsed time,
repair old logs into proof, or signal a predecessor to make resume possible. A
source or toolchain change calls for a fresh complete bound tier, not weaker
reuse. Uncertain cleanup normally means reporting the exact resource/evidence
blocker; only the separately authorized, narrow recovery below can retire a
verified stale validation lease.

## Owner-authorized stale validation lease recovery

The former prior-boot exception has been replaced by
[guarded owner-authorized recovery](owner-authorized-lock-recovery.md).
Authorization permits an exact-incarnation request, not release without safety
evidence. Ordinary acquisition never invokes it automatically.

Use the existing `serial-lock.mjs` entry point only after the exact current
workspace, lease bytes, worker-state bytes, process incarnations, kernel boot
identity and validation waiter queue have been reviewed. The operation requires
all of the following explicit bindings:

- `--resource validation` and the canonical workspace
  `.local/serial-validation.lock` plus its validation queue.
- SHA-256 digests for the exact lease, embedded token and worker-state record.
- The recorded owner and worker PIDs **and** start ticks, exact state path and
  recorded boot ID may optionally be supplied as additional review assertions.
  Missing records, age and environment mismatch do not deny authorization.
  PID absence and boot changes never establish cleanup.
- The task reference, a nonempty owner reason and a bounded description of the
  verified environment boundary. This text is recorded as operator-provided
  scope evidence, not as host attestation.

Example invocation after collecting those exact values from one reviewed
snapshot (run from the workspace root):

```bash
env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION \
  -u VALIDATION_RESUME_ATTEMPT \
  -u SERIAL_LOCK_RESOURCE -u SERIAL_LOCK_PRIORITY -u SERIAL_LOCK_FILE \
  -u SERIAL_LOCK_INHERITED_FILE -u SERIAL_LOCK_QUEUE_DIR \
  -u SERIAL_LOCK_HELD_PID -u SERIAL_LOCK_HELD_RESOURCES -u SERIAL_LOCK_HELD_TOKEN \
  -u OWNED_WORKER_LEASE -u OWNED_WORKER_TOKEN -u OWNED_WORKER_STALE_MS \
  node scripts/serial-lock.mjs --owner-recover --resource validation \
  --lease-sha256 "$LEASE_SHA256" --token-sha256 "$TOKEN_SHA256" \
  --state-sha256 "$STATE_SHA256" --owner-pid "$OWNER_PID" \
  --owner-start-ticks "$OWNER_START_TICKS" --worker-pid "$WORKER_PID" \
  --worker-start-ticks "$WORKER_START_TICKS" \
  --worker-state-path "$WORKER_STATE_PATH" \
  --recorded-boot-id "$RECORDED_BOOT_ID" --task-reference "$TASK_REFERENCE" \
  --reason "$OWNER_REASON" --environment-evidence "$SCOPE_EVIDENCE"
```

The command takes no workload command or `--` separator. It publishes a private,
durable exact-incarnation claim under the existing guard before any stop request.
The claim inhibits acquiring, attaching, dispatching (including reentry), releasing
or automatically reclaiming the resource. Queue entries need not be deleted.
Cleanup runs outside the guard in the original enrolled supervisor.

The original current-environment supervisor may consume a cooperative stop
request and publish complete nested ECHILD evidence. Only the existing guarded
safety verifier may then release. Where that supervisor/proof is unavailable,
the result is a specific capability denial retaining exclusion. No host
retrospective termination attester or effective resource fence is installed.
All records explicitly deny validation success; successful release additionally
confirms workload cleanup. Historical v1 outcomes remain historical records,
not reusable safety authority. Full validation/admission obligations remain.

### Interrupted-cleanup regression coverage

**Historical delivery below; not current recovery instructions.** Its former
authorization-plus-absence exception is superseded by the safety gate above.

This owner-directed gate-maintenance repair does not allocate a live task ID,
change a binding or workload, or supply task-tier PASS evidence. Canonical
Failure Gate Unified and Regression Guard definitions and pins remain unchanged.
The inspected baseline catalog is version 1 with zero records. Classification:
material lifecycle, recovery and validation-evidence integrity.

| Requirement | Detecting regression in `scripts/test-port-authority.mjs` |
|---|---|
| R1: an interrupted prior-boot `cleaning` state can be administratively retired without claiming completion | Running/null and cleaning/1, cleaning/0 and cleaning/124 fixtures require exact archived and unchanged original bytes, actual phase/code, false cleanup/PASS flags, absent reaping proof, idempotent recovery and a normally finalized successor. The former running-only predicate rejects these cleaning fixtures. |
| R2: the extra state must not relax ownership or evidence checks | Same-boot cleaning, occupied owner/worker, queued work, changed lease/state digests and failed publication must deny recovery and preserve exclusion and original evidence. Existing running-state denial cases remain covered. |
| R3: historical records remain usable, but malformed or mislabelled records must not pass | Legacy running recovery records without `stateCode` remain idempotent; invalid state/code combinations and a cleaning archive with a changed exit code are rejected. Concurrent recovery, replacement-lease protection and canonical CLI restrictions remain covered. |

The maintenance command is the existing finite owned supervisor around
`node scripts/test-port-authority.mjs` (240-second workload bound, 2-second
termination grace), using private fixture resources, not the retained live
validation lease. Output is retained at the ignored
`generated-artifacts/validation-lock-recovery/port-authority.log`.
Separate read-only verification was not selected. Administrative recovery
remains distinct from full task validation and does not resume any worker.

#### Observed maintenance and administrative outcome

The maintenance suite reported **93 passed, 1 failed**. The owner-recovery
cases above passed. The nested-wrapper-loss case failed with
`leaf did not exercise TERM before escalation`; the enclosing owned supervisor
returned exit 4 and reported a missing fixture state file after suite teardown.
This result is not a full maintenance PASS or an ordinary task-tier PASS.
Its relationship to the changed code remains unresolved; it was not waived,
labelled pre-existing, or repaired as part of this administrative recovery.
Retained uncertain fixture evidence was not deleted.

Tested source SHA-256:

- `scripts/lib/serial-lock-owner-recovery.mjs`:
  `4c43d215e16cdf8406c9299cdc4e087fddf87c8f8ec22d7d5e1302257f911ff4`
- `scripts/test-port-authority.mjs`:
  `2d2c20c16b2d5d4f63749aed6467b1f5718e5b94ab9ba17fe983cb55a1a2c60f`

Under the owner's explicit instruction to clear validation locks, the supported
`--owner-recover` operation subsequently returned `status: recovered` for the
single reviewed active validation lease. Exact lease/state digests and identities
were rechecked before dispatch and under the persistent guard. The original
worker state remained byte-identical; the archive preserved both snapshots and
recorded the actual `cleaning` phase and exit code 1, with cleanup/PASS flags false.
The task reference is association with the blocked parity-repair work, not a
claim that its EEXIST repair, admission or validation has completed.

No live identity, seal, binding, workload, historical result or canonical pin was
changed, and no task was resumed. The runtime distribution was refreshed through
its publisher. Rollback may restore the previous helper/test/distribution source
without resetting local state: retain the recovery archive, original worker
proof, all later issued identities and any successor lease. Never recreate the
retired lease over a successor or turn administrative recovery into cleanup proof.

## One explicit diagnostic retry

Resolve a **recorded failed registered step** within the admitted bound workload:

```bash
node scripts/task-admission.mjs retry "$TASK_PLAN_FILE" \
  --retry-attempt <failed-full-attempt-id> --retry-step <registered-step-name>
```

No shell text is accepted. Each invocation performs one selected retry. A failed
original step allows at most three diagnostic reservations, counting interrupted
attempts and different exact test names against the same cap. Failed and passing
diagnostic outcomes never overwrite the first failure or supply checkpoints.
Changed source after a fix may be diagnosed, but cannot reuse earlier evidence.

Other workloads support whole-step retry only. For a failed `test` step, the
existing Parts ID exact-file/full-Jest-name adapter is also supported:

```bash
node scripts/task-admission.mjs retry "$TASK_PLAN_FILE" \
  --retry-attempt <failed-full-attempt-id> --retry-step test \
  --retry-test-file components/__tests__/sizeLabel.test.ts \
  --retry-test-name 'getSizeLabel returns the size field when set'
```

The adapter rejects traversal, escaping symlinks, missing/duplicate/unsupported
arguments and invalid file/name pairs. It requires exactly the selected file and
exactly one executed assertion with that full name; zero matches, extra/different
tests, invalid result evidence, timeout or source mutation fail. It retains the
existing five-minute Jest deadline. Other step deadlines and lock budgets are
unchanged. A selected Parts ID retry does not run or claim the rest of `test`.

Diagnostic output explicitly says `DIAGNOSTIC ONLY`. Even a successful observation
returns nonzero through the registered transport so it cannot be labelled a tier
PASS by an existing validation caller. Read the diagnostic `observation` in its
terminal record rather than interpreting that deliberate nonzero as a new
product failure. A passing retry establishes intermittency or a successful
diagnostic observation, **not pre-existing provenance or task completion**.

## Retained evidence and limits

Private ignored `.local/validation-attempts/<attempt-id>/` contains:

- `start.json`: version, task/revision/contracts, resolved full workload,
  applicability hash, mode, parent/lineage, exact diagnostic selection and owner.
- `step-N.json`: pre-dispatch intent and unique binding token.
- `worker-N`, `.binding.json` and `workers/`: exact retained supervisor pointer,
  ownership binding and positive state/reaped proof.
- `worker-N.output.json`: private bounded output head/tail (base64, 8 KiB total,
  explicit byte count/truncation), retained separately from ordinary command logs.
- `result-N.json`: executed or reused evidence, result, applicability, exact
  worker identity/output hash or originating full-step checkpoint.
- `terminal.json`: immutable terminal outcome, final identity and, for diagnostic
  attempts, a distinct observation with `completionEligible:false`.

For example, inspect `start.json`, `terminal.json` and the selected step's result
with a normal local file reader; follow `parent`, `lineage` and `from` rather than
discarding the original failure. A killed coordinator has no invented terminal
outcome; its full owner and dispatched-step proofs must establish cleanup.

Records are versioned, exclusive, private and synced. An unavailable or partial
publication cannot yield a successful resumable result. The store accepts at
most 256 attempt reservations, 60,000 bytes per JSON record and the registered
finite step inventory; it refuses capacity exhaustion instead of deleting
referenced evidence. Recoverable lineages and their proof/output are retained
together. Ordinary observer logs keep their existing 30-day/size policy;
checkpoint support does not depend on a pruned observer log. There is no
automatic evidence pruning, log reconstruction or storage-repair command.

## Maintenance evidence

See [the delivery map](safe-resume-delivery.md) for R1–R4 cases, tested source
identity, actual maintenance commands/results and remaining limits. Source
delivery and disposable fixtures do not establish live historical recovery,
ordinary task-tier PASS, main activation or platform-native enforcement.
