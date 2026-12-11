# Explicit stale-lease recovery

For owner requests (including missing historical receipts and other environments),
use [the current owner recovery policy](owner-authorized-lock-recovery.md).
The ordinary `--recover` verifier described below remains unchanged. Its proof
restrictions are not restrictions on owner authorization.

## Standing authorization and owner identity

The owner has pre-authorized the project's supported recovery commands for the
exact stranded item when they prove the recorded owner and its owned processes
are gone. No additional approval is required for that proven scope. Name this
standing authorization in the recovery reason. Live, remote, unknown or
unprovable ownership still blocks; report the reason and stop. Never delete by
age, signal processes, edit live records by hand or treat recovery as a PASS.
The interrupted attempt remains INCOMPLETE; rerun its bound tier normally.

New per-task attempt owner records retain `bootId` alongside the existing PID
and process start ticks (`startTicks`). The existing pre-queue same-task
supervisor check treats a differing recorded boot ID as owner death. Same-boot
records still use exact PID/start-tick liveness; records without a boot ID keep
their old behavior. This does not bypass serial-lease cleanup evidence,
finalized/reaped proofs, nested-worker checks, seals, bindings or admission.
Per-task admission transaction locks are kernel `flock` locks, not separate
JSON owner records; no new lock format or recovery subsystem is introduced.

For a **Port Authority bundled lease only**, use its installed recovery route:

```sh
node .agents/skills/port-authority/scripts/recover-lock.mjs \
  --lock /absolute/path/to/the/blocked/port-authority-lease \
  --reason "Port Authority standing recovery: <observed block>"
```

Use `--dry-run` first if the block is unclear. The command proves quiescence and
quarantines evidence; report its result and quarantine path. It is **not** a
replacement recovery command for this project's `.local/serial-validation.lock`,
which uses a different format and retains the proof requirements below.
Definition installation does not rewire any caller or perform live recovery.

For prevention during new work, see
[nested cancellation and failed-launch finalization](stranded-validation-leases-handoff.md).
That repair supplies no proof or new recovery authority for old unfinished leases.

## Supported boundary

**Current owner policy:** A lease written in a previous boot, whose recorded
owner and worker PIDs are absent, is proven quiescent. No process survives a boot;
no termination proof or fence is required. Use the existing
[`--owner-recover` route](owner-authorized-lock-recovery.md), which quarantines
the lease, complete workers directory and inhibition file into
`.local/lock-recovery/<timestamp>/` with `recovery.json`.
`validationPass` remains false. Same-boot leases retain all existing rules.
The supported resources are `validation`, plus `shared-test-results` and
`codegen` for prior-boot quarantine only; the latter two never request
same-boot supervisor stops.
Corrupt leases and present or unreadable recorded PIDs do not qualify.

This is owner-directed runner maintenance, not a task admission, tier PASS or
permission to stop another run. The operation supports exact local leases
with original complete-workload reaping evidence, including interrupted
terminal-state publication. Prior-boot recovery uses the owner route above,
not this ordinary proof verifier.

### Completion handoff is separate from a stale lease

