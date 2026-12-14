# Owner-authorized validation lock recovery

## Current policy and supported mechanisms

This owner-directed maintenance does not allocate an admission identity, bind a
tier, change a seal, authenticate native approval, or complete application work.
Separate independent verification was not selected. This is a material
concurrency/lifecycle, reliability and evidence-integrity change.

Authorization and safety are separate decisions. An owner may request recovery
of an exact validation lease regardless of age, stated reason, missing original
receipts, missing worker records, or environment mismatch. None of those facts
proves that the former workload has stopped in the same boot.

**Owner policy change — 2026-11-27:** A lease written in a previous boot, whose
recorded owner and worker PIDs are absent, is proven quiescent. No process
survives a boot. No termination proof or resource fence is required for this
case. The existing guarded owner route validates the lease/worker identity,
checks both numeric PIDs are absent, and quarantines the lease, whole workers
directory and inhibition file in `.local/lock-recovery/<timestamp>/` with
`recovery.json`. Corrupt leases block. Same-boot rules remain unchanged.
This supersedes earlier prior-boot capability-denial guidance, not the
historical outcomes recorded below.

**Shared package-results lease — 2026-11-27 (owner-approved):** the same
command accepts `--resource shared-test-results` against the canonical
`.local/serial-shared-test-results.lock` for the prior-boot quarantine route
only. A same-boot, live-PID or corrupt shared lease is refused before any
request, inhibition or quarantine is published; there is no same-boot
supervisor-stop route for that resource. Quarantine change detection binds to
the lease's own bounded proof tree plus the exact sibling listing, because the
workers directory retains every earlier lease's finished proofs; all siblings
still move unchanged into the private quarantine. Worker state written before
the finished phase omits `reaped` (the real `owned-worker.py` shape); the
prior-boot route accepts that omission or `false`, and requires `true` only for
`finished`.

**Code-generation lease — 2026-11-29 (owner-approved):** the same prior-boot-only
route also accepts `--resource codegen` against the canonical
`.local/serial-codegen.lock`. It uses the identical identity, absent-PID,
evidence-preservation and guarded quarantine checks described above. It does
not enable same-boot recovery or supervisor-stop requests for codegen, change
task admission, or turn an interrupted run into validation success.

**Automatic earlier-session recovery — 2026-12-05 (owner-approved):** ordinary
queued acquisition (`serial-lock.mjs --resource <validation|shared-test-results|codegen> -- <cmd>`)
now applies the prior-boot quarantine itself; no `--owner-recover` command or
approval is needed. It qualifies only the canonical lease when the recorded
worker state passes the same identity checks and either (a) its boot id differs
from the current boot, or (b) its PID/mount namespaces are foreign (a copied
task workspace) and the lease heartbeat is stale. Recorded owner and worker
PIDs must be absent, or present with a different start tick (a reused number,
not the holder). The lease, workers directory and an automatic inhibition move
to `.local/lock-recovery/<timestamp>/` with `recovery.json`
(`operation: "automatic-foreign-session-quarantine"`, `validationPass: false`),
and the waiter logs an `AUTO-CLEARED old <resource> lock` line before acquiring.
Current-session leases keep every earlier rule: a live holder is never taken
over and same-session stale recovery is unchanged. Automatic claims publish
`recovery.json` before the inhibition moves. An interrupted automatic claim is
reconciled only by the next queued acquisition of the same lease: moved
workers/lease evidence is restored and re-checked, or a complete receipt is
finalized by moving the inhibition;
inherited reentry and other mutators stay excluded. Evidence pruning is left to
the existing retention task.

For same-boot leases, the supported safety mechanism is the original enrolled Linux subreaper's
complete current-environment ECHILD proof, including every registered nested
publisher. Existing original receipts may be consumed. Alternatively, a still
available original supervisor can consume an incarnation-bound cooperative stop
request and produce new proof: historical receipts are not required at request
time. An absent final state is supported when authentic original reaping and
complete nested finalization remain available. Original receipts are never
fabricated, repaired, or supplied by the owner.

For same-boot cases without original proof, no supported retrospective host termination attester or effective resource fence
was identified in the inspected interface. There is deliberately no JSON
`safe:true`, configurable provider path, fixture fallback, broad process kill,
local marker presented as fencing, or retrospective cgroup inference. Remote or
unenrolled work has no equivalent safety mechanism here. Such a request is
`capability-denied`, not unauthorized. Adding a genuine host mechanism would
require verifying its exact enrollment and access boundary before integration.

