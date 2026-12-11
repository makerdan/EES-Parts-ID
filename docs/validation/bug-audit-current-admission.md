# Current admission and plan-guard audit

## Subsequent bounded maintenance: F-003 / F-005

The audit below is historical source evidence, not a description of the repaired
CLI. The assigned stale-admission repair authorizes gate maintenance outside live
task admission. No maintenance identity was provisioned, live ledger failure
injected, baseline added, pin changed or historical seal rewritten. Baseline
catalog inspection found version 1 with zero records and no authorized ignores.
Canonical full-package pins remain those recorded below.

Scope reassessment: this is a material admission/error-path repair with normal
Regression Guard coverage in `scripts/test/task-admission.test.mjs`, imported by
`failure-gate-contract` in `STANDARD_EXTRA`. The intended `test-standard` workload
is used as maintenance evidence, not ordinary task-tier admission or PASS.
Separate read-only verification is not selected. Native authentication, runtime
cleanup, result-format handling and historical-contract selection remain outside
this repair.

| Requirement | Actual case and detecting assertion | Delivery / remaining boundary |
|---|---|---|
| F-003: reject missing/wrong/stale caller context | Real CLI `check`, `completion`, `focused`: five absent/partial/wrong contexts reject with exit 2; after supported amendment revision-1 context also rejects. The shared helper compares claims, reservations, every revision, plan bytes, snapshots and pending transport before/after rejection; workload sentinel stays absent. | All three execution paths require context. Revision-2 fresh `check` and completion succeed with revision 2 and its amended fast tier, never silently advancing stale callers. |
| F-003: preserve completion transport | Missing-context producer rejects with no file; wrong/stale producer and exclusive-create conflict reject with an existing file unchanged. Valid one-shot consumer rejects the wrong tier, consumes once and then returns null. | Producer and existing resolver/consumer checks remain distinct; no demonstrated workload bypass is claimed. |
| F-005: validate reused seal applicability | Same draft/key rejects changed workload manifest, missing referenced baseline and expired referenced baseline before publication/success. Full admission-state comparison proves no new claim/revision or transport mutation. Returning original fixture inputs allows unchanged retry success. | Retry calls admission plus both declaration guards; diagnostics direct drift to supported amendment. |
| F-006: interrupted snapshots/publication | Disposable fixture removes one pinned snapshot file and published plan after sealing; original key/draft restores exact bytes, same identity/revision and full prior state. Conflicting snapshot bytes instead reject and remain untouched. | Confirmed reachable recovery gap by source and isolated missing-file simulation. Retry now completes missing snapshots only from matching current pinned source, verifies existing bytes and then publishes. No live interruption, host restart, fsync/crash guarantee or historical package migration is claimed. Broader historical snapshot selection remains with the existing governing-contract task. |

### Bounded maintenance evidence

- 2026-11-05, disposable CLI checks before the broad run: `node --check
  scripts/task-admission.mjs` and `node scripts/test/task-admission.test.mjs`
  exited 0. Later fixture additions (snapshot-state comparisons and expired
  catalog retry) were exercised in the complete standard run below.
- `env -u TASK_PLAN_FILE -u TASK_LOCAL_ID -u TASK_PLAN_REVISION pnpm run
  test-standard` exited **0**, **56/56 steps PASSED**, 519.1 seconds after
  coordination-lock acquisition, within the existing 1,800-second budget.
  This was an unadmitted gate-maintenance run using the intended workload,
  not ordinary task-tier PASS. No alternative broad tier or failure waiver.
- Owning `failure-gate-contract` step passed in 48.0 seconds, including
  the `PASS stale admission maintenance` cases in the requirement map above,
  all 24 existing incomplete-declaration provision/amend rejection cases,
  seven valid form round trips and preserved reservation recovery coverage.
  Typecheck, lint, public-boundary scan, package tests and serve-proxy smoke
  also passed within the same workload.
- Support archive refreshed through `node scripts/publish-failure-gate.mjs
  --sync`; all 27 required entries verified. The standard runner then confirmed
  that archive was already current. No canonical skill or contract-pin changes.
- Retained local log:
  `.local/state/maintenance/stale-admission/test-standard.log`.
  Tested source SHA-256:
  `scripts/task-admission.mjs` =
  `6b0ed3be80a9da2409bafdf364449d6e9313607ac7abf03eacaa35ac65bccea3`;
  `scripts/test/task-admission.test.mjs` =
  `f6b1e92b31f932e3e8ee9dc91004efeffefa0d0be53740ee5f1af7367ce4f628`.
- Negative-control reasoning: the former context-disabled branch returned 0 for
  the missing/stale CLI cases that now require exit 2; the former retry shortcut
  returned 0 on workload/catalog drift and omitted the removed snapshot file.
  The new status, state and exact-byte assertions therefore detect those
  recurrences without reintroducing old behavior into live records.
- Completion bookkeeping attempted run `u5hIwOV6eUPZDIQBnGjPU`, which automatically
  dispatched fast, observed standard, standard-plus and heavy rather than the
  single intended maintenance workload. It was stopped through the supported
  validation control to respect this assignment's no-escalation scope. Its
  commands are **STOPPED**, not passing evidence. Fast/heavy were queued; the
  broader standard-plus run reached API coverage before termination. The observed
  standard child `1f1b439d-53c8-4b4d-9fd8-2198f353e40e` records **FAILED** because
  its observer worker exited without terminal evidence; that is a stopped
  observation, not a demonstrated product assertion failure. A process check
  confirmed no remaining tier, observer or serial-lock runner. Do not repeat
  this fan-out or recast it as PASS: use the already completed exact standard
  maintenance result above. Tested CLI/fixture hashes remain unchanged.