The durable completion handoff described in
[local task admission](task-admission.md#supported-operations) is not a serial
validation lease and must not be changed or recovered with `--recover`. It
persists through `pending`, `claimed` and `finished` states: only the bound tier
can claim it, and wrong-tier or duplicate starts reject without ad-hoc fallback.
A killed claimant remains recorded without a result; the next supported
completion request records `INTERRUPTED` and archives that handoff before
creating another. This is not a pass or lease-recovery proof. Preserve handoff
records and let the supported completion flow reconcile them; never remove or
rename them by hand.

The existing host exposes Linux boot identity, process start ticks, PID/mount
namespaces, private retained worker records and a kernel-backed `flock` guard.
It does **not** expose an authenticated continuity chain linking an old boot
to this execution environment. A restored record and a copied record cannot be
distinguished by their bytes, path, age, machine ID or boot mismatch. Namespace
inode numbers also are not a cross-boot identity. The ordinary proof verifier
still blocks prior-boot, legacy, copied-namespace and unknown-origin records
without authentic original reaping. That ordinary-verifier limitation does not
override the owner's explicit prior-boot quarantine rule above.
No new workspace-attestation framework is installed. Task #2335 separately
investigates host-attested recovery; its existence is not a capability or permission.

Allowed recovery requires the original supervisor's authentic current-boot
`reaped` publication (ECHILD), matching current PID and mount namespaces, the exact
lease path/token/owner/worker incarnations, and termination of both recorded
owner and supervisor. Kernel-confirmed subreaper finalization supplies the
non-overlap evidence for cooperative local descendants. Missing PIDs, stale
heartbeats, elapsed time and boot mismatch never supply it. An unfinished worker
without that original reaping evidence remains unknown in the same boot.
Previous-boot leases meeting the owner's absent-PID rule instead qualify for
the supported quarantine route without reaping evidence.

The matching `finished` state may be absent or still in an earlier valid phase
if its publication was interrupted. Existing state must match the original
reaping identity; malformed/conflicting state is rejected. Registered nested
workers must retain matching original finished/reaped evidence and have ended.
Recovery does not create or alter any original state or reaping record.
Ordinary acquisition still requires the original complete finished/reaped pair;
this exception is explicit recovery only.

This is local exclusion only. Remote/shared-resource ownership cannot be
cleared with this operation: reconcile those resources through their own
supported coordination route first. A local process inventory cannot establish
remote quiescence. Do not use this command when potentially conflicting shared
work remains unresolved. The command does not authenticate native authorization;
the Agent/operator must have an applicable exact-scope owner instruction.
The request's authorization text records that instruction; it cannot create one.

## Actual command and input

After refreshing the target's evidence **in the affected execution environment**,
prepare a private regular JSON request (mode `0600`) with these fields:

```json
{
  "version": 1,
  "leaseFile": "/absolute/canonical/path/.local/serial-validation.lock",
  "resource": "validation",
  "token": "exact-token-from-line-5",
  "leaseSha256": "sha256-of-the-entire-exact-lease-file",
  "reason": "Specific reason this obsolete exclusion needs recovery",
  "authorization": "Reference and scope of the applicable owner instruction"
}
```

`leaseSha256` must contain exactly 64 lowercase hex characters. The full lease
hash binds owner PID, acquisition time, priority, start ticks, token, worker
identity and proof path, not merely the resource name. Do not copy a request,
lease or worker record from another workspace. The example values are not
usable evidence or authorization.

Run the supported entrypoint:

```sh
SERIAL_LOCK_FILE=/absolute/canonical/path/.local/serial-validation.lock \
  node scripts/serial-lock.mjs --resource validation --recover /private/request.json
```

The operation uses the same persistent `<lease>.guard` as acquisition, release,
attachment and heartbeat. It is nonblocking: a busy guard or any uncertainty
returns nonzero, not a force unlock. It does not enter the waiter queue, execute
a validation command, honor inherited reentry, or signal any process. Do not
invoke the critical helper directly.

**Owner versus waiter:** lease lines 1/4 identify its owner incarnation; lines
6/7 identify the registered supervisor. A queue record or workflow called
`test-fast` may be a waiter, not the owner. Cancelling a waiter does not release
the owner's lease. Recovery does not cancel either of them.

**Lease versus guard:** the lease contains the protected ownership identity.
The guard is the persistent coordination inode, often zero bytes even when
unowned. Its presence does not mean a run is alive. Never unlink the `.guard`
file; doing so can split coordination into two inodes.

## Evidence and interruption semantics

Under that guard the helper re-reads and hashes the exact lease, validates
private evidence and current namespace/boot/process identity, and preserves:

- The original lease bytes.
- Every file and directory in the retained worker tree, including partial
  publications, the dispatch barrier and nested evidence; unreadable,
  incompatible or oversized evidence blocks recovery.
- The exact request, reason and authorization reference.

It writes and syncs a separate immutable record at
`<lease>.recoveries/<lease-sha256>.json`, then syncs the directory before the
final lease comparison/unlink. Original worker files stay in place. Partial or
conflicting recovery records block rather than being overwritten. An identical
intent can be retried only after all safety checks pass again.
After release, an identical request with the exact archived intent and absent
target returns an idempotent acknowledgment. A replacement lease always blocks,
even if an older recovery archive exists. This acknowledgment is not new
termination evidence.

Records and replies explicitly set `validationPass: false`. The record identifies
the original ECHILD evidence and distinguishes complete original finalization
from interrupted terminal-state publication. A recovered incomplete run is not
a validation PASS, completion record, resumable successful step or fabricated
original-supervisor finalization. Original validation-attempt eligibility and
full-tier obligations remain unchanged.

See [same-boot maintenance delivery](same-boot-recovery-maintenance.md) for the
current incident, isolated regression evidence and remaining limitations.

The record is explicitly a **release intent, not validation success**. Only the
successful command receipt (`operation: recovered`, exact token/hash and record
path) confirms this invocation completed. A missing lease returns non-success;
an interrupted command may already have released verified obsolete exclusion.
Preserve and inspect that uncertain outcome before retrying. Post-unlink host
failure may prevent receipt delivery; do not infer
failure means the lease still exists. This is the same filesystem durability
boundary as normal guarded release, not a transaction across a failed host.
Before unlink, failed/uncertain evidence writes always retain exclusion.
A caught post-unlink directory-sync error restores the exact original exclusion
under the guard and reports non-success; catastrophic host/storage failure can
still prevent completing that restoration and requires actual outcome inspection.

Concurrent/repeated calls cannot remove a replacement lease. Recovery never
writes `reaped.json`, changes a worker result to zero, edits an admission, resets
identities or erases failures. Normal locking/finalization remains unchanged.

## When blocked

Keep the lease, guard, worker proof, recovery intent and failed run results.
Do not substitute another lock path, force-delete the lease, manufacture
finalization, copy runtime records or dispatch a tier around the exclusion.
Find authentic matching finalization if it exists, or obtain an actually
supported host containment/continuity capability for the exact uncertain owner.
If the host cannot establish that boundary, dependent execution stays blocked.
Ask only for a genuinely uncovered recovery/control decision, not original receipts.

## Task #2332 delivery and next actions

Task #2332 owns Safe Resume and Targeted Retry and still requires normal supported
amendment/admission plus `test-standard`. This maintenance delivers no completion
evidence for it and does not expand its scope to manual recovery.

The documented platform delivery route is to finish this isolated task, review
its changes, and **Apply changes to main version**. Existing task environments
are isolated copies; applying to main does not establish propagation into #2332.
Sources: [Task system](https://docs.replit.com/core-concepts/agent/task-system),
[Task lifecycle](https://docs.replit.com/features/agent/task-lifecycle).
No supported in-place main-to-running-task refresh was identified. Do not invent
an “Update from main” control, manually merge its work, copy ledgers, relocate it
or discard its task-local changes. If #2332 has no supported update route that
preserves those changes, stop and ask for the smallest supported delivery decision.

Before any use there:

1. Preserve #2332's local work and admission/history. Obtain its own current
   source readiness and supported delivery/control evidence in that environment.
2. Refresh the exact lease bytes/hash, token, owner/worker start ticks,
   boot/namespaces, retained proof, current process evidence and shared-resource
   ownership. No observation here establishes safety there.
3. Verify this operation and all its dependencies were delivered there. Confirm
   its exact current target still meets these prerequisites and that the existing
   exact-scope recovery authorization still matches. Otherwise stop; do not
   broaden that authorization by assumption.
4. Identify the exact waiting `test-fast` invocation and its real supported
   control route. Cancel only that invocation through that route with applicable
   authorization. No target/control evidence is available here, so nothing was
   cancelled. If unavailable, request only that uncovered control decision.
5. Attempt recovery only if allowed. A previous-boot lease with both recorded
   PIDs absent qualifies for the owner's quarantine route above; same-boot or
   corrupt ownership retains its existing requirements. After any recovery, reconcile history
   and continue #2332 through its amendment/admission route and required single
   `test-standard` workload. Recovery is neither admission nor a passing attempt.

## Rollback

Reverting source disables the new operator entrypoint; it cannot reconstruct a
released lease or prove an interrupted worker finished. Preserve all `.workers`,
`.recoveries`, guard inodes, admissions and run history. Do not roll back runtime
directories or recreate an old lease over a successor. Older normal readers
ignore the additional namespace fields; no ledger migration is required.

## Maintenance requirement map

| Requirement | Delivered evidence / limit |
|---|---|
| R1 exact identity, provenance and non-overlap | `lease-recovery.mjs` verifies full lease hash/token, private current-boot finalization and kernel namespaces plus owner/supervisor termination. Prior-boot ownership satisfying the owner's absent-PID rule uses `serial-lock-owner-recovery.mjs` quarantine instead; other unknown ownership remains blocked. |
| R2 guarded preservation and safe retries | Same flock guard; immutable synced lease/worker snapshots precede exact re-read/unlink; no proof fabrication or replacement unlink. |
| R3 recurrence coverage | `test-port-authority.mjs` calls `lease-recovery-fixtures.mjs`: real owned finalization, concurrent/repeated recovery, successor locking, replacement token, prior boot, copied namespace, missing/legacy/unreadable proof, live owner/worker, input and evidence-write failure denials. |
| R4 downstream coordination | Above #2332 checklist identifies delivery/control limits, preserves local work and leaves admission/standard ownership there. No actual recovery/cancellation performed. |
| R5 packaging and checks | Distributed helper and fixture dependency inventories updated. The source delivery handoff records exact serialized maintenance commands/results separately; no bound-tier PASS is claimed. |

Separate verification was not selected. Live host recovery activation and actual
restart/cross-environment continuity are not claimed from disposable fixtures.
