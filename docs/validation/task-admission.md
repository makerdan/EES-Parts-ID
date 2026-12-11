# Local task admission

## Scope and cutover

The current owner-selected definition and preserved previous contract are
documented in [package reconciliation](failure-gate-package-reconciliation.md).
That prospective definition update does not migrate existing seals or establish
an application-tier PASS. The older pin descriptions below remain historical.

Owner-authorized maintenance added this route for current unadmitted drafts.
Historical files and structural-only runners remain unchanged in meaning; a
legacy structural PASS is not Unified admission. New `new-plan.mjs` scaffolds
are explicitly unadmitted. Do not remove their marker to use the legacy route.
This is Agent-first local enforcement, not interception of Replit Start,
native approval verification, platform completion, or arbitrary editor writes.
Native authorization is recorded as NOT_OBSERVED; the Agent follows actual
authorization and cancellation. No native adapter is required.

## Supported operations

1. Inspect actual scope, the baseline catalog and tier workloads. Complete the
   native draft at `.local/tasks/`. Review recurrence coverage semantically.
2. `node scripts/task-admission.mjs provision .local/tasks/draft.md --key task-reference`
   reserves a collision-resistant UUID and retry claim before any plan publication.
   It validates the complete candidate with both strict guards, binds its one tier,
   records a sealed revision and publishes `.local/tasks/UUID.md`. Reusing the
   same key and draft reuses the same reservation; changed sealed content requires
    amendment. A sealed retry rechecks admission and both declaration guards before
    publication or success, including workload and referenced baseline applicability.
    Drift requires supported amendment, not a new key or identity. Failed attempts
    retain reservations. A filename is never the ID.
3. Export the returned context for **all** task workloads:
   `TASK_PLAN_FILE=.local/tasks/UUID.md`, `TASK_LOCAL_ID=UUID`,
   `TASK_PLAN_REVISION=1`. Run `node scripts/task-admission.mjs check "$TASK_PLAN_FILE"`
    before implementation. `check`, `focused` and `completion` all reject absent,
    wrong or stale identity/revision context. No stubs are rewritten on sealed
    validation. After an authorized amendment, use its returned current context;
    these commands never silently advance an older executor.
4. Focused API checks:
   `node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- --runTestsByPath __tests__/suite.test.ts`.
   This route enforces admission/context, uses the package's test database and
   result locks, and requires a finite 10-minute child bound. Confirm suite count.
5. Broad checks use the registered plan-selected command, or
   `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"`.
   Automatic task completion executes all workflows marked `isValidation`.
   Exactly one canonical tier may carry that flag; all four tier workflows
   and scripts remain available. The selected target is currently standard.
   Verify the live registered-command list before publishing completion context;
   if another task needs a different target, use the schema-validated configuration
   selection route and retain the lightweight Project run-button workflow.
   The registered command retains its existing validation lock and finite budget.
   Resolve completion selection and start its single returned command via the
   existing validation service; preserve these environment context variables.
   Only its terminal PASSED result counts. Do not run a second broad completion run.
   When the validation service supports command IDs but no environment map, first
   run `node scripts/task-admission.mjs completion "$TASK_PLAN_FILE"`. This queues
   one durable task-context handoff, not a new binding or authorization. Keep the
   registered command unchanged. The platform may start every registered tier
   in any order, so the decision is order-independent. The handoff is not a
   consume-once record: read-only checks and rejected starts leave it unchanged:
   - The handoff stays in place as `pending`, then `claimed` by exactly one run,
     then `finished` with that run's recorded outcome. Readers never consume,
     delete, or rename it.
   - Each plan-less tier start is checked read-only before queueing for the
     validation lock and again under the lock. A wrong tier is rejected
     promptly, naming the bound tier and stating the run is not bound to this
     task. The bound tier claims the handoff once (seal, revision and tier are
     rechecked first); any repeat start for that handoff, while the claimed run
     is active or after its terminal result, is rejected as a duplicate. These
     rejections exit non-zero and are not validation passes.
   - While any handoff record exists, no start falls back to ad-hoc mode.
     Rejections exit non-zero and never report a pass. Steps of the claimed run
     inherit a private claim token, so nested fixture runners are not counted
     as separate starts.
   - Stale (for example after amendment), tampered, unreadable or partially
     archived records fail closed for every tier; preserve them.
   A new completion request is accepted only when no handoff is pending or
   actively claimed. It archives a finished handoff, an unclaimed handoff for a
   superseded revision of the same task, or a claim whose run was killed without
   a result (recorded as non-passing `INTERRUPTED`). Other conflicts are rejected
   and leave the existing records unchanged (`EEXIST` for a pending handoff).
   Archives live under `.local/failure-gate/completion-history/`.

   Finish maintenance fixtures before queuing the handoff. Plan-less runner
   probes executed in the workspace are rejected while a handoff exists. After a
   merge interruption, inspect the handoff state with
   `node scripts/task-admission.mjs handoff-status` before running maintenance
   checks; do not read, delete or overwrite the record files by hand. Queue the
   final context only after preparation has finished.

   `handoff-status` is strictly read-only: it takes no lock and never creates,
   claims, finishes or archives a record, so it is safe while a tier runs. It
   prints JSON with `state` (`none`, `pending`, `claimed`, `finished` or
   `rejected`), the bound tier, task ID, revision, handoff ID, claimant PID and
   liveness (`alive` or `gone`), and any recorded outcome. Corrupt, unreadable,
   tampered, orphaned (claim or result without its handoff) and stale records
   are reported as `rejected` with `failClosed: true` and the same
   `ADMISSION BLOCKED` reason the runner gives, and the command exits 3. A
   `claimed` state whose claimant is `gone` is recorded `INTERRUPTED` by the next
   completion request. The status grants no admission and is not a pass.