**Assessment:** implementation delivered; bounded maintenance acceptance **PASS**;
repair active in this source tree, subject to normal task merge. No production
publication or host-restart propagation was performed or claimed. Optional
separate verification was not selected. Existing governing-contract, runtime and
result-format tasks cover the separate next steps; no duplicate follow-up batch.
Original audit results below remain unchanged.

## Audit scope

Bug Audit, 2026-11-04. Inspected source revision:
`a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a`. The original scope was report-only.
After failed completion runs, the owner authorized the narrow public-fixture and
lint dependency repairs described below. Additional deliverables are an equivalent
public fixture refactor, a parent-scoped lint dependency pin and its detecting
contract assertions; the audit findings remain proposals. No gate repair, policy
change, baseline change, historical seal rewrite, application behavior change,
remote mutation or separate verification task is authorized.

Stack: Node.js ESM admission/guard tools, Bash planning helpers and pnpm tier
dispatch. Security/control-boundary, integrity, error handling and concurrency
interfaces were inspected first. React lifecycle, application null/type safety,
database behavior, payments, dependency vulnerabilities and UI performance are
not applicable to this bounded audit. Process ownership and result-format
correctness belong to sibling audits #2210 and #2211; CI wiring belongs to #2214.

**Evidence convention:** “Verified” below means a deterministic, reachable
source trace against an identified governing requirement. It does **not** mean a
new negative probe, test suite or host lifecycle was executed. No negative probe
was run against the live ledger. Unless explicitly recorded in the execution
section below, existing test assertions are inspected evidence, not passing
execution evidence.

### Governing contracts and execution preflight

- Canonical sources: `.agents/skills/bug-audit/SKILL.md`,
  `.agents/skills/failure-gate/SKILL.md` and its two normative references;
  `.agents/skills/regression-guard/SKILL.md` and both normative references;
  `.agents/skills/follow-up-tasks/SKILL.md`; `replit.md`.
