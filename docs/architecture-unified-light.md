# ARCHITECTURE (Unified Light)

## Purpose and adoption status

**Document revision:** 2026-10-26 — task-plan comparison and simplification of existing systems. This revision updates guidance, not any project's adoption or activation state.

**Use the smallest implementation that provides the required protection for the project's actual work. Add machinery only when an identified need justifies it.**

This document is a lightweight operating standard derived from **ARCHITECTURE (Unified Master).md** and the owner's corrected 17-package collection. Its purpose is to prevent supporting processes from growing into a larger problem than the application work they protect.

**Status: proposed guidance, not yet applied to any project.** Reading or copying it does not modify a skill, waive an existing requirement, activate a capability, or authorize a cleanup. The Master describes the supplied contracts. This document recommends how to apply them proportionately and identifies changes that would require explicit amendment.

Once selected by the owner, use this as concise project guidance—not a new runtime framework, validator, database, approval service, or checklist that demands a separate task for every line.

## 1. The essential rules

1. **Work on the requested outcome.** Do not add a neighboring capability merely because a skill mentions it.
2. **Read the relevant canonical contract.** Use the selected custom source under `.agents` and required references. Do not substitute a runtime mirror.
3. **Reuse what already works.** Prefer existing suites, runners, storage, authorization, and managed services over parallel systems.
4. **Protect actual risks.** Test the behavior that can fail; coordinate resources that really conflict; secure the boundary that handles untrusted data.
5. **Keep blockers local.** Missing optional capability does not block unrelated permitted work.
6. **Ask only for uncovered decisions.** Existing permission does not need a new ceremony, but it must actually cover the change.
7. **Report evidence honestly.** Installed, implemented, tested, accepted, activated, and deployed are different claims.
8. **Stop when the requested result is supported.** Record remaining limitations without automatically expanding the assignment.

These principles mostly restate boundaries already present in the newer core packages. They do not remove precise obligations elsewhere in the collection.

## 2. Minimum sufficient architecture

A project needs only the selected contracts and the implementation its actual operating mode requires.

| Concern | Lean default | Expand only when |
|---|---|---|
| Skill source | One selected canonical package and clear source guidance. | A real shared distribution requirement justifies a supported projection pipeline. |
| Planning | A complete reviewable scope using the actual task surface. | Adopted policy requires additional declarations or supported revision records. |
| Validation | Existing meaningful checks through the supported runner. | A material coverage gap requires adding or amending checks. |
| Regression protection | A concrete assertion in the owning suite; reuse adequate coverage. | A genuinely different failure boundary needs another case or harness. |
| Runtime | Managed services, finite commands, scoped cleanup. | Actual shared-resource conflict requires serialization. |
| State | Existing safe project mechanisms. | Required durability or concurrent writing cannot be met by them. |
| Reports | One useful handoff referencing existing evidence. | Distinct consumers or obligations genuinely need another artifact. |
| Review | Executor assessment and required checks. | The owner selects separate review or an identifiable existing obligation requires it. |

“Lean” does not mean memory-only storage for durable authority, no authentication, no cleanup, or accepting a test that misses the failure. It means meeting the necessary outcome without speculative machinery.

An existing FGU installation still needs its unique identities, sealed plans, single-tier binding, baseline handling, bounded execution, and honest completion. This document does not replace them with an informal checkbox.

## 3. Select skills by the job