6. Amend with a complete separate candidate preserving the ID:
   `node scripts/task-admission.mjs amend "$TASK_PLAN_FILE" --candidate path.md --reason "reason"`.
   It runs strict guards before appending a revision; tier changes are explicitly
   recorded in that revision. Actual scope/coverage and applicable authorization
   must be reassessed by the executor. Failed candidates preserve the last seal.
   Use `restore "$TASK_PLAN_FILE"` to republish the latest sealed bytes after
   accidental edits or interrupted publication. Never edit revision records.
    Restore is byte recovery only, not execution admission or proof of current
    applicability. Read-only record inspection likewise grants no admission.
7. Explicit checkpoint resume uses
   `completion "$TASK_PLAN_FILE" --resume <attempt-id>` and the same single
   registered-command transport above. It does not admit a new identity or waive
   the bound tier. `retry "$TASK_PLAN_FILE" --retry-attempt <failed-attempt-id>
   --retry-step <registered-name>` executes one bounded diagnostic only.
   Unsupported filters and diagnostic completion transports reject. See
   [resume eligibility, exact Parts ID selection and evidence retention](parts-id-bounded-retry-and-recovery.md).

### Input-change diagnostics

The applicability fingerprint still checks complete source bytes and modes,
HEAD, installed dependency identities, environment and tools. No input has been
excluded to make validation pass. A source change during a step fails that
actual step and records bounded path/change-kind diagnostics in the attempt's
`input-drift.json`; it is not misreported as database setup. Diagnostic records
contain no source content or raw environment values. If only an external
identity changed, the log says source was unchanged without exposing values.

## Storage, integrity and concurrency

`.local/failure-gate` is ignored environment-local state. Claims and UUID
reservations use exclusive file creation; immutable sequential revision records
store the full plan, hash, previous-record hash, tier, contract pins, workload hash
and amendment rationale. Preserve these files, including failed reservations,
across recovery; do not copy one environment's ledger over another or fabricate
lost history. Recover an interrupted provision with its original key/draft.
After current admission/declaration checks pass, a reused seal completes missing
contract snapshot files from the exact pinned source before republication. Existing
snapshot files must match; conflicting bytes fail closed with recovery guidance,
never an overwrite. This covers interrupted snapshot/publication recovery, not
fsync or host-crash durability. Unexpected incomplete revision records fail closed;
do not reset them.

Writers and focused checks coordinate through the existing `validation` resource,
then an OS-backed per-key/task lock. Existing broad tiers hold that same validation
resource, preventing amendment during execution. Locks have finite acquisition
and process bounds. Read-only checks do not mint or seal. Exported resolver and
CLI tier routes reject missing/stale task identity/revision, tampered plans,
changed workloads/contracts and wrong-tier requests before dispatch. Removing a
plan marker cannot bypass a known reserved path.

Uncertain resource exclusion is separate from admission. The
[explicit stale-lease recovery operation](stale-lease-recovery.md) requires an
exact authorized target and verifiable local finalization. The
[owner request route](owner-authorized-lock-recovery.md) accepts missing/foreign
evidence but retains exclusion without complete termination or effective fencing.
It neither amends admissions nor
supplies validation success. Never delete a lease or its persistent guard to
get an amendment through.

