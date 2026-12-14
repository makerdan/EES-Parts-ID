# Failure Gate migration — main cutover handoff

## Canonical-folder rename — delivery and acceptance

Owner-directed maintenance prospectively moves the active six-file source from
`.agents/skills/failure-gate/` to `.agents/skills/failure-gate-unified/`.
This is a path/fingerprint migration, not another installation. The Stage 2
record below remains historical evidence of the previously accepted main cutover.
**Rename main acceptance is pending; worker delivery does not activate main.**
Previously accepted main operation is not disabled by this separate pending change.

The worker's initial source, policy, runner, package metadata and lockfile matched
its available local `main` Git tree. Node 24.13.0 and pnpm 10.26.1 were executable.
That local ref is not live-main filesystem or process evidence. Live main and
older isolated executors/dependencies are inaccessible here; their authority and
idle/no-Apply boundaries remain unresolved/unchanged. No old executor was resumed,
no ledger transferred, and no application service restart or deployment performed.
The existing validation resource serializes local maintenance operations and
checks; disposable fixtures never establish main or cross-worker acceptance.

| Identity | Selection |
|---|---|
| New path-dependent runtime pin | `cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135` |
| Unchanged selected normative package | `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` |
| Preserved pre-rename pins | `16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a` and `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687` |
| Unchanged Regression Guard | `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4` |

Only the active package location, admission path selection, historical encoding
selection, publisher payload, owning tests and current instruction links change.
All six original selected files are retained byte-for-byte under the new active
directory and the `16cc3dcb…` history directory. The `018a2808…` source is untouched.
Historical report strings, snapshots, claims, reservations, IDs, revisions, plans,
bindings and results are not migration targets. No live maintenance ID is minted.
The existing archive retains its root-core compatibility entry, historical
packages, legacy syntax/helper support and all existing executable dependencies.
There is no second active directory or old-path discovery shim.

### Rename Regression Guard and maintenance evidence

Classification: normal coverage for material admission compatibility and error
paths; separate verification not selected. The existing standard workload is
appropriate for test-bearing gate changes: it includes the owning FGU/admission
fixtures and distribution synchronization, plus the existing project checks.
No workload definitions, budgets or tier memberships change; no plus/heavy
escalation or workload-drift waiver is authorized. Checks are maintenance
evidence, not ordinary task-tier PASS.

| Requirement | Owning regression assertion |
|---|---|
| R1: original identities survive rename | `task-admission-history.test.mjs` provisions each pre-rename pin with its original path encoding, upgrades the runtime, then checks CLI/resolver/retry acceptance and byte-identical authority; interrupted reservations retain the original identity/pin |
| R2: invalid history cannot dispatch | Same fixture rejects missing/corrupt snapshots, reference/source tampering, unmapped versions, unsupported path encodings/handlers, stale context and wrong tiers; failed changes preserve prior records and workload sentinel stays absent |
| R3: new admissions select the complete renamed contract | Same fixture asserts new pin/new-path snapshots and explicit amendment with unchanged earlier seals; FGU contract compares all six files with the preserved selected package and verifies only one active discovery result |
| R4: consumed distribution has only the new active source | `failure-gate-contract.test.mjs` checks archive source/payload parity, retained historical entries and root compatibility; an injected old active directory is rejected and synchronized away |

Observed worker maintenance evidence (2026-11-07):

- The focused existing `validation` resource command (240-second execution
  bound) synchronized the distribution and ran the owning FGU suite: exit 0,
  **71 checks passed**, plus admission and both historical-pin fixtures.
  The archive verifies **50 required entries**.
- One exact `pnpm run test-standard` invocation retained the 1,800-second budget.
  Its first **20 steps passed**, then `canonical-skill-bundle-contract` failed
  because its independent inventory still selected the former folder. This
  first run exited 1 after 106.4 seconds; it is not reported as a passing run.
- Updating that inventory's directory key exposed three already-stale hashes
  for the manifest, core and revision notes. Pre-change Git source and inventory
  proved that mismatch predated this rename. Reconciled only the affected
  inventory entry with the exact already-selected package; no package bytes
  changed. The failed narrow retry remains in the evidence.