| Need | Use | Do not automatically add |
|---|---|---|
| Understand which skills are applied | List Skills | Tests, repairs, a tracking database, or an installation backlog. |
| Clarify an ambiguous skill request | Skill Application Router | A universal routing gate or reviewer engine. |
| Execute governed application work | FGU, if adopted | A central approval service or machine identity requirement. |
| Repair material existing behavior | Regression Guard, if adopted/required | A test of a test or duplicate recurrence case. |
| Diagnose a process/port problem | Port Authority | Advanced reclaim, named-lock scheduling, or unrelated service shutdown. |
| Add help or protected analytics | App Support Ops, selected mode | Every other support mode, telemetry, AI, or restart controls. |
| Investigate a defect | Appropriate Bug, UX, or React audit | All three audits or automatic implementation. |
| Inspect remote validation | CI Validation Parity | Workflow triggers or settings mutations. |
| Change remote validation | Install GitHub Actions | Visibility changes, deployment, or duplicate jobs. |
| Handle uploads | Chunk It, within its actual current scope | Separate services merely because the design has separate roles. |
| Add Poe | Poe Setup | A universal AI framework; current required fallback still applies. |
| Work on Dan-owned Clerk auth | Clerk For Dan plus current platform guidance | Guessed ownership, dashboard instructions, or alternate credentials. |
| Propose genuine later work | Follow-Up Tasks | Suggestion quotas, current-scope escape tasks, or a substitute API. |
| Clean proposed backlog | Task Triage | Changes to active work or physical task-record deletion. |
| Revise skill wording | Actual canonical source and authorized change scope | Silent policy changes disguised as shortening or invented authoring ceremonies. |
| Resolve skill-source conflicts or existing distribution tooling | Canonical Skill Sources (`skill-mirror-sync`) | Universal mirror synchronization or a new prerequisite for ordinary skill use. |

Skill Install Confirmation is retired for new work and is absent from the corrected archive. Do not recreate its automatic second-task requirement. Skill Compression is also absent; that omission does not establish retirement of any independently adopted project obligation. Specifically approved historical obligations still need their proper disposition.

## 4. Before adding complexity

Use these questions as reasoning aids, not a new mandatory form:

- What concrete current failure or requirement does this addition address?
- Why can the existing mechanism not meet it?
- What is the smallest change that would work?
- What will need ongoing storage, cleanup, credentials, recovery, testing, or maintenance?
- Which evidence will establish success, and when will we stop?

If the answer is only “another project uses it,” “it might be useful later,” “the package includes it,” or “it will make the architecture complete,” do not add it by default.

### Prefer existing mechanisms

Prefer one owning test suite to a one-test workflow; one current source to duplicate active definitions; supported test discovery to unnecessary workload rewrites; managed service restart to homemade process management; and isolated outputs to global serialization where isolation actually removes conflict.

Do not require a new abstraction to wrap one straightforward operation unless it protects a demonstrated boundary or materially simplifies existing code.

### Scrutinize these additions

New services, databases, queues, registries, background scanners, synchronization jobs, approval receipts, platform adapters, and recovery engines need a concrete reason and covered scope. They are not forbidden, but they are never the default consequence of installing a skill.

The same applies to instruction-only complexity: multiple competing status files, mandatory reviewer tasks, repeated approval prompts, and overlapping checklists can make a project harder to operate even without adding much code.

## 5. Ordinary task workflow

### Step 1 — Establish scope and context

Read enough current code and project guidance to understand the actual requested change. Identify the execution environment. Distinguish a read-only investigation, definition update, application change, and gate maintenance.

### Task-plan comparison — part of existing preflight, not another gate

When selecting a task for execution, briefly compare its plan with the current implementation, governing canonical contracts, and this document:

- **Still needed?** Check whether the work is already complete, superseded, or duplicated.
- **Still accurate?** Check relevant code, dependencies, selected skills, and actual execution capabilities.
- **Proportionate?** Identify unnecessary infrastructure, repeated checks, or unselected optional capabilities.
- **Still authorized?** Identify changes to scope, protections, workload, or acceptance that need an amendment.

Use the smallest appropriate outcome:

| Finding | Action |
|---|---|
| Current and proportionate | Proceed through existing admission. No rewrite, extra approval, or separate report is needed. |
| Stale wording or references; meaning unchanged | Reconcile through the supported plan-update mechanism. Preserve seals and bindings; even a textual edit may require resealing under the actual contract. |
| Material change needed | Present the smallest amendment and its consequence before affected execution. Use existing authorization when it already explicitly covers that change. |
| Work already complete or superseded | Report the existing evidence and reconcile the task through authorized native mechanisms; do not reimplement or fabricate completion. |

Review drafts as they are selected, not the entire backlog before any task can proceed. Do not interrupt active work merely to apply a new document; address concrete conflicts affecting that work through its existing change process. Merged tasks are evidence, not rewrite targets.

This is Agent judgment within normal planning/preflight. It creates no reviewer task, approval service, readiness flag, native Start interceptor, or requirement to review unrelated tasks. Do not manufacture a conflict to justify rewriting a sound plan. Light does not override an approved task or canonical contract.

### Step 2 — Prepare only applicable obligations