The independently tracked `admission-contracts.json` pins each adopted canonical
core **and every normative manifest reference**. Admission snapshots all those files.
The selected definition is `observed-long-runs`, with runtime pin
`359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`
and package-relative normative fingerprint
`fbabc043ffa91c5c03a5d6b8fbf7f8c533d1f1ec6293f0eba53c5540ebd1fc59`.
Manifest file-list and fingerprint drift fail closed. Resumable execution is
optional; the later owner-directed adoption is documented in
`resumable-validation-adoption.md`, with live acceptance explicitly deferred.
The previous `a58fb2fa…` contract is preserved in full under history with its
four-file encoding. Older `aa61cf97…` and `3dad7eea…` contracts remain preserved
with their four-file encodings; `cc38ffd5…` remains preserved with its original
three-file encoding and existing enforcement handler.
The runtime fingerprints use the full canonical paths, NUL, file SHA-256 and LF
in `CONTRACT_FILES` order. A supplied manifest uses sorted package-relative paths;
these are distinct full-contract encodings, not interchangeable hashes.

### Historical canonical-folder rename (not current installation instructions)

**Historical November 26 definition installation:** that bundle added the optional
resumable-validation reference to the full-contract identity. Its runtime pin:
`3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a`;
package-relative fingerprint:
`245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f`.
At that time all four normative files were pinned and snapshotted for new
admissions. That definition update did not activate per-file reuse, change
workloads, or supersede existing selected checkpoint/retry semantics.

The original post-rename `cc38ffd5…` runtime contract below is now explicitly
historical, alongside both pre-rename revisions. Its six-file package is
preserved at `.agents/history/failure-gate/<full-runtime-pin>/`. Every supported
historical contract still uses its original three-file normative inventory and
original path encoding. Old sealed plans, local snapshots and consumed
reservations are not rewritten. The following rename evidence remains historical,
not proof of this definition update's runtime acceptance. Later separately
authorized resumable adoption on main is retained, not introduced or revoked by
this definition installation.

The initial post-rename source delivery selected
`.agents/skills/failure-gate-unified/` and runtime
pin `cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135`.
The exact six-file package and its package-relative normative fingerprint
`5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`
are unchanged. There is no active definition or discovery shim at the former path.
This source delivery is not evidence of main activation; see the migration
handoff's rename acceptance section before asserting that cutover occurred.

Both pre-rename runtime pins, `16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a`
and `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`,
remain explicitly supported. Their original `.agents/skills/failure-gate/`
paths are used for hashing and local snapshot lookup, not rewritten to the
new prefix. Historical mappings without `canonicalPrefix` retain that original
encoding; an explicit supported prefix can preserve post-rename contracts during
an owner-directed rollback. Unknown prefixes or handlers fail closed.

Updating current pins is owner-directed maintenance, not a task flag. The
`historicalFailureGates` map explicitly selects the existing `unified-local-v1`
handler for both preserved pre-rename revisions. The earlier local revision differs
from the selected package only by repository-specific tier guidance; the renamed
revision changes paths only. The same handler implements these enforcement
contracts. Complete exact historical source is under
`.agents/history/failure-gate/<runtime-fingerprint>/`, outside active discovery.
Other historical versions, handlers or changed RG revisions are unsupported until
separately mapped through maintenance. Unknown history is not grandfathered.

New reservations use current pins. Existing sealed tasks and interrupted unsealed
reservations retain their original supported contracts. Admission verifies the
selected historical source and exact local snapshots rather than comparing every
seal with today's current pin. Missing/corrupt snapshots reject CLI check,
completion, focused execution and exported tier resolution. The original-key
provision retry can recover missing snapshots from exact verified sources; it
cannot overwrite conflicting evidence or dispatch a workload. Explicit `amend`
alone records adoption of current contracts while preserving the prior revision.
A changed workload still needs supported amendment; historical compatibility
does not waive coverage or stale context.

Existing snapshots, claims, reservations, revisions and results must be retained.
Do not copy another environment's ledger over main or manually rebind a worker.
These are local execution checks, not native authorization or platform hooks.

### Main-first cutover boundary

The migration handoff records acceptance and active selection. Main observations
do not establish propagation to isolated executors. Existing isolated authority
remains unchanged; migration and acceptance there remain pending. Preserve shared
legacy syntax, structural-only runners and distributed support paths while those
consumers remain. Affected older workers must remain paused/no-Apply until their
own supported transition is resolved. Unrelated application services need not stop.

Maintenance checks use disposable directories and identities outside the live
ledger. They establish fresh-process local behavior, not workspace-restart or
cross-worker propagation. Those host lifecycle boundaries remain unverified;
ordinary execution does not claim they passed. Unknown state/ownership blocks
only dependent work.

## Regression declaration boundary

The strict guards check the project's existing normal, specific N/A and genuine
self-satisfying forms. The executor must assess actual layer and detecting
assertions, including mixed scope; keywords cannot prove semantic adequacy.
Unsupported deferrals remain blocked, not silently treated as covered.
Maintain the requirement-to-delivery handoff outside the sealed plan.
Separate read-only verification is not selected by this route.