- Reused the unaffected first 20 step results. An owner-maintenance invocation
  selected the remaining commands directly from the unchanged `getTierSteps`
  definition, asserted the continuation boundary, and used the existing
  validation lock and owned-command supervisor. It reserved 1,693 seconds of
  the original remaining execution allowance, not a new tier or larger budget.
  **37/37 remaining steps passed**, exit 0, in **559.7 seconds**. This includes
  all 18 canonical package inventories, typechecks, lint, codegen, FGU
  (**71 checks passed** again), package tests with their existing built-in skips,
  and proxy smoke. Thus all **57 standard workload steps** have applicable
  passing maintenance evidence, not a single clean ordinary task-tier PASS.
  No second broad completion run, plus/heavy run, or workload change occurred.
- Fresh processes in the actual worker selected `cc38ffd5…`; real read-only
  CLI checks with exact local contexts accepted **all five existing worker
  records**. This differs from the historical main observations below and must
  not be substituted for main acceptance. No workload-drift rejection was waived.
- Pre/post inventories and hashes of accessible claims, reservations, revisions,
  snapshots, completion transports and task plans match exactly (excluding
  transient lock coordination files). Exact comparison with all six staged
  selected originals passed. Light, RG, workload definitions, package scripts,
  dependencies and the earlier history package are unchanged. Whitespace checks
  passed. No private authority was copied into tracked source.

Private pre/post authority fingerprints and logs stay in ignored
`.local/state/maintenance/fgu-rename/`: `contract.log`, `test-standard.log`,
`standard-remainder.log`, `standard-remainder-fixed.log`, and the before/after
authority fingerprints. The requirement map above is delivered and exercised;
**main rename acceptance/activation and older-worker transition remain pending**.

### Main acceptance and authority-preserving rollback

Before main acceptance, establish affected executor idleness through supported
controls or owner confirmation where it remains uncovered. Inspect actual main
source/policy/dependencies and original records, apply the source/pin/callers as
one coordinated change under the existing validation resource, and run fresh
read-only preflights with exact context. Preserve any workload-drift rejection.
Reuse applicable worker and unaffected evidence, running only checks invalidated
by the actual main difference; do not automatically repeat a broad completion run.
No task may be resumed merely because the rename merged.

For an authorized rollback, keep affected executors quiet and retain **all**
authority and results. Before selecting the old folder/pin, preserve the new
package under `.agents/history/failure-gate/<new-runtime-pin>/` and add its
`unified-local-v1` historical mapping with
`"canonicalPrefix": ".agents/skills/failure-gate-unified/"`. Keep both older
mappings and snapshots. Restore the six-file package to the old active folder,
remove the new active folder (no duplicate definitions), restore current paths
and pin together, and retain the compatibility-aware handler with historical
path selection independent of the current prefix. Update active links and
publisher selection together; refresh the archive. Run owning fixtures and
fresh-process read-only checks for every issued pin before releasing that
environment's idle boundary. Do not restore an old current-pin-only runner,
roll back a ledger/checkpoint, delete uncertain locks, reissue IDs or rewrite seals.

## Stage 2 outcome — PASS for the authorized main-only scope

**Main cutover is complete and accepted.** Authorized main tasks can resume
through normal scope/approval and admission checks. No tasks were automatically
resumed or changed on the native board. Affected older isolated workers must
remain paused/no-Apply pending their own supported delivery/transition checks.
Their existing authority is untouched; isolated migration/acceptance are pending,
not accepted, disabled or inferred from main.

| Current selection | Exact SHA-256 / location |
|---|---|
| Canonical complete package | `.agents/skills/failure-gate/`; revision `bounded-recovery-and-maintenance-acceptance`; package-relative normative fingerprint `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` |
| Canonical core | `5a6f9d37b404108c19768969f7607e188a9b17c9cc80a595020f2b4eed2c6681` |
| Active main runtime pin | `16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a`; `docs/validation/admission-contracts.json`; same full-contract canonical-path encoding as the existing runner |
| Preserved historical runtime pin | `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`; exact six-file definition under `.agents/history/failure-gate/<pin>/`; explicitly mapped to the existing Unified handler |
| Unchanged companion | Regression Guard runtime pin `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4` |