Use existing authorization where sufficient. If RG applies, name the recurrence, test, and assertion or a supported exception. If FGU applies, prepare the complete draft and intended adequate tier; admit it through the real local route before implementation.

A proposed test need not already exist. A planned test must be delivered and run before its protection is claimed.

### Step 3 — Implement narrowly

Change the responsible boundary. Avoid unrelated refactors, optional modes, new providers, and project-wide migrations. Necessary directly related corrections remain in scope only when the authorization covers them.

### Step 4 — Validate sufficiently

Run the actual required workload through the supported route. Extend existing test discovery where suitable. Reuse unaffected passing evidence when applicable; reassess evidence affected by changed inputs.

Do not run every skill's acceptance routine for every application task. Conversely, “Light” is not permission to omit a bound check or PA's required acceptance for a newly activated runtime control.

### Step 5 — Deliver and stop

State what changed, what passed, what remains unknown, and whether activation/native status remain separate. Use supported completion tools where available. Do not resume an old executor merely to change a board label.

Suggest later work only when it is genuinely separate, useful, and allowed by the actual publication route.

## 6. Blocked-task workflow

### First identify the kind of block

| Observation | First remedy to consider |
|---|---|
| Older worker has stale runner or policy | Supported synchronization, or scoped owner-authorized handoff. |
| Plan/binding/declaration mismatch | Supported preparation or amendment. |
| Gate code or instructions are defective | Owner-directed gate maintenance. |
| Required platform operation is unavailable | An actually supported alternative, or report the platform limit. |
| Complete authoritative state is missing | Bounded recovery search, then explicit restoration/deferral/continuity decision. |
| Optional capability is unavailable | Leave it disabled and continue independent permitted work. |
| A required application check fails | Diagnose and repair, or explicitly amend/defer scope; do not call it optional after the fact. |

### Keep the repair proportional

Fix one responsible layer before designing another. Do not repeat project-wide activation because a worker is stale. Do not create a new authority service because an existing task record is hard to update. Do not repeatedly request an inaccessible checkpoint after a bounded search has been exhausted.

State the smallest actionable blocker: which prerequisite is missing, which operation depends on it, and what supported action would resolve it.

### Stop conditions

Stop when the authorized result is established, further available checks are unlikely to change the decision, a real capability is unavailable, or the next step would exceed scope.

For unresolved work, report one of the truthful outcomes supported by the governing contract: blocked, incomplete, failed, delivered with acceptance deferred, or administratively closed. Do not fabricate PASS.

## 7. Main and isolated execution

Support the execution locations the owner actually needs. Main-only is not universally required; isolated operation is not universally required; supporting both does not automatically require arbitrary concurrency.

Prefer the simplest supported arrangement that preserves:

- Correct contract/runner/dependency delivery.
- Unique identities and current plans where FGU applies.
- Safe ownership and coordination of shared mutable resources.
- Honest result return associated with the actual task and revision.
- Relevant durability and continuation guarantees.

Database reachability is not worker authorization. A copied main capability file is not proof of safe delegation. A fresh subprocess is not a workspace restart. A local lock is not cross-clone coordination.

Do not add machine-bound workspace receipts, a remote ledger, or new infrastructure merely to obtain an observation. Current FGU already allows scoped environment evidence and does not universally require an unavailable workspace restart.

An explicit owner-selected acceptance requirement remains binding until amended. Record an unavailable or waived observation as such, never as passed.

## 8. Runtime safety without a process-management platform

Use existing managed lifecycle controls. Discover actual ports and owners before acting. Restart only affected authorized services.

Use a lease only for actual conflicts, and make conflicting callers share the same real exclusion mechanism. Do not lock unrelated commands merely because they are large or run in the same project.

Keep finite supervision and safe cleanup even when no lock is necessary. Preserve uncertain lease state; never “fix” it with age-based deletion or a fabricated healthy marker.

Advanced reclaim remains off unless explicitly needed and genuinely supported. Cleaning up a child created by the current run is not the same operation as killing a pre-existing process.

PA's two qualifying consecutive host acceptance runs remain required for newly activated controls under its current contract. They do not apply to every definition update, Help feature, or ordinary task.

## 9. Evidence and documentation limits

Use enough documentation to make the work understandable and recoverable—not enough to simulate a second task-management system.