### Fencing assessment

The validation command inventory includes shared worktree/generated outputs,
local processes and ports, test-database activity, and potentially externally
accessed services. No common resource-enforced incarnation check was found:

| Access class | Why an inhibition file is insufficient |
|---|---|
| Files and generated outputs | An existing same-UID descendant can retain write access and open descriptors; these writers do not validate a revocable lease token on every write. |
| Processes and ports | A local JSON claim cannot revoke an already running process or its listening sockets. A process-group snapshot excludes detached descendants. |
| Database connections | No per-validation-incarnation database role or independently enrolled revocation boundary was identified. Revoking a local marker cannot revoke existing database sessions. No live database was inspected or modified. |
| External/provider work | No complete remote-job enrollment and generation-bound cancellation/terminal acknowledgement was identified. Local ECHILD cannot attest remote termination. |
| Host containment | Current namespace/cgroup observations do not establish where same-boot historical work was enrolled or whether it could migrate out; empty/recreated groups are not terminal proof. Previous-boot quarantine uses the explicit owner-policy exception above. |

Thus existing original-supervisor proof retains its cooperative local scope;
known or unresolved remote/shared ownership must be reconciled separately.
No filesystem-permission experiment, credential revocation, service shutdown,
new host integration or fixture provider was installed as a live fence.