All six canonical files match the owner-selected source exactly. No local wording
was merged into the supplied package. Tier-selection guidance remains in
`replit.md`, subordinate to actual workload inspection and adequate coverage;
no normative conflict was found. Light's exact prior adoption is unchanged.

### Delivered, retained and retired

- **Migrated:** the existing admission module selects the actual sealed contract,
  verifies its exact source and local snapshots, and supports both reviewed
  revisions through one handler. Current admissions use selected pins; retries
  of consumed unsealed reservations and sealed tasks preserve original contracts.
  Only supported explicit amendment adopts the current contract for existing work.
- **Retired in main:** current-pin-only equality as a reason to invalidate known
  historical seals; the superseded active local core/incorrect manifest; conflicting
  pre-heading/pre-plan ceremonies and automatic API spot-run instructions that
  treated observations as provenance. Repository tier advice moved out of the
  canonical package, without reducing actual workloads.
- **Retained:** UUID issuance, claims, seals, bindings, baselines, full-contract
  pin checks, supported amendment/recovery, all four existing workloads/budgets,
  kernel/resource locks and owned-process supervision. The publisher and
  post-merge distribution consumer remain; the refreshed archive verifies all
  **44 required entries**, including complete definition metadata/history.
- **Deferred removals:** legacy structural-only plans, old no-escalate wording,
  helper aliases, legacy repair compatibility and the shared archive/root-core
  compatibility entry remain for older/unmigrated consumers. They are not claimed
  as Unified admission. No v4 coordinator/native approval machinery was activated
  or removed on the basis of an old draft alone.
- **Unchanged:** all five claims/reservations, six sealed revisions, existing
  contract snapshots, task-plan bytes, historical evidence, baseline catalog,
  application source, service configuration and native task states. No live
  maintenance ID, replacement registry, readiness Boolean or parallel gate.

### Checks actually run

1. Initial bounded `owned-command` execution of
   `scripts/test/task-admission-history.test.mjs`: exit **0** for prospective
   pin/CLI/resolver/snapshot/dispatch/amendment cases. The later completed suites
   additionally cover interrupted unsealed reservation recovery.
2. Exact existing workload:
   `env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION pnpm run test-standard`.
   Monitored background execution exited **0**, **57/57 steps PASSED**, **660.2s**
   after lock acquisition, within the unchanged **1,800s** budget. Owning FGU
   contract: **69 checks passed**, plus imported admission/historical fixtures.
   All package suites passed within their budgets. No tier switch or waiver.
3. After successful workload acceptance, rechecked tested source hashes, original
   authority bytes, no pending transport and no affected local runner. Updated
   the canonical definition and current pin together; exact-byte comparison
   caught and removed one extra non-normative trailing newline before acceptance.
4. Final selected-source check plus the existing `validation` resource:
   `SERIAL_LOCK_BUDGET_MS=240000 node scripts/serial-lock.mjs --resource validation
   --priority 2 -- bash -c 'node scripts/publish-failure-gate.mjs --sync &&
   node scripts/test/failure-gate-contract.test.mjs'`.
   Exit **0**; **69 checks passed** plus the imported maintenance fixtures; archive
   current at **44 required entries**. This narrower maintenance-command bound
   changes no tier budget.
5. Actual fresh-process main `currentContracts()` selected the new pin.
   Real `task-admission.mjs check` with each existing plan's exact identity/revision
   context: **four historical preflights passed**; **one pre-existing workload-drift
   rejection remained unchanged**. This is integrity/preflight evidence, not
   approval to resume any cancelled or superseded task.
6. Final authority/plan byte comparisons, exact selected package comparison,
   unchanged workload/command/budget checks and whitespace/change-boundary checks.
   No authority files were added, deleted or rewritten.

The standard run preceded the declarative source/pin switch. Its unaffected checks
remain applicable: runner/guard/test code and workload definitions did not change
after that run. The affected contract/distribution checks were rerun against the
final selected source, followed by actual-main preflights. No second broad
completion run or platform completion callback was used.

Evidence is retained under `.local/state/maintenance/fgu-cutover/`:
`history-fixtures.log`, `test-standard.log`, `postcutover-contract.log`,
`main-readiness.log`, pre/post-cutover readiness JSON and tested/accepted source
fingerprints. Logs include intentional negative-control diagnostics; the
terminal reports above distinguish them from actual failures.