Prefer a single handoff that references existing records and states:

```text
Scope:
Execution environment:
Changes delivered:
Required checks and observed results:
Activation state:
Unresolved limits:
Native task status, if different:
```

This is a concise presentation aid, not a replacement for FGU records, RG's requirement map, or any other actual required evidence.

Avoid unsupported percentages, copied logs without interpretation, duplicate decision ledgers, and repeated summaries of the same result. Preserve useful raw evidence where required, but do not expose credentials or private runtime material.

Tests present, tests run, tests passed, and behavior verified are different statements. Label each accurately.

## 10. Simplify existing systems

Preventing new complexity is only half the job. Existing machinery should also be reassessed when there is a concrete maintenance burden, obsolete dependency, duplicated responsibility, or unresolved migration. This document **does not authorize deletion or runtime changes**.

**Historical approval establishes why something was built, not that it must remain forever.** Preserve historical evidence while making explicit, authorized amendments to current obligations. Do not silently waive an existing requirement; equally, do not turn preservation of the record into a permanent prohibition on simplification.

### Separate the protection from the mechanism

Ask what outcome is required, who currently depends on it, and whether the present implementation is still the smallest sufficient way to provide it. Safe execution may be necessary without a priority scheduler. Canonical instructions may be necessary without a synchronization service. Meaningful regression coverage may be necessary without a separate verifier task.

These are reasoning examples, not findings that any named implementation is removable. Existing runtime, concurrency, persistence, and authorization guarantees must remain satisfied unless their scope is explicitly amended.

### Make one bounded disposition

Inspect only the selected subsystem and its relevant consumers. Use existing code, configuration, task history, and evidence; do not build an inventory service.

| Disposition | Meaning |
|---|---|
| Retain | A current requirement and real consumer justify the mechanism. No expansion follows automatically. |
| Simplify | Preserve the required outcome using a smaller existing or supported mechanism. Name what will change and what remains protected. |
| Retire | The selected mechanism is no longer required by the established scope and consumers. Identify necessary authorization and affected integrations. |
| Defer | A named uncertainty prevents a safe decision. State the missing evidence or owner decision and stop that dependent work. |

A missing configuration value does not prove a subsystem is unused. A matching filename does not prove active use. Unknown consumers justify a scoped uncertainty—not speculative replacement infrastructure or an endless search.

### Carry approved simplification through to completion

1. Establish the candidate's current requirements, callers, state ownership, and actual maintenance burden.
2. Propose the smallest change, protection retained, any requirement needing amendment, and a proportionate rollback or recovery path. Obtain only authorization not already covered.
3. Through supported routes, change the approved mechanism and reconcile its active imports, commands, tests, validation registrations, and instructions. Retire obsolete tests only with their obsolete behavior; preserve coverage for surviving protections.
4. Reconcile directly affected draft tasks so they cannot recreate the retired machinery. Do not mutate active or historical tasks outside their authorized lifecycle.
5. Run the required affected checks, report the reduction and remaining limits in one useful handoff, and stop.

Installing a newer skill definition alone does not finish migration of older callers. Conversely, a simpler replacement should not acquire new services, authorities, or reporting layers merely to make the transition look complete.

Preserve historical plans, identities, reservations, seals, bindings, and evidence. Specifically approved obligations remain binding until properly amended. Do not reset authority, delete uncertain locks, change task statuses, activate capabilities, or clean generated state by implication. Never archive secrets or platform-private contents into tracked files.

Keep useful historical material clearly historical; do not leave retired instructions active in discovery paths. A short scoped plan and final handoff are sufficient unless an actual governing contract requires more. No separate retirement framework, recurring scanner, approval gate, or mandatory task batch is introduced.

## 11. What is already allowed, and what needs amendment

### Already supported by the supplied newer core contracts

- Complete unadmitted draft proposals followed by execution-time admission.
- Gate maintenance outside the gate's own ordinary task admission.
- No automatic independent reviewer.
- No universal workspace-restart prerequisite when unsupported and not otherwise required.
- Environment comparison before assuming main needs repair.
- Owner-authorized execution handoff with one executor and reconciled conflicts.
- Capability-scoped runtime safety and scoped blockers.
- Bounded recovery search and explicit unresolved history.
- Administrative closure distinguished from passing validation.
- Definition installation distinguished from implementation and activation.
- Reusing adequate coverage and existing mechanisms.
- Direct canonical-source selection without workspace projections or synchronization infrastructure.
- Evaluating existing source-distribution tooling for scoped retention or authorized retirement, rather than installing it universally.