- Adopted full-package pins in `docs/validation/admission-contracts.json`:
  Failure Gate `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
  Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
  Provisioning checked these packages, including their references.
- Baseline catalog inspected successfully: version 1, zero records.
  No authorized ignores. Historical reports and task descriptions are not
  baseline authority. API spot-run is inapplicable to this documentation scope.
- Compared the assignment with current implementation and Unified Light:
  a bounded report remains useful and proportionate; no repair or additional
  approval mechanism is needed to perform the audit.
- Supported provision command:
  `node scripts/task-admission.mjs provision .local/tasks/task-2209.md --key 2209`.
  Returned ID `1b988dba-423e-47cf-9c43-fa59c8032e35`, revision **1**, tier **fast**,
  plan `.local/tasks/1b988dba-423e-47cf-9c43-fa59c8032e35.md`.
  Reservation and history were preserved, not manually constructed.
- Before writing this report, the documented `check` route passed both strict
  guards and returned `ok: true`, revision 1, bound tier fast, with all three
  returned context values supplied. This is local plan validity, not test success
  or independent native approval. Native authorization remains NOT_OBSERVED;
  the assigned scope is the executor's authorization.
- After the original run failed, the owner selected **Authorize blocker repair**
  in response to the offered separate repair and revised validation allowance.
  Before editing the fixture, the supported `amend` command appended revision
  **2** to the same identity and changed **fast → standard**, because the actual
  scope now includes a test-bearing equivalent refactor. The reason records that
  authorization and coverage rationale. Revision 1 remains intact. One candidate
  was rejected for the missing exact `**Do not escalate:**` label; correcting the
  candidate then passed both guards. The returned revision-2 context passed
  `check` before implementation. No failure waiver or new baseline was created.
- After revision 2's lint dependency failure, the owner selected **Authorize
  dependency repair**, with an additional amended validation allowance explicitly
  explained. Supported amendment appended **revision 3, tier standard**, before
  dependency/contract-test edits. Both guards and admission `check` passed with
  revision-3 context. This material development-toolchain compatibility change
  uses a normal Regression Guard declaration, unlike the earlier pure audit and
  equivalent fixture refactor. Original identities and all prior seals remain.

## Current enforcement map

| Boundary | Actual caller and decision | Enforced vs accountable limits |
|---|---|---|
| Draft preparation | `scripts/new-plan.mjs:45-117` renders the unadmitted marker, baseline/tier/guard stubs and runs scoped draft repair. `replit.md` also directs planners to both guards and `check-plan-tier.sh`. | Scaffolding is not allocation. Completing scope, adequate coverage and semantic classification is Agent work. The shell tier helper is a planning heuristic, not an admission authority. |
| Provisioning | `scripts/task-admission.mjs:67-125` validates the path, takes validation then key locks, exclusively creates a retry claim and UUID reservation, and reuses the same key/path. | Missing contracts fail before allocation; later failed candidates retain consumed reservations. Same key with a different draft path is rejected. See F-005 for the sealed retry shortcut. |
| Candidate guarding and sealing | `scripts/task-admission.mjs:37-60,140-168` requires one of each mandatory heading, parses one matching tier, checks guard form/duplicates and calls both strict guards before writing an exclusive revision and publishing the plan. | Empty normal guard values and malformed baseline intent can still pass: F-001/F-002. Snapshots are written after the revision record; interrupted snapshot recovery is limited, as noted below. |
| Amend/restore | `scripts/task-admission.mjs:127-154,169-174` preserves identity, requires reason and separate candidate, demands original sealed bytes, guards the candidate, appends history, then publishes. Restore republishes latest sealed content without changing history. | Changed contracts/workloads are allowed amendment inputs; semantic scope and authorization reassessment is cooperative. Invalid guarded candidates do not append a revision. Restore is byte recovery, not a successful current admission check. |
| Identity, seals and pins | `scripts/lib/task-admission.mjs:28-81` checks full current package pins, reservation/path, sequential hash-linked history, exact sealed content and the tier-definition file hash. | Known reserved paths cannot escape by deleting the marker (`:84-95`). Snapshot presence is not read by this check. Current-pin equality breaks the historical-contract guarantee: F-004. The digest is not a hash of every transitive executable/dependency. |
| Context preflight | CLI `check`, `focused`, `completion` all use `checkAdmission`; only `focused` sets `requireContext` (`scripts/task-admission.mjs:175-195`). | Resolver/runner rejects wrong or stale context; the documented pre-implementation `check` and completion producer do not: F-003. `check` is also unlocked: it does not promise atomic editor/host interception. |
| Plan parsing | `scripts/lib/tier-lock-check.mjs:26-85` checks containment/symlinks, exactly one Validation section/Command and one matching short tier; current/reserved plans require seal/context and bound-tier equality. | Legacy unmarked, unreserved plans intentionally retain structural compatibility. Duplicate baseline/guard headings are caught by current CLI admission, not by this tier parser alone. |
| Baseline ownership | Strict Failure Gate calls `readCatalog` and `baselineErrorsForPlan` (`scripts/check-failure-gate.mjs:183-188`). Helpers check exact suite/test/signature, duplicate ID and authoritative, active, unexpired provenance (`scripts/lib/failure-baseline.mjs:97-111,126-199`). | Owned and ignored labels are both parsed, not executed as result waivers. Malformed unquoted declarations evade recognition: F-002. Failure classification and fulfillment of owned repairs remain accountable executor duties. |
| Regression Guard | Current CLI rejects duplicate sections/fields, multiple primary forms and explicit Deferred; standalone checker accepts normal/N/A/self-satisfying (`scripts/check-regression-guard.mjs:41-52,81-91`). | Structure does not prove the right layer or a detecting assertion. Semantic classification/handoff belongs to the executor. Unsupported deferral is explicitly unavailable, not covered. Empty normal fields are a structural omission, not a request for semantic automation: F-001. |
| Tier dispatch | `scripts/run-locked-tier.mjs:6-23` resolves one command; package scripts hold the validation lock; `scripts/run-tier.mjs:20-55` consumes transport if needed, checks the tier lock and replaces sealed-plan repair steps with read-only checks. | Wrong-tier/stale/tampered current plans reject before steps. No custom native approval adapter. The runner supervises its own dispatch, not arbitrary edits or Replit Start. |
| Completion selection | `resolveTaskCompletionSelection` returns a one-element command list (`scripts/lib/tier-lock-check.mjs:88-100`). CLI completion queues an exclusive one-shot context; consumer checks seal/tier/revision before renaming it used (`scripts/lib/task-admission.mjs:97-114`). | A queued transport is association, not authority. An unconsumed file conflicts rather than being overwritten. A stale transport blocks rather than silently updating. F-003 concerns stale producer context. |
| Completion evidence | `validateTaskCompletionEvidence` requires terminal PASSED and one matching PASSED command (`scripts/lib/tier-lock-check.mjs:115-137`). Searches found its production use absent; callers are contract tests. `replit.md` instructs the Agent to select, start once, wait and cite the run. | The helper alone does not authenticate task/revision/target provenance or constrain the platform callback. This audit does not claim platform completion interception. Result evidence internals are owned by #2211. |
| Baseline maintenance | `scripts/maintain-validation-baseline.mjs` validates options/catalog, reports expired/review-due/stale records and exits 0 for findings. | Bad configuration/catalog exits 2; maintenance age findings are warnings. Warnings are not permission to reference expired records. Existing draft #1869 owns impossible report-date handling; no duplicate proposal. |

## Proposed task tree

Five verified findings, all **Medium**: bounded tooling correctness and compatibility
failures, not demonstrated product outages or unauthorized access. No Critical or
High finding is established. Each node is a proposal, not delivered repair work.
Children are acceptance units of their parent, not requests for separate reviewers.

### T-001 — [OUTCOME] Reject incomplete recurrence and baseline declarations

- **Finding IDs/status:** F-001 verified; F-002 verified.
- **Severity:** Medium for each; node Medium.
- **Evidence:** F-001 follows empty field labels through current CLI form checks
  into a marker-only standalone checker. F-002 follows a malformed unquoted
  ownership declaration through the exact parser and a fallback requiring backticks.
  Full traces are in T-001.1/T-001.2.
- **Acceptance criteria:** Both malformed forms fail before publication or
  amendment; rejected amendments preserve prior bytes, revision and binding.
  Valid normal, N/A, self-satisfying and exact baseline forms still work.
- **Verification method:** Disposable real-CLI fixtures in
  `scripts/test/task-admission.test.mjs` and helper/guard cases in
  `scripts/test/failure-gate-contract.test.mjs`; verify no dispatch sentinel and
  no admitted revision on rejected candidates. Owner-authorized gate maintenance,
  not repair under this report's fast binding.
- **T-001.1 — [IMPLEMENTATION] Reject empty normal guard fields**
  - **Finding IDs/status:** F-001 verified, source trace; category Error handling.
  - **Severity:** Medium.
  - **Evidence:** `scripts/task-admission.mjs:46-59` accepts exactly one Covers
    marker and no repeated fields. `scripts/check-regression-guard.mjs:81-91`
    only asks whether all three label strings occur and whether the whole body
    contains a placeholder. A body consisting of `**Covers:**`,
    `**Test location:**`, `**What it checks:**` on separate otherwise empty
    lines has all labels, no placeholder and no duplicate. Both CLI guards
    therefore succeed and sealing at `scripts/task-admission.mjs:144-154` is
    reachable with no recurrence, location or assertion. This violates
    `.agents/skills/regression-guard/SKILL.md:201-214`'s empty-declaration rejection.
  - **Scenario/uncertainty:** An accidentally unfinished normal declaration is
    sealed and later accepted structurally. Accountable semantic review should
    catch it, but does not make the mechanical PASS accurate. No negative
    execution was performed; no claim that a particular real plan used it.
  - **Acceptance criteria:** Require a nonempty, non-placeholder value for each
    normal field; cover all-empty and each individually empty/whitespace field,
    plus valid multiline values. Preserve other supported forms.
  - **Verification method:** Real provision and amend negative fixtures, with
    unchanged previous seal/binding and positive form round trips.
- **T-001.2 — [IMPLEMENTATION] Detect malformed ownership declarations**
  - **Finding IDs/status:** F-002 verified, source trace; category State/data integrity.
  - **Severity:** Medium.
  - **Evidence:** `scripts/lib/failure-baseline.mjs:126-145` parses only a
    bullet with backticked ID and complete suffix. The fallback at `:192-197`
    skips any line without backticks. In the required baseline section,
    `- **Ignored baseline:** BASE-UNKNOWN — malformed declaration` produces
    neither a declaration nor an error, even with today's empty catalog.
    The strict caller at `scripts/check-failure-gate.mjs:183-188` thus supplies
    no baseline rejection to current provisioning/amendment.
    `docs/validation/failure-baseline.md`, Plan declarations, promises unknown
    IDs and missing ownership fail closed.
  - **Scenario/uncertainty:** A typo removing ID quotes hides an intended ignore
    or owned repair from the machine-readable plan. This does **not** cause the
    runner to suppress an actual failing test; the impact is false admission
    validity and missing recorded ownership. No live ignore was exercised.
  - **Acceptance criteria:** Reject malformed ownership-marker lines regardless
    of quoting, missing ID or suffix; allow ordinary prose with no declaration
    intent. Do not invent a baseline or widen any ignore.
  - **Verification method:** Pure-parser cases plus real strict CLI provision/
    amend cases for malformed ignored and owned declarations and valid controls.

### T-002 — [OUTCOME] Revalidate context and sealed retries before reporting admission

- **Finding IDs/status:** F-003 verified; F-005 verified.
- **Severity:** Medium for each; node Medium.
- **Evidence:** Two success paths in the same admission CLI omit required
  checks: F-003 disables context validation for preflight/transport; F-005
  returns from sealed retry before current guards/admission. Child traces below.
- **Acceptance criteria:** A success result cannot be produced from stale supplied
  execution context or a sealed retry whose workload/declarations are no longer
  valid. Retain identity, claims and history on rejection.
- **Verification method:** Disposable CLI fixtures, with context before/after
  amendment, manifest drift and unchanged successful retry. Preserve lock ordering;
  do not expand this into the sibling process-ownership audit.
- **T-002.1 — [IMPLEMENTATION] Reject stale context at preflight and completion preparation**
  - **Finding IDs/status:** F-003 verified, source trace; category State/data integrity.
  - **Severity:** Medium.
  - **Evidence:** `scripts/task-admission.mjs:176` supplies
    `requireContext: operation === "focused"`; `check` and `completion`
    therefore skip the ID/revision comparison at
    `scripts/lib/task-admission.mjs:74-77`. `docs/validation/task-admission.md:24-27`
    makes `check` the pre-implementation route after exporting returned context.
    Failure Gate core, Pre-implementation preflight, requires rejecting stale
    context rather than silently following a later amendment. Completion then
    writes the **latest** checked identity/revision at CLI `:182-184`.
  - **Scenario/uncertainty:** After another executor amends the same plan to
    revision 2, an executor still holding revision 1 gets a successful `check`.
    Calling `completion` with that stale context queues revision 2, not the
    executor's supplied revision. The resolver/focused runner **does** reject the
    old context, and the consumer rechecks queued revisions; this is not a
    demonstrated wrong-tier workload bypass.
  - **Acceptance criteria:** Documented execution preflight and transport producer
    reject absent/wrong/stale identity/revision; fresh context succeeds. Keep
    explicit read-only inspection available if needed without presenting it as
    execution admission.
  - **Verification method:** Extend CLI fixtures beyond the existing resolver
    assertions, prove no transport file is created on rejection, and retain
    valid one-shot completion behavior.
- **T-002.2 — [IMPLEMENTATION] Recheck previously sealed provisioning retries**
  - **Finding IDs/status:** F-005 verified, source trace; category Error handling.
  - **Severity:** Medium.
  - **Evidence:** `scripts/task-admission.mjs:118-123` reads the latest revision,
    checks only candidate-byte equality, republishes and exits 0 with `reused:
    true`. It bypasses guards and the final `checkAdmission` at `:144,166-168`.
    `currentContracts()` at `:88` validates today's package, not this seal's
    workload or baseline declarations. A changed `scripts/validation-steps.mjs`
    with the same draft/key therefore returns success although the next
    `checkAdmission` deterministically rejects its old workload hash
    (`scripts/lib/task-admission.mjs:70-73`). Changed referenced catalog status
    can likewise be missed because the strict guards are not rerun.
  - **Scenario/uncertainty:** Retrying interrupted publication after a workload
    update reports reused admission rather than the required supported amendment.
    Subsequent proper checks/dispatch still fail closed. This finding is a false
    provision-success/recovery contract, not evidence of a workload bypass.
  - **Acceptance criteria:** Sealed retries establish applicable admission and
    declaration validity before claiming success; drift gives an actionable
    amend/recovery error without consuming another ID or rewriting history.
  - **Verification method:** Isolated manifest/catalog drift and same-byte retry
    cases; verify unchanged claims/revisions and valid interrupted publication
    recovery. Do not inject failures into the live ledger.

### T-003 — [IMPLEMENTATION] Preserve the governing contract of already sealed tasks

- **Finding IDs/status:** F-004 verified, source trace; category Compatibility/data integrity.
- **Severity:** Medium.
- **Evidence:** `.agents/skills/failure-gate/references/gate-maintenance.md:27-41,68-69`
  explicitly says a later pin update does not invalidate old tasks; in-flight
  tasks retain their sealed contract until supported amendment. In contrast,
  `scripts/lib/task-admission.mjs:63-66` compares every sealed revision's
  contracts to **current** pins and rejects inequality. Contract snapshots
  written at `scripts/task-admission.mjs:155-163` are not consulted. The resolver
  calls this check at `scripts/lib/tier-lock-check.mjs:79-83`, so the denial
  reaches CLI, exported selection, focused and broad dispatch. Local admission
  documentation `:71-75` also describes mandatory amendment for changed contracts:
  that implementation description does not override the canonical preservation rule.
- **Scenario/uncertainty:** Owner-authorized prospective contract maintenance
  updates source and pins while an unrelated task is still sealed under the old
  intact package. That task cannot continue unchanged under its original rules;
  it is told to amend. This is distinct from correctly rejecting unpinned source
  tampering. The condition is verified by source, not a pin mutation or observed
  in-flight incident. Availability of every older handler/snapshot is not assumed.
- **Acceptance criteria:** New tasks use current pins; supported existing seals
  use their actual preserved contract mapping without forced migration.
  Missing/corrupt historical mapping fails only dependent work with a precise
  limitation. Explicit amendments preserve identity/history. Retain full-package
  integrity, wrong-tier rejection and current contract tamper checks.
- **Verification method:** Owner-authorized gate-maintenance fixtures with
  package A task, prospective valid package B pin/source, unchanged A execution,
  explicit A-to-B amendment and missing/corrupt A snapshot. No live pin or
  historical seal mutation for testing; no native approval adapter.

## Other candidate dispositions and uncertainty

| ID | Category; status; severity | Exact current evidence and realistic scenario | Disposition / remaining gap |
|---|---|---|---|
| F-006 | Recovery/integrity; **unverified**; Medium provisional | CLI writes revision before snapshots (`scripts/task-admission.mjs:153-165`), reused provision skips snapshot creation (`:118-123`), and checkAdmission does not read snapshots (`scripts/lib/task-admission.mjs:54-81`). Interruption during snapshots could leave unusable preservation evidence while byte checks succeed. | No injected interruption or actual missing snapshot observed. Related recovery acceptance belongs with T-002.2 and historical snapshot acceptance with T-003; investigate there before proposing an additional repair. Do not assume fsync/crash durability from atomic rename. |
| F-007 | Compatibility/control boundary; **unverified**; Medium provisional | `scripts/lib/tier-lock-check.mjs:79-85` preserves structural selection for unmarked/unreserved legacy paths. A copied plan without markers/claim can take that branch. | No proof this is an unintended supported current caller: `docs/validation/task-admission.md:5-12` expressly preserves legacy meaning and prohibits marker removal. Not a verified security bypass; ordinary Agent compliance is required. Existing #2088 discusses broader cutover but is not installed policy. No new fix proposed. |
| F-008 | Workload applicability; **unverified**; Medium provisional | Workload hash covers only `scripts/validation-steps.mjs` (`scripts/lib/task-admission.mjs:70-73`), not all scripts/package dispatch it calls. A called checker could change without that file changing. | No specific demonstrated coverage-reducing change/caller identified. The executor must reassess materially changed workloads; a universal source fingerprint is not required. Related evidence applicability is within #2211/#2213; no duplicate implementation task. |
| F-009 | Completion evidence; **blocked**; Medium provisional | Evidence helper at `scripts/lib/tier-lock-check.mjs:115-137` checks command/status only; repository references outside tests were not found. Platform completion implementation is unavailable as repository source. | Cannot verify platform use of this helper or task/target association from its tests. #2211 owns evidence-format/caller investigation; do not infer host enforcement, add hooks or require a separate verifier. |

Stable IDs are audit-local. F-004 and F-005 retain encounter-order identities even
though the task tree groups F-005 with its admission-CLI owner.

## Historical comparison and duplicate avoidance

Read-only native searches covered admission, gate upgrade, baseline guards,
completion/plan, empty guards, stale context, sealed revisions and retry handling;
full plan #2088 was retrieved. Search results are scoped evidence, not a claim
that every historical task was exhaustively enumerated.

- **#2088 — Tier 1: Apply Failure Gate v4** remains an older draft. It already
  discusses transactional lifecycle, ownership and versioned completion broadly.
  Link it as historical related work rather than creating another broad upgrade.
  Its SQLite coordinator, native approval/decision adapters, exactly-three-retry
  rule, new completion authority and writer-coverage requirements are **not**
  installed policy. In particular, current Unified prohibits custom native
  approval admission. Do not execute that draft unchanged as this report's fix.
  T-001/T-002/T-003 are narrow current-contract proposals, not adoption of v4.
- **#1403 — Stop malformed task plans from passing validation guards** is merged.
  Source now fixes the old prefix/repair collision, common placeholders and N/A
  shape; those old findings are not revived. F-001/F-002 concern different
  still-reachable empty/unquoted inputs. Older duplicate/placeholder proposals
  are historical overlap, not authorization for current work.
- **#1377 — Lock completion to declared tier** and **#2068 — Make registered task
  validation honor its selected plan** are merged. Current source selects exactly
  one matching command. F-003 is the producer/preflight gap, not a claim that
  these completed selection fixes are absent.
- **#1869 — Reject impossible baseline report dates before automation consumes
  them** already owns baseline report-date handling; retain that draft rather
  than inventing duplicate coverage here.
- **#2210 / #2211 / #2213 / #2214** own runtime cleanup, result evidence,
  codegen recovery and remote parity respectively. Follow their interfaces,
  not their broader implementation scope.
- No active narrowly matching task was found for T-001, T-002 or T-003 in the
  targeted searches. Any published follow-up remains reviewable, not authorized
  repair or a retrospective local binding.
- One dedicated follow-up batch published **#2222 — Reject incomplete task
  declarations** (T-001, F-001/F-002), **#2223 — Reject stale admission success**
  (T-002, F-003/F-005), and **#2224 — Keep sealed tasks on their governing contract**
  (T-003, F-004). Complete descriptions fit the 4,000-character limit and passed
  both scoped draft guards without allocating identities. These are material
  gate-maintenance proposals with normal regression coverage, not admitted
  product work or a second completion run. The one-shot batch is consumed.

## Checks and limits

### Executed

1. Read-only source/caller/test/contract searches and native task searches;
   baseline version/content inspection; clean initial tracked working tree.
2. Supported initial provision: both strict guards PASS, revision 1 / fast.
3. Supported pre-implementation `check` with correct supplied context:
   both strict guards PASS and admission `ok: true`. These positive checks do not
   exercise any negative finding above.
4. Resolver selected exactly `["test-fast"]` with the admitted context; the
   supported `completion` producer queued that context. Single registered run
   **`1bEsPiQDYq8TCA0mjXcUj` FAILED**, exit 1, duration 51.852 seconds.
   Its log identifies sealed task `1b988dba-423e-47cf-9c43-fa59c8032e35`,
   revision 1, fast. It passed 22 of 44 steps, then failed
   **`public-repository-boundary`** at
   `scripts/test/public-repository-boundary.test.mjs:2158`:
   `artifacts/api-server/src/__tests__/newUserWebhook.test.ts: credential-shaped assignment`.
   No matched value is reproduced here. The remaining 21 steps, including
   typecheck/lint, were skipped by fail-fast and are not passing evidence.
   Log: `.local/state/workflow-logs/1bEsPiQDYq8TCA0mjXcUj/validation.shell.exec.0`.
5. The flagged file and scanner are outside this report's diff; the initial
   tracked tree was clean. That is contextual evidence, not an authorized
   baseline ignore or proof of unrelated dependencies. No secret was inspected,
   no isolated retry was run and no provenance waiver is claimed. The documented
   focused route accepts API tests, not this Node boundary check; no supported
   bound diagnostic selector was found for it. No unguarded retry or second broad
   tier was substituted.
6. Proposed follow-up draft checks: both scoped structural guards passed for all
   three complete descriptions before publication. This verifies declaration
   structure only, not delivered repairs or future maintenance acceptance.

**Original revision-1 assessment: FAIL**, not PASS. The original report-only
completion result is preserved above. The owner's subsequent repair authorization
and supported revision-2 amendment authorize exactly one standard completion run;
this is not an unapproved retry under revision 1. That run also failed, at a
different step, as recorded below. Neither revision has a passing broad result.

### Authorized blocker repair and amended delivery

The source match is the existing **published Svix known-answer vector**, explicitly
identified as public fixture data in the test, not an environment credential.
Revision 2 extracts its unchanged literal into `SVIX_KNOWN_ANSWER_KEY` at the same
case and assigns that constant to the test environment, as the suite already does
for its synthetic default key. It does not encode, split or alter the key, remove
the public known-answer case, broaden scanner exemptions, or change production
configuration. The unchanged signature and request bytes remain independent
known-answer inputs; real-route assertions still require status 200, `received:
true`, no outbound notification and no event row.

This equivalent fixture-only change is non-material test/guard work; its
Regression Guard declaration is self-satisfying, not a claim that the audit's
proposed material gate repairs have coverage. The existing boundary scan supplies
source acceptance and the existing known-answer case supplies preserved behavior.
Both are part of revision 2's standard workload. Baseline catalog remains version 1
with zero records. No API behavior change requires an API baseline spot-run.

#### Revision-2 execution evidence and remaining blocker

- Resolver returned exactly `["test-standard"]`. The supported completion route
  queued revision 2, and the runner log confirms the same local identity,
  **revision 2, bound-tier standard** before workload dispatch.
- Registered run **`0We4Khw0P-vSVc5k06YKT` FAILED**, exit 1, duration 91.574 seconds.
  Its observed child run is `335b4379-d3a1-49e6-b463-5a0bc21c64bc`; terminal
  evidence records **33 passed, 1 failed, 22 skipped** out of 56 steps.
  Logs:
  `.local/state/workflow-logs/0We4Khw0P-vSVc5k06YKT/validation.shell.exec.0`
  and `validation-runs/335b4379-d3a1-49e6-b463-5a0bc21c64bc.log`.
- **`public-repository-boundary` PASSED** (12.2 seconds), confirming the owned
  source blocker is resolved with the scanner unchanged. Typecheck and API-spec
  typecheck also passed. **`lint` FAILED**, exit 2: ESLint 8.57.1 could not load
  `eslint-plugin-react-hooks@7.1.1` because its installed
  `zod-validation-error@3.5.4` does not export `./v4`.
  The package link and lockfile agree on that resolved dependency. Neither
  dependency declarations nor lockfile were changed by this task. This is
  evidence of the current blocker, not an authorized baseline ignore.
- Fail-fast skipped the owning API test step and `failure-gate-contract`, among
  the 22 remaining steps; the broad run therefore does not verify the published
  vector or the admission fixture suite.
- A bounded, admitted focused API check then used revision-2 context:
  `node scripts/task-admission.mjs focused .local/tasks/1b988dba-423e-47cf-9c43-fa59c8032e35.md -- --runTestsByPath src/__tests__/newUserWebhook.test.ts --testNamePattern 'accepts the published Svix known-answer wire fixture through the real route' --runInBand`.
  **PASSED: 1 suite, 1 test, 22 tests skipped**, 4.4 seconds, exit 0.
  This executes the exact preserved known-answer case and its real-route/no-side-
  effect assertions. It does not establish the other 22 tests or a standard PASS.
- No browser test, additional broad retry, dependency repair, gate repair or
  baseline change was performed. The lint dependency chain is outside the narrow
  fixture-only amendment and requires separate authorization and supported
  amendment before changing it or authorizing another broad run.

**Revision-2 local assessment: FAIL.** The original blocker repair has passing
boundary and focused-route evidence, but the required completion run failed at
lint. The owner's subsequent dependency-repair authorization and revision-3
amendment do not erase either failed result or create a baseline waiver.

### Authorized lint dependency repair

Revision 3 adds the exact override
`eslint-plugin-react-hooks@7.1.1>zod-validation-error: 4.0.2` to the root package
and generated lockfile. The plugin's source imports `zod-validation-error/v4`;
registry metadata for 4.0.2 supplies that export and supports the installed Zod
major. The app's direct `zod-validation-error@3.5.4` consumer remains unchanged.
No global override, lint rule, runtime source, tier workload or gate contract was
changed.

The package manager initially also proposed an unrelated Vite downgrade while
regenerating the lockfile. Those unrelated hunks were restored exactly to their
prior state before installation. Final lockfile changes are only the scoped
override, new 4.0.2 package/snapshot and the lint plugin's dependency edge.
`pnpm install --frozen-lockfile --ignore-scripts` accepted that graph without
resolution and relinked the dependency.

The existing `scripts/test/parts-id-dependency-contract.test.mjs` now checks the
exact scoped override, rejects a candidate missing it, resolves React Hooks from
the installed `eslint-config-expo` context, and requires that
`rules["rules-of-hooks"].create` is a function. The real require is not caught or
skipped: the prior missing-export graph fails at plugin loading. This supplies
normal recurrence coverage at the responsible dependency boundary; standard's
existing lint step additionally exercises its normal invocation.

A bounded, explicitly authorized module-load probe ran after revision-3 admission
preflight and passed: Expo's actual lint plugin loaded; its required export
resolved under `zod-validation-error@4.0.2`; the app's direct consumer still
resolved under `zod-validation-error@3.5.4`. This probe is not a suite PASS or
terminal completion result.

#### Revision-3 terminal evidence

- Resolver selected exactly `["test-standard"]`; the supported completion
  transport and runner identify the same local task, **revision 3, bound-tier
  standard**. Registered run **`B3I0_HUx0fET0w1RcR6hN` FAILED**, exit 1, duration
  106.594 seconds. Its observed child is
  `02665be8-af27-40f0-977a-f40b52b7d21b`.
  Logs:
  `.local/state/workflow-logs/B3I0_HUx0fET0w1RcR6hN/validation.shell.exec.0`
  and `validation-runs/02665be8-af27-40f0-977a-f40b52b7d21b.log`.
- The final tier report records **33 passed, 1 failed, 22 skipped**, 56 steps.
  **`parts-id-dependency-contract` PASSED** (0.4 seconds); its output explicitly
  confirms the scoped override and actual Expo plugin loading. This executes the
  new detecting declaration/load assertions, not merely their presence.
  **`public-repository-boundary` PASSED** again (14.4 seconds), and typechecks
  passed. The revision-2 focused known-answer pass remains applicable because
  revision 3 changes only the lint-toolchain dependency and its contract, not the
  API fixture or runtime graph.
- **`lint` FAILED**, exit 1 (37.3 seconds), now after plugin loading and application
  analysis. ESLint reports **195 problems: 191 errors and 4 warnings**, including
  `react-hooks/refs`, `react-hooks/set-state-in-effect` and `react-hooks/purity`
  diagnostics in application screens, contexts and hooks. For example, the log
  identifies `contexts/AppContext.tsx:494`, `hooks/useMapAnchors.ts:47` and
  `hooks/usePersistedCollapse.ts:26`. These files and lint rules were not changed.
  Diagnostics are observed lint failures, not source-verified user-visible bugs
  or an authorized baseline waiver. Application refactoring/rule changes are
  outside this amendment.
- Fail-fast again skipped the remaining 22 steps, including API suites and
  `failure-gate-contract`. No additional broad run, rule suppression, dependency
  change, application repair or separate review was attempted after this result.

**Final local assessment: FAIL; owner-directed administrative closure.** Both
owner-authorized blocker repairs have direct passing evidence, and revision 3's
normal guard is delivered and executed. No required broad workload has passed.
After the remaining application lint failures and coverage limits were disclosed,
the owner explicitly selected **Close with failed validation**. Accordingly, close
the native task administratively while preserving this FAIL assessment, all three
failed broad runs, the passing repair checks, scope amendments and three
reviewable proposals. No further validation run or application refactor is
authorized by that choice. Application lint diagnostics need separately scoped
work, not an automatic expansion of this admission audit. Native closure is not
local task-tier PASS, a baseline ignore or proof of full audited-path coverage.

During closure, synchronization with main found independent repairs at both
authorized blocker boundaries. The merged fixture keeps main's frozen
`publicProviderExample` object and published source URL; this task's
`SVIX_KNOWN_ANSWER_KEY` now references its unchanged key. The merged dependency
contract keeps main's real Zod-error formatter assertions as well as this task's
scoped-declaration negative control and `rules-of-hooks.create` assertion.
Main's major-scoped React Hooks v4-compatible override is retained alongside this
task's exact parent/version pin; the direct application declaration remains
unchanged. Conflict markers were checked and both changes were retained. No
workload was rerun after this source reconciliation: preceding run evidence is
historical, not a new merged-snapshot PASS. The owner-directed administrative
FAIL disposition remains unchanged.

### Existing assertions inspected, not independently executed

- `scripts/test/task-admission.test.mjs:52-82`: provision retry identity,
  missing/stale resolver context, wrong tier and exclusive one-shot transport.
- `:83-114`: plan tamper/restore, repair entrypoints preserve damaged sealed
  bytes, failed amendment preserves revision, explicit tier amendment and
  rejection of old resolver context.
- `:115-128`: reference-only unpinned contract drift rejects; failed reservation
  recovers with the same retry claim. This is **not** a test of successful
  prospective pin advancement, failed snapshot publication or drifted sealed retry.
- `scripts/test/failure-gate-contract.test.mjs:206-262,294-320`: exact headings,
  common placeholders, N/A forms, legacy-tier repair, malformed **backticked**
  baseline and self-satisfying forms. These do not cover empty normal values or
  malformed unquoted ownership labels.
- `:325-389`: tier matching, one selected command and terminal matching-command
  evidence checks. Fixtures do not establish host completion wiring.
- `scripts/validation-steps.mjs:259-274` places `failure-gate-contract` in
  **standard**, importing the admission fixture at
  `scripts/test/failure-gate-contract.test.mjs:17`. Neither owning suite is
  claimed as executed merely because fast contains related runtime/static contracts.

### Skipped and coverage limits

No audit-finding repair, admission contract-pin update, baseline edit, archive
rewrite, ledger fault injection, remote dispatch, process-kill probe or workspace
restart was attempted. Only the explicitly authorized equivalent public fixture
refactor and lint dependency/contract-assertion repair extend the audit scope.
The focused API case and lint module probe do not exercise the audited admission
boundaries. No unguarded admission-negative diagnostic route was invented.
Deterministic traces are sufficient verification for the five bounded findings;
executed negative coverage remains future work. No broad result certifies every
audited path. An isolated passing retry would establish intermittency only, not
provenance.

### Revision-bound requirement-to-delivery handoff

Plan ID `1b988dba-423e-47cf-9c43-fa59c8032e35`, original revision 1 and supported
amendments 2 and 3; full-package contract pins above. Classification: original
audit/equivalent test refactor self-satisfying; revision 3's material lint-toolchain
compatibility component uses normal coverage. Each amendment preceded its affected
implementation and both use standard; original seals and failures remain intact.
No application runtime behavior changes. Separate read-only verification
**not selected**.

| Requirement | Planned evidence | Actual delivery | Gap/disposition |
|---|---|---|---|
| Map real admission and selection | Current caller/contract traces | Enforcement map above | Host/editor interception explicitly not claimed |
| Inspect existing rejection coverage | Named existing assertions | Inspected cases/limits above | Owning standard suites not independently run |
| Reviewable findings, no speculative fixes | Source-verified ledger and tree | Five verified findings; four other candidate dispositions | Repairs remain separate proposals |
| Original report-only workload | Sealed revision-1 fast selection and terminal run | Run 1bEsPiQDYq8TCA0mjXcUj FAILED at public-repository-boundary | 22 passed, 1 failed, 21 skipped; preserved, not recast as PASS |
| Authorized blocker repair | Revision-2 self-satisfying declaration; existing boundary scan and Svix real-route case | Public key extracted unchanged; boundary passed; focused exact case passed (1 suite/1 test) | Original seal preserved; standard run failed lint (33 passed/1 failed/22 skipped); no broad PASS |
| Authorized lint dependency repair | Revision-3 normal declaration; scoped pin/missing-pin assertion, actual Expo plugin loading and standard lint | Parent-scoped 4.0.2 installed; direct app consumer unchanged; new dependency contract executed and passed | Normal lint loads but reports 191 application-source errors/4 warnings; standard failed (33 passed/1 failed/22 skipped), not PASS |
| Administrative closure | Explicit owner direction after disclosure of failed validation | Owner selected Close with failed validation | Preserve local FAIL; do not rerun, waive failures or expand application scope |