**Verified environment:** current main host, fresh CLI/resolver processes,
disposable authority fixtures, actual main read-only preflights and supervised
standard execution. Correct binding, stale/wrong context rejection, bounded
fixture dispatch, snapshot recovery and explicit amendment were exercised.
**Not observed:** isolated execution/delivery, workspace restart/restore, native
approval interception or remote CI activation. No such acceptance is claimed.
No deployment, production-data change, database provisioning or unrelated service
restart was performed.

### Unfinished work and resumption boundary

The one existing workload-drift rejection needs a supported, authorized amendment
before its bound workload can run; migration did not waive or silently repair it.
All task obligations and historical contracts remain intact. Current native status
must still be respected during ordinary task preflight.

Keep affected isolated workers with the pre-cutover runner/policy/dependencies
paused, and do not Apply/merge their older gate files into main. Their current
native worker IDs/filesystems are not observable here; owner idle/no-Apply
confirmation supplied that boundary. Before any individual transition, establish
actual source/dependency delivery, original records and single-executor ownership
through supported capabilities. Do not copy their ledger over main, infer transfer
from a main PASS, or remove the shared compatibility paths prematurely.

## Stage 2 authorization and requirement map

The owner selected the exact supplied package, repository-specific tier advice
in project instructions, and main-first acceptance. Existing isolated authority
is unchanged; its migration/acceptance remain pending. The owner confirmed
affected validation/executors idle and no Start/Apply/merge of affected older
workers until completion or safe rollback. Unrelated app services remain running.
Before mutation, pins, all 1,335 recorded bytes, 5 claims/reservations,
6 revisions and absence of pending completion matched Stage 1. No affected
local runner was observed. This is owner-directed maintenance, not admission
of a new live task. Separate verification is not selected.

Classification: normal Regression Guard coverage for material compatibility,
integrity and admission/error-path changes. Governing RG runtime pin remains
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.

| Requirement | Planned normal guard / detecting assertion | Delivery |
|---|---|---|
| H1: advancing main's pin must not strand known older seals | Real CLI and exported resolver accept the original identity/revision/tier after prospective pin advancement; immutable state comparison and wrong-tier rejection | Delivered in `scripts/test/task-admission-history.test.mjs`; standard and final owning suite passed; four actual-main CLI preflights passed |
| H2: missing/tampered/unknown historical contracts must never dispatch | Exact snapshot/source verification rejects absent/corrupt/unsupported mappings; workload sentinel remains absent; failed amendment retains history | Delivered in the history fixture's missing snapshot, corrupted source/snapshot and missing/unsupported handler cases; final suite passed without live fault injection |
| H3: new work uses the selected complete contract; retries preserve old reservations | New provision records selected pins, legacy retry preserves identity/seal/contracts, supported amendment alone adopts the new revision; reference drift rejects | Delivered in history fixture new-draft, interrupted reservation, original-key retry and explicit revision-2 amendment assertions; first revision bytes retained; final suite passed |
| H4: both current and historical plan forms remain usable without sealed rewriting | Canonical no-switch form and retained historical no-escalate form pass owning declaration tests; invalid declarations and stale context still reject | Delivered through real CLI positive controls in history fixture and existing `task-admission.test.mjs`; 24 invalid candidate rejections and seven valid round trips passed in the final suite |

All guards use normal coverage of the changed admission/compatibility behavior,
not a self-satisfying exemption. Negative controls are isolated from live records;
the former current-pin equality check would reject H1's valid older seal, and the
former snapshot-blind check would admit H2's missing/corrupt snapshot. Final source
fingerprints bind this requirement map to delivered implementation evidence.

### Authority-preserving rollback procedure

Keep affected executors idle/no-Apply and use the existing `validation` resource
for any rollback mutation. Do not restore a checkpoint of `.local/failure-gate`,
delete locks, reset issuance, copy a worker ledger or overwrite result evidence.

For a definition rollback after this cutover:

1. Preserve the selected canonical six-file package at
   `.agents/history/failure-gate/16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a/`.
   Verify its canonical-path fingerprint before changing selection.