These are not new waivers created by Light.

### Requires explicit reconciliation or policy amendment

| Proposed simplification | Why it is not automatic |
|---|---|
| Retire an existing project's synchronization pipeline or old synchronization gate. | The corrected source-selection skill permits scoped retirement, but real consumers, ownership, state, and authorization must first be resolved. |
| Remove surviving automatic install-confirmation instructions. | Collection retirement is established, but project consumers and historical obligations still need checking. |
| Add a simpler bounded-small-upload mode. | Chunk It's current trigger and durable contract do not explicitly provide that exception. |
| Make Replit AI fallback optional for a limited Poe route. | The supplied Poe skill requires that fallback for implemented chatbot routes. |
| Simplify the CI installer's visibility/setup ceremony. | The supplied installer makes its visibility decision mandatory. |
| Reduce any specific accepted workload or runtime acceptance requirement. | Light cannot silently weaken an adopted task binding or control contract. |

These are candidates, not instructions to change all projects now. Choose only those that address an actual project need.

## 12. Copyable project adoption prompt

Keep one owner-selected master copy and an explicitly selected project copy, identified by revision. Reference it briefly from the project's existing instruction surface. Updates to the master do not silently amend project obligations; reconcile relevant differences when deliberately updating a project. Do not build synchronization or enforcement infrastructure for this document.

Use this prompt when introducing or updating Light in a project. Adoption of compatible guidance is separate from operational cleanup.

```text
Adopt the attached ARCHITECTURE (Unified Light).md as this project's
proportionality guidance. Read relevant current canonical .agents contracts
and project instructions. Master is explanatory context, not another gate.

I authorize saving the selected Light revision and adding concise compatible
guidance to the existing instruction surface. Do not alter canonical skills,
application code, workloads, runtime activation, task states, or history.

As tasks are selected, compare their plans with current implementation,
contracts, and Light during existing preflight. Proceed unchanged when
compatible; use supported amendments for stale text and obtain approval
for uncovered material changes. Do not gate work on a backlog-wide review.

For existing complexity, inspect only concrete relevant candidates and
recommend retain, simplify, retire, or defer with a named reason. Operational
cleanup needs scoped authorization; preserve protections and historical
evidence rather than automatically preserving every old mechanism.

Report specific conflicts and the smallest amendment before changing them.
No new framework, synchronization, reviewer, scanner, activation gate, or task
batch. No deployment or resuming old executors. Report guidance changes,
actual checks, and remaining decisions concisely, then stop.
```

This prompt is deliberately limited. A later authorized cleanup or skill revision should name its exact targets rather than authorize indiscriminate removal.

## 13. Everyday instruction for an Agent

```text
Keep this work proportionate. Apply only the canonical skills and modes relevant
to the approved outcome. Reuse existing application and validation mechanisms.
Do not introduce infrastructure or process merely to make the architecture
look complete. Preserve actual security, data-integrity, admission, runtime,
and evidence obligations.

Compare the selected task with current implementation and contracts during
existing preflight. Do not recreate already completed work or obsolete
machinery. Reconcile stale plans through supported routes; do not add a gate.
For authorized simplification, preserve necessary protections, reconcile
active consumers and affected drafts, and retain history as history.

If blocked, identify the exact failing prerequisite and the smallest supported
remedy. Continue independent permitted work. Ask only for a decision not already
covered by authorization. Report unavailable behavior honestly rather than
inventing capabilities or weakening checks. Stop when the requested outcome
is supported, with remaining limitations clearly stated.
```

## 14. Final boundary

A lightweight system is not one with fewer truthful protections. It is one with fewer unnecessary dependencies, duplicated authorities, speculative features, and repeated ceremonies.

The Master explains the collection. The canonical skills retain their detailed contracts. This document helps the owner and Agent keep the implementation appropriate to the project—and makes proposed simplifications explicit rather than accidental.

**Source basis:** the supplied archive identified in the Master's source inventory. No project changes, skill revisions, deployments, or activation operations were performed to produce these documents.