The refreshed official task-lifecycle search identified an isolated-task **Stop**
UI, but describes interruption of the Agent turn and possible further cleanup
for persistent or signal-resistant services. It does not expose a
generation-bound complete-workload terminal receipt for this historical lease.
No Stop action was taken, and changing a native task state would not establish
that receipt. See the [task lifecycle](https://docs.replit.com/features/agent/task-lifecycle)
and [task system](https://docs.replit.com/core-concepts/agent/task-system).

## Command and transitions

From the affected workspace root, outside inherited lock context:

```sh
node scripts/serial-lock.mjs --owner-recover --resource validation \
  --lease-sha256 "$EXACT_CURRENT_LEASE_SHA256" \
  --task-reference "$TASK_REFERENCE" \
  --reason "$OWNER_REASON" \
  --environment-evidence "$OBSERVED_SCOPE_AND_OWNER_INSTRUCTION"
```

Supported resources are `validation`, `shared-test-results`, and `codegen`;
the latter two support prior-boot quarantine only.

The instruction is supplied by the actual owner; text records it, not a new
approval registry. Optional legacy review assertions are `--token-sha256`,
`--state-sha256` (or `absent`), owner/worker PID/start-tick pairs,
`--worker-state-path`, and `--recorded-boot-id`. A different boot together with
absent recorded owner/worker PIDs proves quiescence under the owner policy.
A changed asserted incarnation must be re-inspected,
not silently retargeted. No alternate live lock path is accepted by this command.

Every short transition uses the same persistent kernel guard as normal locking:

1. Compare the complete lease SHA-256 and any supplied exact review assertions.
   Preserve the request, authorization/reason, original lease bytes and bounded
   original worker tree privately and immutably.
2. Publish and sync `<lease>.owner-recovery`, binding the exact lease hash and
   recovery directory. Unknown, partial and unreadable inhibition denies all
   competing mutation. Acquisition, stale reclaim, attach, normal release,
   ordinary recovery and both outer and inherited dispatch honor it. The actual
   go-barrier publication shares the guard; checking only before spawn is unsafe.
3. Ask the existing safety verifier for complete termination. On uncertainty,
   record the failed safety decision. If enrollment and environment match, write
   an exact-identity `.owner-stop` request for the original supervisor. Never
   signal a numeric PID based on presence/absence.
   **Prior-boot exception:** before requesting same-boot termination, validate
   the recorded worker's different boot and absent owner/worker PIDs. Preserve
   exact evidence checks and leave waiters unchanged, then rename the entire workers directory,
   lease and inhibition into a private timestamped quarantine under the same
   kernel guard. Publish `recovery.json` with `validationPass:false`. Caught
   failures restore moved originals; retries reconcile the retained receipt.
   No reaping record or fence is created or required.
4. Release the short guard while that supervisor performs bounded cleanup with
   its existing deadlines. The CLI makes at most 20 guarded observations, with
   one-second intervals; each helper has its existing finite owned containment.
   Pending cleanup exits nonzero when that finite observation ends. A retry
   reconciles the same durable claim; it never resets workload budgets.
5. For same-boot recovery, recheck exact lease bytes and all original/nested proof through `recoverLease`.
   Only its guarded durable safety-intent publication and exact unlink can
   retire the lease. Sync a separate completion record before removing inhibition.
   Caught directory-sync failure attempts restoration under the guard. Catastrophic
   filesystem/host loss still requires outcome inspection, as with normal release.

The inhibition is not resource fencing: it stops participating **new dispatch**,
but existing work can continue until its original supervisor stops and reaps it.
It cannot itself authorize release. Queued successors remain excluded without
requiring unrelated queue deletion.

Private records live at
`<lease>.recoveries/owner-v2-<lease-sha256>/`: immutable `request.json`,
`safety-request.json`, numbered transition/action/failure records, and, only
after safe release, `released.json`. The ordinary safety archive remains at
`<lease>.recoveries/<lease-sha256>.json`. Partial candidates remain private.
Same-boot request and safety records remain bounded to 64 KiB; evidence is no
longer embedded in them. `recovery-evidence-v1` references bind a SHA-256 of a
separate private JSON archive containing every original file byte (base64) and
directory, including empty directories and partial publications. Request archives
live in `owner-v2-<hash>/evidence/`; safety archives in `<hash>.evidence/`.
Their filenames are their exact content hashes. New compact safety intents use
record version 2 so an older reader fails closed rather than ignoring referenced
archives. Version 1 inline receipts remain supported. Original proof stays untouched.
The receipt digest is change detection and archival identity, never cleanup proof.

The same-boot envelope reuses the existing large prior-boot traversal capacity:
4,096 entries and 4 MiB of original bytes, with 64 KiB per source file and directory
depth 16 (files inside that deepest directory remain supported). Path metadata has a separate aggregate 256-KiB bound; serialized storage has
a 6-MiB per-snapshot bound (base64 plus bounded metadata). Each assessment shares
one aggregate entry/byte/path budget across current and nested trees, counting
overlapping nested snapshots again, and a two-second monotonic deadline. A
fresh identical bounded assessment runs before unlink. The existing finite
owned helper supplies the outer execution/cleanup bound, including kernel I/O.
No helper or tier budget changed. Directory iteration and file reads are
incremental/size-bounded; symlinks, hardlinks, foreign ownership and unsafe modes
deny. Missing or changed original/nested termination proof still denies.

Archives are synced before compact intent publication. Immutable pending writes
are retained on failure; an identical complete pending write may be resynced and
renamed on retry, but conflicting/partial bytes are never overwritten. Absent-target
retry revalidates referenced archive bytes, not just the compact receipt. Storage
per assessment is at most 8 MiB across committed snapshots (4 MiB of source bytes
expanded to base64, at most sixfold escaping of 256 KiB of paths, and bounded
entry framing), plus same-sized pending candidates; each snapshot is additionally
capped at 6 MiB. Changed rechecks can retain another bounded set. No automatic retention
or erasure is added; repeated failures may require owner inspection of accumulated
private evidence. Events remain limited to 128 distinct events per claim;
identical retries re-sync rather than duplicating events. Every exhausted bound
retains exclusion.

Durability is established by syncing the complete captured archive, rather than
flushing thousands of original partial files individually. Stable no-follow
source reads and a fresh full pre-release capture still detect changes. The
original supervisor's proof requirements are unaffected.

Prior-boot quarantine keeps its existing inline/fingerprint fallback, bounds and
whole-directory move policy unchanged. Historical inline safety and owner records
remain readable and are not rewritten.
An operator must inspect rather than erase uncertain evidence.

### Large prior-boot proof trees

A normal standard run can retain more than 128 proof entries for its completed
steps. For an already validated **previous-boot** lease only, an inline snapshot
that exceeds its entry/byte capacity falls back to a compact
`sha256-tree-v1` commitment. Its independent finite limits are 4,096 total
file/directory entries, 4 MiB aggregate file content, depth 16 and the existing
64 KiB per-file/private-owner/no-follow/single-link rules.

The sorted, type-tagged hash includes every relative directory/file name and
every file's content hash; its record also stores entry and content-byte counts.
It is change detection, not a replacement safety proof. Original files are
preserved byte-for-byte by moving the whole workers directory into private
quarantine. The immediate pre-move recheck uses the same bounded fingerprint
and the exact sibling listing. A changed, unsafe or oversized tree retains
exclusion; no evidence is dropped to fit a limit.

Small inline records and all historical receipts remain readable unchanged.
Same-boot recovery uses the separately bounded archival mechanism above and
still requires original-supervisor proof; a prior-boot fingerprint cannot
enable same-boot release.
The existing owner-recovery maintenance selection covers a 240-file tree over
both old bounds, byte-for-byte quarantine and retry, old-inline negative control,
content mutation between checks, finite entry/byte denial, and unsafe
symlink/permissions denial. These are maintenance checks, not an application
standard-tier result.

An interrupted same-boot release can be reconciled while the target remains absent only
using the exact original safety archive. Prior-boot quarantine retries use their
separate quarantine receipt. A replacement always denies the old
request. Historical owner-v1 records reporting `workerCleanupConfirmed:false`
are preserved and not relabeled. A newly executed prior-boot quarantine records
its own policy-based proof separately. An authorization conflict fails without
changing the first claim.

All outcomes say `validationPass:false`. Only a successful safe release says
`workerCleanupConfirmed:true`. A recovered interrupted run remains failed or
incomplete. Recovery does not write admissions, completion contexts, task seals,
tier bindings, baseline records or validation-attempt results.

## Historical proof retention

Every finished lease leaves `<lease>.workers/<sha256(token)>/`. Without a limit
these directories grow indefinitely (the shared package-results lease once held
about 5,579 files, 18 MB) and slow recovery and lock tooling. After a guarded
release or a guarded stale reclaim, still holding the same kernel guard and after
the lease is gone, `scripts/lib/proof-retention.mjs` prunes historical proof
directories. It deletes a directory only when every condition holds:

- owner recovery is not present for the lease, and the directory is not the
  lease that just ended, any current lease in the lock directory, or any nested
  enrollment reachable from a current lease (including sibling resources);
- no retained validation attempt references the directory as owner or step proof;
  attempts are read from the canonical workspace `.local/validation-attempts`
  (and beside the lease), even when the lease lives in a custom directory;
- it lies outside the newest 32 proof directories and every entry is at least
  24 hours old;
- the original supervisor published `state.json` as `finished` with an identical
  `reaped.json`, the bound lease file and token match the directory, and the
  recorded worker and owner incarnations are gone (same boot) or belong to an
  earlier boot;
- every nested enrollment is complete, stays inside the same proof tree and is
  itself finalized; the tree has no `.tmp`/`.pending` partial publications,
  symlinks, foreign-owned or group/world-writable entries and stays bounded.

Anything else — running, cleaning or uncertain phases, missing or mismatched
reaping evidence, live or unreadable processes, partial publications,
out-of-tree nested evidence — is preserved unchanged. If the reference set
cannot be read (for example an unreadable attempt record or an in-flight nested
enrollment), the whole pass is skipped. Each pass prunes at most 32 directories:
selected directories are renamed into `<lease>.workers.pruning/` and then
removed, so an interrupted pass is completed by the next guarded pass. A pass
that examined candidates writes a private `<lease>.retention.json` summary.
Retention never changes a release or reclaim outcome. Owner-recovery quarantine
still moves the whole remaining workers directory unchanged.
`scripts/test/proof-retention-fixtures.mjs`, run by the port-authority suite,
covers the retention window, every preservation class and the real guarded
release path.

## Requirement-to-delivery map

| Requirement | Owning assertion / boundary | Disposition |
|---|---|---|
| R1 authorization independent of old receipts/environment | `owner-recovery-fixtures.mjs`: foreign/missing state records accept a durable owner request and specifically deny missing safety capability; real original supervisor produces new proof; absent final state safely recovers from original ECHILD | Implemented for original-supervisor mechanism; no retrospective host mechanism claimed |
| R2 no premature successor or surviving writes | Real detached private writer observed before stop; paused live owner keeps exclusion even after supervisor ends; actual guarded successor remains denied; only complete termination permits normal successor; writer bytes remain unchanged afterward | Isolated runtime coverage; not proof of historical workload containment |
| R3 exact incarnation, durable claims and failure | Owning fixtures exercise concurrent claims, changed lease, damaged storage and interrupted inhibition; existing same-boot fixtures exercise release interruption, original-proof publication faults, replacement and nested cleanup | Supported-route matrix covered; host-provider revocation/fence acceptance unavailable without a provider |
| R4 no validation/admission mutation | Owner fixtures require false validation success, nonzero interrupted holder, no admission creation, exact original snapshots; existing admission suites retain wrong-tier/seal/history guards | Maintenance and operational status must remain separate |

`task-admission.test.mjs` additionally makes an actual missing-publisher owner
request in its disposable admitted workspace. It requires capability denial,
byte-identical admissions/claims/seals/history/completion context, retained
resource exclusion, and continued valid read-only bound selection with wrong-tier
rejection. It never creates a live maintenance identity.

`validation-runtime-contract.test.mjs` retains its real harness assertions and
checks that competing guarded transitions honor inhibition and that both dispatch
routes enter the guard. Its result-envelope fixture now stubs database invocation
registration alongside its already-stubbed Jest/cleanup children, asserts that
the private registration was used, and rejects unexpected database queries.
This is fixture isolation, not a replacement database authority in the app.

## Prior-boot policy maintenance results — 2026-11-27

This owner-directed change implements only prior-boot quarantine. The original
same-boot recovery path, tiers, budgets, application code, admissions and seals
remain unchanged. No live recovery was performed. The unadmitted local draft
`owner-authorized-validation-recovery.md` was cancelled as superseded; its
matching native task was already merged and was not changed.

| Recurrence | Owning regression in `scripts/test-port-authority.mjs` |
|---|---|
| A previous-boot lease with absent owner/worker PIDs remains stranded | Quarantine case covers running and three cleaning outcomes without reaping proof; verifies exact archived lease/worker bytes, moved inhibition, false validation success, unchanged waiters, idempotent retry and a normal successor |
| A same-boot live owner is retired | Same-boot/live-owner matrix explicitly rejects an exact live same-boot owner and retains original lease and worker bytes |
| A corrupt lease is treated as proven quiescent | Corrupt prior-boot lease case retains corrupt original bytes and worker evidence without creating a quarantine |

Maintenance checks, not an ordinary task-tier PASS:

- Broad lock/recovery suite: **112 passed, 0 failed**, exit 0, including the
  existing isolated same-boot sequence. This run began before the final
  waiter-preservation refinement; unaffected results remain applicable.
- Final owner-recovery selection (`--owner-recovery-only`): **7 passed,
  0 failed**, exit 0, covering the delivered quarantine path and all owner-route
  cases after that refinement. This is a maintenance-only filtered invocation,
  not a substitute for a task's bound tier; default suite membership is unchanged.
- An additional runtime-contract check reached its **180-second maintenance
  deadline**, exit **124**. It is **INCOMPLETE**, not a PASS. No registered
  execution/cleanup budget was changed or extended to obtain a passing result.
- Earlier focused-selector setup and its subsequent passing runs are retained;
  the final seven-case result includes concurrency coverage.
- JavaScript syntax, whitespace and the existing distribution publisher's
  **96 required entries** were verified. Source-only delivery does not establish
  live recovery acceptance or propagation to other task environments.

Raw evidence is under ignored `generated-artifacts/prior-boot-quarantine/`:
`port-authority.log`, `owner-recovery-final-3.log` and `runtime-contract.log`.
Same-boot original-proof requirements remain in force. No validation result
from an interrupted workload was promoted to PASS.

## Historical maintenance delivery before the prior-boot policy change

The findings and outcomes below describe the earlier proof-only policy.
Their prior-boot blocking advice is superseded by the owner policy above.

### Implementation and bounded maintenance results

The source-only checks ran with a scrubbed environment and finite owned
supervision, outside live admission. Their results are **maintenance results,
not `test-standard` PASS**. No validation tier, workload budget, contract pin,
historical seal or admission mapping was changed.

| Check | Terminal result |
|---|---|
| `scripts/test-port-authority.mjs` | **111 passed, 0 failed**, exit 0 |
| `scripts/test/validation-runtime-contract.test.mjs` | Exit 0, including private result-envelope/database-registration isolation |
| `scripts/test/failure-gate-contract.test.mjs` | **72 checks passed**, exit 0; includes actual recovery/admission separation |
| Exact-source same-boot runtime sequence, first | **33 cases passed** through the owning port suite's isolated child; 14 copied files match delivered runtime/test source |
| Exact-source same-boot runtime sequence, second | **33 cases passed** through the next owning-suite invocation, without manual cleanup; the same 14 source hashes match |
| JavaScript/Python syntax and whitespace | Passed |

The first of those two isolated sequences was inside an earlier **110/1**
parent-suite result: its separate registration-failure injection still matched
the old `attach` operation rather than production's atomic `attach-dispatch`.
That hook was corrected; the final parent suite passed **111/0**. The isolated
runtime sequence itself passed in both runs, serially, without manual cleanup.
This does not relabel the earlier parent failure as PASS.

Earlier bounded runs also exposed a real dispatch-start freshness regression,
a PID-file/attachment readiness race, and the result-envelope fixture's attempt
to use actual database invocation registration. Those were corrected, rather
than ignored or assigned pre-existing provenance. An initial 240-second outer
maintenance envelope and an initial 120-second gate envelope were insufficient;
later owning-suite invocations used a finite 600-second outer supervisor.
The isolated runtime fixture retains its existing 180-second supervisor, and
no registered tier budget was changed. The baseline catalog remained version 1
with no records; no ignores were added. Failed logs remain private.

The gate suite started with 85 distributed entries. The final support inventory
was then extended to 88 to include the modified port-suite caller and its owned
fixture helpers. The supported publisher's final verification checks those
88 entries and the added inventory assertions separately; this is not a claim
that the earlier 72-check run started with the later inventory.

Private results, source hashes and retained earlier failures are under
`.local/retained-owner-recovery-maintenance/`. The two matching isolated trees
are `same-boot-isolated-PBG8mw` and `same-boot-isolated-tAEGFz` under
`.local/retained-worker-fixtures/`. These are private fixtures, not installed host
authority. The report records their relationship to the two parent results.

### Real-environment acceptance

The fixture establishes the supported **original enrolled supervisor** mechanism
on this kernel with real bounded detached private processes, guarded release,
and normal successor dispatch. It does not establish retrospective containment
or fencing for a workload in another execution environment.

No participating historical-host termination attester, effective resource
fence, or complete remote enrollment was available. Positive historical-host
termination/fencing acceptance and provider revocation cases therefore could
not run. Neither fixture success nor an owner statement is substituted for that
missing safety capability. No production, database, unrelated service, editor,
supervisor shutdown or host restart was performed.

### Layout task recovery and admission

Read-only reconciliation found the planning lease hash unchanged in this
maintenance fork, with original worker evidence unchanged. The layout task
**#2397, Keep Web Layout Viewport-Sized**, was observed Active and awaiting input.
Its actual executor was not accessible or established as this fork. A copied
lease is not authority to target another incarnation.

Accordingly, **operational recovery was not attempted** against this fork's copy
or an inaccessible executor. No complete former-workload termination or effective
fence was established, so no live lease was released. The missing capability is
exact-workload safety evidence in the actual blocking execution environment,
not owner authorization or owner-supplied historical receipts.

The success condition for retrying layout admission was not met: no provision,
amendment, read-only admission retry or resume was performed for #2397; its
identity/seal/standard-tier obligations and feature acceptance remain untouched.
No supported control for resuming that inaccessible executor was exposed to this
maintenance task. The already-existing layout assignment owns that continuation;
it must remain paused until its actual executor and safe recovery can be
reconciled. Recovery has not completed the layout feature.

The owning `test-port-authority.mjs` suite invokes the exact-source
`same-boot-recovery.test.mjs` isolation route, which includes the owner fixtures.
The distributed package includes all transitive sources. No tier workload or
budget changed. `test-standard` remains the intended ordinary tier, not a binding
for this maintenance; private maintenance results are not ordinary tier PASS.

## Delivery observations

Results and operational acceptance are reported separately in the maintenance
delivery, including unavailable host/executor access. Two consecutive isolated
runtime sequences demonstrate only the copied source boundary. They are not two
participating-host acceptance sequences, do not prove propagation into another
task environment, and cannot prove retrospective termination of the retained lease.

The previous host investigation remains historical evidence, not permanent proof
of capability absence. A fresh bounded documentation search identified no
supported exact-workload termination attester. Read-only probes again observed
a different boot/PID namespace for the retained lease, absent original reaping,
no visible numeric owner/worker PIDs, no accessible system manager, and no writable
root `cgroup.kill`. None was promoted to cleanup evidence.

The layout task must remain idle until its actual executor and blocking lease
are reconciled. Missing admission claims in this fork say nothing about inaccessible
claims elsewhere. No provision/reuse, application dispatch or task resume may be
inferred from fixture success. On a safe recovery, normal supported admission
and the unchanged standard-tier/layout acceptance obligations still apply.

## Bounded-evidence maintenance delivery (2026-11-29)

This owner-directed gate maintenance is **not a task-tier PASS**. It created no
live Gate identity, reservation, seal, binding or ledger record. Independent
verification was not selected. The version-1 baseline catalog had zero records;
no failures were ignored, no tier membership/budget changed, and prior-boot
quarantine policy remains distinct and unchanged.

Canonical contract fingerprints used for this maintenance:

- Failure Gate: `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d`.
- Regression Guard: `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.

### Diagnosis and delivered boundaries

The historical reported overflow in the actual map-validation executor could
not be confirmed from this fork. The two owning limits were independently
reproduced with disposable original-supervisor proof: the old 128-entry /
40,000-byte inline tree and the separate 65,536-byte serialized safety record.
For example, the first successful large direct fixture retained **144 entries,
72,684 original bytes, 100,573 archive bytes**. Its nested fixture's individual
trees fit the old per-tree byte bound, but their combined inline representation
was **78,368 bytes**. Its compact safety record was **3,596 bytes**.
The live-owner request retained **143 entries / 72,156 original bytes** before
cleanup; its corresponding supported CLI release retained **145 / 73,063**. These are
private fixture measurements, not measurements of the unavailable reported lease.

Both same-boot consumers now retain complete, immutable, content-addressed
archives separately from compact records. The safety record is version 2;
legacy inline version-1 safety records remain readable without being rewritten.
No digest authorizes cleanup. Original current-environment supervisor ECHILD,
exact incarnation, owner/worker termination and all enrolled nested finalization
are still checked before release, with guarded whole-lease and evidence rechecks.
Missing/corrupt archives also deny an absent-lease retry.

The finite processing envelope is **4,096 entries, 4 MiB original bytes,
65,536 bytes per original file, directory depth 16, 256 KiB aggregate path
bytes, 6 MiB per serialized archive and a 2,000 ms assessment deadline**.
Current and nested captures share entry/byte/path/deadline accounting; the
stability recheck receives its own identical bounded assessment. Aggregate
serialized data is bounded by 8 MiB per assessment, including base64 and
worst-case escaped path metadata. The capacities follow the existing compact
prior-boot traversal envelope, not an increase in inline record limits or a
change in prior-boot authority. Original source files are not individually
flushed or rewritten: the complete captured archive is fsynced before intent
publication. Historical candidates can accumulate across attempts; this repair
does not prune them.

An additional disposable negative control demonstrated that two distinct raw
filenames could decode to one JSON key: two originals became one archived file.
Duplicate decoded paths now fail closed rather than overwrite an entry.
The originals and the diagnostic archive were retained. This is not asserted
to be the historical incident's cause.

### Requirement-to-delivery evidence

| Risk | Detecting controls and actual assertions |
|---|---|
| R1: legitimate large evidence cannot be assessed | `lease-recovery-fixtures.mjs` exercises exact entry/byte/depth boundaries and old-limit negative controls; authentic large proof releases only after byte-preserving archive publication. `same-boot-recovery.test.mjs` separately exceeds the combined nested safety-record limit. `owner-recovery-fixtures.mjs` captures a large running request, excludes successors, waits for original cleanup and invokes the public CLI in its canonical disposable workspace. |
| R2: omitted uncertainty, lost originals or missing cleanup | Over-entry/byte/depth/file/path/storage/deadline, symlink, unreadable and duplicate-decoded-path cases deny. The guarded filename-collision case retains the exact lease and both different originals. Missing original reaping and conflicting nested finalization deny; partial/conflicting/unreadable archive candidates are never overwritten or promoted. Original bytes, final fingerprints and archive bytes are compared; prior-boot policy cases still run. |
| R3: changed evidence, interruption, replacement or unsafe retry | Fsync/publication fault injection retains candidates and exclusion. Guarded evidence change and exact/same-token replacement cases deny; valid identical retries use immutable retained data. Missing/changed archives deny absent-lease retries. Real successor-exclusion and nested worker fixtures run without manual cleanup between the consecutive sequences. |

### Commands, snapshots and terminal results

All runtime maintenance commands used
`env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8` and the existing finite
`node scripts/owned-command.mjs 600000 1000` supervisor. The isolated same-boot
route retains its existing internal 180-second owner. No registered application
tier, application workload or automatic resume was launched.

The final runtime/test manifest contains **54 scripts**, with sorted compact
JSON SHA-256
`fa8ecb3f5c4dd39b09c1848ec884466710a67d066a2cbd648c1d6dd3cc26c446`.
Each isolated fixture retains and verifies its copied source manifest.

| Command / observation | Result |
|---|---|
| `node scripts/test-port-authority.mjs`, final runtime | **122 passed, 0 failed**, exit 0, including its 37-case isolated sequence |
| Immediately following `node scripts/test/same-boot-recovery.test.mjs`, same final runtime | **37 cases passed**, exit 0; no intervening manual cleanup |
| `node scripts/test/failure-gate-contract.test.mjs` | 76 checks passed, exit 0 |
| `node scripts/test/validation-runtime-contract.test.mjs` | Exit 0, including real cleanup/attempt and negative observer/publication evidence cases |
| `node scripts/publish-failure-gate.mjs --check` | **99 required entries verified**, exit 0, after the final runtime refresh; the result-only handoff update is refreshed and checked again |

The gate/runtime contracts and two earlier **122/0** full recovery runs used
runtime manifest `9dc0ab71c6fe5ec034341d0ca0f1e312fb499e4a0764763cd08e85e9af181780`.
Only the capture helper's duplicate-path rejection and its owning recovery
fixture changed afterward. Contract APIs, versions, imports, inventories,
permissions and formats did not change in that addition; those passing contract
checks remain applicable to their measured boundaries. The affected capture and
guarded recovery sequence is checked twice against the final runtime above.
The supported publisher checks final source/archive byte parity separately.

The consecutive final isolated trees are `same-boot-isolated-iELL6s` (inside
the owning full suite) and `same-boot-isolated-MdGNyW` (the immediate repeat),
under `.local/retained-worker-fixtures/`. All **16 copied source hashes** in
each match the final 54-script manifest; the final check found no script drift.
The original accessible lease and every original proof-file hash remained
unchanged after both final sequences.

Earlier unsuccessful/incomplete results remain retained, not relabeled:
the development full suite was **119/3** (missing copied dependency, a bounded
assessment failure, and an insufficient nested overflow fixture); two development
isolated runs stopped on synthetic symlink teardown and the public CLI's correct
wrong-working-directory denial. Those fixture/setup issues were corrected
without budget increases. An inline-stdin filename probe produced no workload
marker and is explicitly **incomplete**, not a test PASS; the argument-based
probe then reproduced the omission and confirmed its denial after repair.
No passing retry is evidence of a pre-existing failure.

Private commands, logs, observations, manifests, large-fixture measurements and
the structured report are under
`generated-artifacts/recovery-evidence-bounds/`. Complete failed, uncertain and
successful disposable worker/recovery records remain under
`.local/retained-worker-fixtures/`; none was used as live recovery authority.

### Exact operational target and status

The supplied report named lease SHA-256
`1c6571cc5ae452d4ddab7e076fd3a5b9e780c31fbbe76736916194e00609ea89`
and map-validation task **#2435**. Refreshed accessible evidence instead retained
`e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`,
owner/worker incarnations **163017/262291** and **163070/262443**. Neither
numeric PID was present. Its tree remained **15 entries / 1,997 bytes / maximum
entry depth 5**, with three current/nested state files and no reaping records.
It does not exhaust either old limit.

That copy records boot `ec5727b0-cc56-4b34-9c11-201976b08c39`,
PID namespace `pid:[4026532694]`, mount namespace `mnt:[4026532691]`.
This maintenance environment has boot `d5cee44c-b489-42f0-989b-5341ca698ca3`,
PID namespace `pid:[4026532693]`, mount namespace `mnt:[4026532689]`.
No #2435 association was found in the bounded accessible claim/admission search;
this makes no assertion about inaccessible claims elsewhere.

**Operational recovery: NOT ATTEMPTED.** Exact affected-executor access and
target association were not established. There is therefore **no operational
command, exit code or new private live recovery record** to report. This is not
a safe-denial invocation and not successful recovery. The differently hashed,
now prior-boot-eligible copy was not substituted as a target. All operational
observations retain `validationPass:false` and
`workerCleanupConfirmed:false`; no cleanup was proven for the reported target.

Implementation delivery and disposable release acceptance do not establish
propagation into #2435's executor. Its application files/tests, native status,
admission, completion and executor were not changed or resumed by this work.
The operational continuation requires access to that actual environment,
fresh exact-lease/task reconciliation and the supported owner route outside
inherited lock context. If authentic same-boot cleanup proof is unavailable
there, exclusion must remain. Original receipts, fabricated proof, an alternate
unlock mechanism and automatic application execution are not substitutes.