2. Through owner-directed maintenance, add that digest to the existing
   `historicalFailureGates` map with handler `unified-local-v1`. Keep the earlier
   mapping and every existing snapshot. The already reviewed selected and local
   revisions share this handler; do not map arbitrary unreviewed revisions.
3. Restore the earlier six-file definition from its preserved history directory
   and set only the current Failure Gate pin back to `018a2808…`. Keep the
   compatibility-aware runner: restoring the old current-pin-only implementation
   would strand any newly issued selected-contract seals.
4. Refresh the existing distribution with `node scripts/publish-failure-gate.mjs
   --sync`; run the owning maintenance contract and fresh-process read-only
   checks for both revisions before releasing the main idle boundary.

No seal, reservation, plan, binding or result is rewritten by this procedure.
An implementation rollback is a separate scoped maintenance decision and must
preserve handlers for all revisions issued meanwhile. The original tracked
implementation/distribution remain recoverable from pre-maintenance Git history.

## Stage 1 archival findings

The following is the assessment as recorded before Stage 2, not a second current
selection or authorization. Its old pins, observations and pending decisions are
retained as history; Stage 2 disposition above supersedes its activation status.

## Scope and delivered state

Owner-directed, main-workspace assessment and definition staging, completed
2026-11-07 UTC (2026-11-06 America/Chicago). This document is the bounded
handoff, not a sealed application plan or new admission authority.
Stage 2 is proposed only.

- Staged all six original package files, unchanged, at
  `.agents/staged/failure-gate-unified/5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b/package/`.
- Kept `.agents/skills/failure-gate/` and runtime pins unchanged. No alternate
  `.local` custom-skill definition was used or modified.
- The attached Light document is already saved, byte-identically, as
  `docs/architecture-unified-light.md`, with adoption in `replit.md`.
  Reused that adoption instead of creating another copy.
- Added a concise migration-status reference to the existing Failure Gate
  instruction section. Other skills and historical instructions were not rewritten.
- No application changes, gate identities, ledger writes, validation workloads,
  service restarts, runtime activation, task-state changes or secret-value reads.

## Exact selections and governing contract

Fingerprints below are SHA-256. Package-relative and runtime-path fingerprints
are different encodings; they are not interchangeable.

| Item | Exact identity / status |
|---|---|
| Owner-selected archive | `attached_assets/failure-gate-unified_(10.24.2026)_1794025962561.zip`; archive `7af70fed4814f55f08ecf6f1a8565df3309116c83503d33b93f059e8f5e76e1e` |
| Selected package revision | Manifest revision `bounded-recovery-and-maintenance-acceptance`; normative package `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`; core `5a6f9d37b404108c19768969f7607e188a9b17c9cc80a595020f2b4eed2c6681` |
| Selected Light | Attached `ARCHITECTURE_(Unified_Light)_1794025953317.md`; internal revision **2026-10-26 — task-plan comparison and simplification of existing systems**; exact project copy hash `0a45eda60d479fcd0e787805e311fbff16d8cb083eb94bc7ce377057a7bc8d3b` |
| Governing canonical definition | `.agents/skills/failure-gate/SKILL.md` and both normative references; actual core `4ca8b08359787578c8600ec07da4a1ae64dfdb1df4ea6222caa1e255b8828720` |
| Governing runtime identity | `docs/validation/admission-contracts.json` Failure Gate pin `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`; recomputation using the runtime's full source paths matches |
| Current companion runtime pin | Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`; unchanged, not selected for migration |

The selected archive is complete: manifest, README, revision notes, core and
both required references. All five payload byte counts/hashes and the normative
aggregate match the supplied manifest. Relative normative links resolve.
The current maintenance/planning references are identical to the selected ones.

The current core is exactly the selected core plus the repository's
“Choosing the lightest sufficient tier” section. Current revision notes record
that addition; its manifest calls the revision
`bounded-recovery-maintenance-and-tier-selection` and names the selected
package as its predecessor. This is content/provenance evidence of a later
local adoption, not a conclusion drawn from archive filenames.

**Existing manifest discrepancy:** current `PACKAGE-MANIFEST.json` advertises
a 27,194-byte core/hash `6eabefae3c14922e73830c69d89f30516705936e6292b0abe0ea8a87109b221c`,
but actual core size is 27,291 bytes with the hash above. Its declared normative
digest is the runtime-path digest rather than the documented package-relative
digest; the actual current package-relative aggregate is
`e4fed3dd627905910d90ed96cefc32a4abd3afbbb776f1e3630715d92978441e`.
The runtime does not read this manifest; its independent pin matches actual
bytes. This is stale/mislabeled distribution metadata, not demonstrated
runtime pin failure. It is reported, not repaired.

Replacing the core at its current path with the selected file would produce
runtime-path identity
`16cc3dcbc059928fe1e59abbd00f2df008029685533f6b54091b7a2968141d5a`.
The unchanged runtime would reject that replacement. Therefore the complete
selected definition is **staged but inactive**, not installed over the governing
source. The original archive and the entire governing source remain preserved.

## Actual callers and protections

| Boundary | Current consumers / necessary protection / disposition |
|---|---|
| Agent selection | `replit.md` selects `.agents/skills/failure-gate/`; Light is proportionality guidance only. **Retain**, then reconcile contradictory legacy planning text during an approved cutover. |
| Draft preparation | `scripts/new-plan.mjs` (`new-task-plan.mjs` alias) renders `UNADMITTED_NATIVE_DRAFT` and scoped declaration stubs. No identity is minted by the scaffold. **Retain** the draft/admission distinction. |
| Provision/amend/restore | `scripts/task-admission.mjs` uses UUID reservations, stable retry claims, immutable hash-linked revisions, exact contract snapshots and both strict declaration guards. Existing validation-resource/per-task locks coordinate writers. **Retain** consumed claims, single-tier binding, seals and recovery. |
| Admission | `scripts/lib/task-admission.mjs` pins both normative references plus the core for FGU and RG; checks reserved path, plan bytes, current revision/context and workload-file hash. **Retain** full-contract verification and wrong/stale-context rejection. No native approval adapter exists in this route or is needed. |
| Tier selection | `scripts/lib/tier-lock-check.mjs`, `run-locked-tier.mjs` and `run-tier.mjs` enforce one selected tier. Marked/reserved plans need admission; old unmarked/unreserved plans retain structural compatibility. Legacy structural success is not Unified admission. **Retain** historical distinction; do not recreate a second active gate. |
| Baselines and declarations | `check-failure-gate.mjs`, `check-regression-guard.mjs`, `lib/failure-baseline.mjs`; baseline catalog is version 1, zero records. **Retain** exact ownership, complete declarations and accountable semantic review; do not invent baseline entries. |
| Workloads | Root package scripts hold the `validation` lock; `validation-steps.mjs` defines cumulative fast/standard/standard-plus/heavy workloads. Fast already contains executable contract tests despite its “static” shorthand. Standard adds codegen/spec/env/privacy, FGU, package tests and proxy smoke; plus adds schema/coverage/security/post-merge checks; heavy adds protected-map concurrency and disposable PostgreSQL setup. **Retain** actual coverage, not shorthand assumptions. |
| Bounded execution | `serial-lock.mjs`, its kernel critical section and owned-worker/owned-command helpers bound waits, execution and cleanup. Package execution budgets: fast 900s, standard 1,800s, plus/heavy 2,700s; focused CLI child bound 600s. **Retain** real shared-resource coordination and uncertain-ownership safety; do not replace these with an unbounded runner. |
| Completion | CLI completion queues one exclusive context transport; runner consumes it once after seal/tier checks. `resolveTaskCompletionSelection` returns one command. Completion-evidence helper is not platform interception; Agent instructions remain cooperative. **Retain** terminal evidence and single-run selection; **defer** broader evidence redesign. |
| Host/CI invocation | `.replit` declares the registered tier commands and Project fast entry; standard uses `observe-validation.mjs`. `.github/workflows/ci.yml` invokes standard-plus. These source declarations do not prove current remote activation or required-check status. App/API/Canvas services do not import the admission module in the inspected caller search. No service restart is needed for this documentation stage. |
| Distribution | `publish-failure-gate.mjs` packages 33 explicit source/support files plus root core; standard runs `--sync`, and `post-merge.sh` also syncs and may commit the archive. The tracked ZIP's 33 payload files match current source. **Retain** propagation while consumed; distinguish this executable distribution from the six-file reusable definition. |

Overlapping work is not automatically redundant: draft repair, strict candidate
guards and read-only sealed checks protect different states. For an approved
simplification, consider removing repeated read-only guard passes in sealed
tiers only after preserving their detecting assertions and reconciling workload
hashes. Do not remove locking merely because several layers invoke it.

Instruction conflicts worth reconciling in Stage 2: `replit.md`'s legacy
“before any plan” checklist/mandatory pre-edit spot-run versus unadmitted draft
preparation and read-only discovery; legacy `**Do not escalate:**` wording versus
the selected contract's amendment-aware `**Do not switch tiers:**`; scaffold and
guard compatibility for both forms. Current follow-up customization also names
`.agents/skills/failure-gate-unified/`, unlike this project's selected
`failure-gate/` path. Record the project mapping without silently updating that
other skill or creating a duplicate active package.

## Authority, unfinished work and environment evidence

- Authority records: ignored `.local/failure-gate/{claims,tasks,contracts}`;
  exact plans in `.local/tasks/`; durable pins, tier definitions and baseline
  catalog under tracked source. At inspection there were **5 claims, 5 task
  reservations, 6 sealed revisions**, all using the current FGU/RG runtime pins;
  latest tiers: three standard, one plus, one heavy. No pending completion
  transport was present. These counts do not establish native lifecycle.
- The current FGU snapshot in the local authority directory matches all three
  governing source files exactly. Retain all snapshots, reservations, failed
  attempts and used transport evidence; local archives are not bulk source
  deliverables. No retention cleanup is included.
- Historical evidence includes `docs/validation/bug-audit-current-admission.md`,
  `bug-audit-current-runtime.md`, and recent local verification/repair plans.
  The admission report preserves an earlier observed 56/56 standard maintenance
  run and later failures/stopped completion fan-out separately. Those are
  historical results, not a fresh current-tree PASS.
- The supplied task snapshot lists merged reporter-startup, validation recovery,
  worker-finalization and fixture repairs. Current plans
  `verify-standard-after-reporter-repair-main.md` and
  `unblock-signup-alert-validation.md` distinguish stale-worker handoff and
  administrative closure from passing tests. A merge label is not gate acceptance.
- The old `apply-failure-gate-v4.md` plan proposes a coordinator/native approval
  authority and stricter provenance/retry machinery. It is not current installed
  policy and must not execute unchanged under the selected Unified definition.
  Existing admission audit follow-ups already identify historical-contract
  selection and declaration repairs; reconcile current delivery before reviving
  any of them. No task batch or status mutation was made.
- **Historical-contract gap:** `checkAdmission()` compares a seal's contracts
  with the current pins, then rejects any difference. It does not select the
  original rules from snapshots. Consequently a prospective pin change would
  strand existing seals unless they are explicitly amended. That conflicts with
  both revisions' requirement that a later pin not invalidate old tasks.
  Preservation alone does not solve execution compatibility.
- Main source and local records are accessible. No gate runner/admission/
  observer process was found in the bounded local process-label sample.
  This is not proof of isolated-executor idleness. No isolated filesystem,
  live native lifecycle readback, workspace restart, restore or cross-worker
  propagation was observed. Current records include a main-handoff plan, not
  a general transfer/synchronization capability.
- Existing tests inspect fresh-process fixtures for retry identity, missing/
  stale context, wrong tiers, tamper/restore, failed candidate preservation,
  reference drift and interrupted snapshot recovery. Their presence and
  historical run reports are not a new execution observation.

## Proposed Stage 2 — bounded and not authorized by this handoff

1. **Resolve the revision choice before replacement.** Confirm whether to
   replace the later local definition with the exact selected six-file package,
   preserving repository-specific tier guidance in existing project instructions,
   or retain the later adopted definition. Recommend the former only as an
   explicitly approved prospective cutover; do not merge local wording into
   the owner-selected package or change pins to conceal metadata differences.
2. **Resolve historical execution first.** Extend the existing admission/snapshot
   mechanism to identify and enforce each seal's actual governing contract, with
   exact preserved snapshots and fail-closed unsupported versions. Keep new
   admissions on the selected current pin. Do not require bulk amendments merely
   to survive pin advancement. Reuse the existing historical-contract repair
   scope if still applicable; no new coordinator, native adapter or ledger.
3. **Reconcile directly affected consumers together.** Authorized changes would
   cover canonical source placement, full-package pin/manifest encoding and
   snapshots, `lib/task-admission.mjs`, CLI/guards/scaffold and tier parser,
   owning admission/FGU tests, publisher payload expectations and existing
   instruction/admission documentation. Preserve legacy mappings and supports
   genuinely needed by old plans. Keep RG, application code and actual tier
   workloads unchanged unless a specific affected requirement is approved.
4. **Handle unfinished tasks individually.** Before pin/runner replacement,
   establish relevant executors' actual state via supported native controls or
   owner confirmation; inspect their runner/dependencies and seals. Do not
   infer quiescence from BLOCKED/merged/cancelled labels, or resume old workers.
   Finish under preserved rules or use an authorized identity-preserving
   amendment/handoff. Inaccessible worker authority stays unresolved, not
   overwritten by main. No backlog-wide rewrite is prerequisite.
5. **Maintenance acceptance, main first.** Use disposable, non-live authority
   fixtures in `scripts/test/task-admission.test.mjs` and the existing
   `failure-gate-contract.test.mjs`: old seal remains valid after prospective
   pin advance; new admission selects the new package; absent/tampered snapshot,
   changed references, wrong tier/context and unsupported historical version
   reject; reservations/history survive interrupted and failed updates. Preserve
   existing declaration, retry, completion and cleanup assertions. Test the real
   CLI and exported resolver, not only a digest helper.
6. **Coverage and environment acceptance.** Gate-maintenance checks are not
   ordinary task PASS. The existing standard workload is the candidate for
   test-bearing gate changes (includes the owning contracts and package parity);
   confirm actual definition at execution. No automatic plus/heavy escalation.
   Regenerate the existing distribution only in Stage 2 and verify all consumers.
   Obtain one bounded terminal run; do not use a completion callback that fans
   out over all tiers. Demonstrate fresh-process main behavior. Isolated
   execution needs its own actual current-runner/state observation if selected;
   unsupported restart/restore observations remain unverified, not blanket
   blockers unless a specific required guarantee depends on them.

**Retain:** identities, seals, baselines, meaningful tests, bounded supervision,
required locks, supported historical routes and truthful evidence.
**Simplify:** conflicting/repeated instructions and demonstrably duplicate checks,
only with preserved protection and authorized workload reconciliation.
**Retire:** obsolete v4/native-authority directions from future execution paths
when their task disposition is authorized; keep their historical records.
**Defer:** unrelated result-format/runtime audits, general isolated-worker
infrastructure, remote CI activation claims and unavailable lifecycle observations.

## Rollback and approval boundary

Stage 1 rollback is removal of its staged files and migration-status paragraph,
not restoration of any ledger. Before an approved Stage 2, preserve exact current
source/pins/publisher bytes and every contract snapshot through supported recovery.
Rollback source/configuration together only after relevant executors are quiet.
Never roll back/delete the authority directory, reuse a consumed ID, rewrite a
seal, delete an uncertain lock or erase results. If new seals exist after
cutover, keep their selected contract supported too; restoring only an old pin
would not be a safe rollback.

Remaining owner decisions: which definition supersedes the later local revision;
authorization for the historical-contract fix and coordinated source/pin/caller
cutover; and whether isolated execution acceptance is required now or deferred.
Any executor pause or changed workload needs its actual scoped authorization.
No deployment, new reviewer, scanner, synchronization service or task batch is
proposed.

## Checks performed and completion

Performed only read-only source/history/caller/record inspection, archive listing,
manifest byte/hash and normative-aggregate recomputation, exact Light comparison,
governing snapshot comparison and runtime-distribution byte comparison.
Verified staged files against all six originals, local documentation links and
the final change boundary; compared authority/plan/pin/catalog/archive bytes
before and after Stage 1 writes.

**Stage 1 assessment and staging delivered. Runtime acceptance deferred; replacement
inactive.** No validation command was run and no task-tier PASS is claimed.
The governing runtime and native task statuses are unchanged. Stage 2 has not begun.
