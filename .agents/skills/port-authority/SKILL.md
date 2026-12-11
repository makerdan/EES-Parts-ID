---
name: port-authority
description: Runtime hygiene for Replit apps and other supported hosts. Use for EADDRINUSE, stale or orphaned processes, blank previews, conflicting or hung validation, workflow-capacity problems, and prevention during setup. Default to read-only port discovery, managed service lifecycles and a single local lease only for actual conflicts. Advanced reclaim, named resources, priorities and reentry require explicit scope and their real capabilities. No Failure Gate, new validation tiers or separate Heavy skill is required.
---

# Port Authority — Core Runtime Hygiene

## 1. Scope and authority

One canonical skill, with a small default contract and optional advanced controls.
Use **audit**, **prevention**, **repair**, or **definition/package authoring** according
to the user's request. Authoring/installing a skill definition does not implement
its app contract, activate scripts, change workflows or start validation.

Core covers port/process discovery, managed service lifecycles, actual resource
conflicts, finite execution and safe owned-work cleanup. It does not supply a task
registry, approval system, validation tiers, baseline-ignore catalog, diagnostic retry
policy, completion service, automatic reclaim, scheduling or remote coordination.

Respect the actual adopted validation contract: Failure Gate Unified when adopted,
otherwise the verified existing host policy. Do not install Unified merely to use
Port Authority or create a second execution authority. Unknown governing policy
blocks dependent execution, not independently permitted read-only discovery.
No named companion skill is an ordinary prerequisite.

When Unified governs execution, use its provisioned ID, sealed approved plan and exactly
one adequate assigned tier. Run applicable Port Authority checks through that tier's
supported supervised steps; do not introduce another tier, bypass admission or create
another approval system. Port Authority control-readiness labels are not Unified task
completion states, and package checks alone never establish a task's tier PASS.

Use the adopted pre-implementation preflight and supported amendment routes;
Port Authority adds no Start interceptor, plan editor or admission authority.
Complete unadmitted proposals may follow the governing draft-publication route;
runtime process identities and capability checks are not planning-admission tokens.
An adequate authorized plan needs no gratuitous amendment. A post-Start change
uses the host's actual revision/seal/binding route, not an in-place sealed edit.
Pause affected work when a gap is found; establish safe quiescence or use the
supported authorized cancellation route before changing an active run's plan,
binding, limits or resource configuration. A plan amendment is not permission to
restart services, reclaim processes or clear leases, and grants no retroactive
authorization. Do not stop unrelated work.

Read [the core runtime contract](reference/runtime-contract.md) before implementing,
adapting, testing or activating runtime controls. Read
[advanced controls](reference/advanced-controls.md) only when those features are
requested or an audited dependency needs an explicitly approved extension.
Use [symptom guidance](reference/symptom-guidance.md) only for the affected symptom.

Use canonical `.agents` sources and the full applicable reference closure.
An authorized original package may be the source for new definition installation;
do not treat a runtime mirror, alternate definition or remembered prompt as authority.
Choose routine programming methods within approved boundaries without a coding diary.
Material scope, safety, permissions, budgets, acceptance or protected-plan changes
require their actual amendment route and affected-evidence renewal.


## Capability selection — choose only applicable controls

This is one skill, not three installations or validation tiers:

| Capability group | Selection rule | What can block it |
|---|---|---|
| Basic runtime hygiene | Relevant read-only discovery, managed lifecycle guidance and actual health contract | Unknown ownership/routing, denied tool access or unsupported platform |
| Conflict serialization | Demonstrated shared mutable resource or scarce-resource conflict | Missing finite containment, incompatible lease state or unsupported host admission |
| Advanced controls/recovery | Explicit feature scope and genuine required capabilities | Missing exact reclaim authority, attestation, reentry/resource support or safe recovery |

Record selected controls and their real dependencies before implementing. A blocker
propagates only to dependent work. A requested conflict cannot be marked resolved
merely by deselecting serialization. Independent basic controls may still be delivered.
Installing a definition or reviewing scope does not require host acceptance runs.

The bundled Linux engine is one implementation, not a portable host API. Discover
Node/Linux/proc/filesystem/supervision support before selecting it. Reuse an actual
audited host equivalent only when it meets the applicable outcomes. Do not weaken
the outcomes, invent a provider, strip production flags or assume a wrapper supplies
containment. A template-denied inventory stays denied; separately permitted host
read-only inspection can report observations without claiming the template passed.

## 2. Audit the affected boundary

Before affected changes, establish only the relevant current evidence:

- Actual listeners, process incarnations, ownership/ancestry and supervising service.
- Authoritative service ports, preview/proxy routing and managed lifecycle commands.
- Actual validation aliases/hooks/callers and shared ports, files, database or other
  resources when contention is involved.
- Workflow inventory and real capacity evidence when a limit error is involved.
- Actual startup/health contract and relevant failure observations.

Names, bare PIDs, truncated listings and port numbers alone prove neither ownership
nor permission to stop work. A free port is an observation, not a reservation.
Unreadable or incomplete discovery is **unknown**, not free or safely stopped.
Continue independent authorized work when one boundary is blocked.

Before stopping a service, signaling processes or cutting over live callers, explain
the consequence and obtain genuine authorization for the exact disruption; reuse
existing approval only when it covers that action. Do not restart unrelated work,
kill editors/supervisors, erase uncertain locks or change production unasked.

## 3. Managed services and ports

Use the host's real named managed lifecycle for persistent services/watchers.
Do not use `nohup`, ad-hoc detached shells or workflow proliferation to evade limits.
Finite validation is a bounded job, not a persistent service.

Match configured service ports to actual bind and preview routing. Multiple services
must not accidentally inherit the same port. Prefer correcting startup/lifecycle
ownership to repeatedly clearing listeners. Stop/restart an exact managed service
through its supported authorized host interface; verify old ownership ends and the
intended service becomes healthy before saying the conflict is repaired.

Default `scripts/free-ports.mjs [--dry-run] PORT...` is **read-only inventory**.
It cannot reclaim an existing listener. Busy targets remain protected; missing
attestation/reclaim adapters do not block this ordinary unmarked inventory.
Only `NODE_ENV=production` or `REPLIT_DEPLOYMENT=1` marks production; both deny.
`REPLIT_ENVIRONMENT=production` is set in ordinary Replit development workspaces and
names the platform, not a deployment. It never denies and needs no exception.

Unmanaged/orphaned targets needing signals require the advanced reclaim contract,
or a separate genuine host recovery route under its own scope. Core never makes a
local manifest or an action flag sufficient authorization. Failure Gate Unified's
bounded owned-child cleanup is not permission to reclaim pre-existing processes.

When workflow capacity is actually scarce, reserve slots for persistent services
and use the verified finite-job route for tests. Consolidate only authorized affected
commands. Discover actual limits, not a universal workflow cap. If removal is followed
by a contradictory capacity error, compare inventory, allow one bounded wait/retry
when appropriate, then report the unresolved host discrepancy; never retry forever.

## 4. Serialization only for real conflicts

Serialize commands that actually share mutable outputs, database state, ports or
demonstrated scarce resources. Suite size or multiple services alone is not a gate.
Independent checks remain independent but retain their finite supervision.

Prefer an existing audited equivalent lock. The bundled core command is:

```sh
VALIDATION_LOCK_TIMEOUT_MS=<approved-queue-ms> \
VALIDATION_LOCK_MAX_HOLD_MS=<approved-execution-ms> \
node scripts/validation-lock.mjs -- <command> <args...>
```

Core uses one outer local lease and unwrapped inner commands. All conflicting aliases,
pre/post hooks, nested runners and workflows must use the **same canonical lock file**.
Record their actual caller-to-lock mapping. The default `global` label is not
hierarchical; different lock files do not coordinate. No blanket lock for unrelated
work. Core rejects named-resource/priority CLI options and inherited reentry.

Inspect the complete allowed command tree before wiring: no daemonization,
untracked remote work or unobservable escapes. The local Linux template is
cooperative supervision, not a distributed lock or hostile-code sandbox.
Missing coverage/containment blocks that safety claim.

Queue, execution and bounded termination are distinct limits. Stale heartbeat,
elapsed hold time, parent exit, a delivered signal or a closed socket never proves
owned work stopped. Retain exclusion on uncertain discovery, journal failure,
surviving work, an interrupted transition or incompatible legacy state. Use the
real authorized recovery route, including the standing recovery below; never
age-delete leases or insert healthy flags.

### Standing recovery of a proven-quiescent lease

The owner pre-authorizes this recovery; it needs no further approval. When a
caller is blocked by a retained lease of the bundled lock, run:

```sh
node scripts/recover-lock.mjs --lock <canonical lock file> \
  --reason "Port Authority standing recovery: <observed block>"
```

It recovers only when quiescence is proven, never by age: the lease is from a
previous boot, or in this boot its owner, watchdog, process group and observed
workload are all gone. It also requires no live `validation-lock.mjs` contender for
that lock, no live transition-mutex owner and no nested lease. It never signals a
process or deletes anything; it moves the lease, stale mutex and temporary writes to
`<lock dir>/lock-recovery/<timestamp>-<name>/` with `recovery.json`.

- Use `--dry-run` first when the block is unclear. Recover only the lock named in
  the block. Never touch waiters, other locks or a project's own ledgers.
- If it reports BLOCKED, stop and report its reason. A live, unknown or corrupt
  state still needs the owner; do not retry with other means or edit the lease.
- Recovery restores the lock, not the interrupted work: that run's result stays
  failed or incomplete. Rerun the blocked check normally afterwards.
- Report the command, its result and the quarantine path.

Boot, PID/start-time, socket inode and lease identity checks protect exact process
ownership and exclusion; they do not authorize task planning or execution. Do not
turn them into workspace receipts or machine-bound Unified admission requirements.
Unified's owner-directed gate-repair route does not authorize uncertain-lease deletion,
pre-existing-process reclaim or service disruption. Conversely, unavailable optional
reclaim authority blocks only work actually dependent on reclaim, not independent
planning, permitted inventory or validation that needs no reclaim.

## 5. Execution, health and acceptance

Use the adopted checked/authorized runner and its required coverage and evidence.
Port Authority neither registers tiers nor grants direct diagnostic execution.
Required finite execution and transitive cleanup apply even without serialization.
Reuse a genuinely verified host supervisor rather than inventing parallel policy;
the bundled lease supplies local safety, not authorization or parent-wide accounting.
Do not widen limits, reset inherited budgets, skip tests or rerun until lucky.

For affected API health probes, test the real routed request against the actual
expected status, JSON media type/body and service-specific healthy fields. Reject
HTML-200, malformed/wrong-service/unhealthy bodies and unexpected redirects.
Requests need real finite cancellation. Static-only apps need no invented backend.
Restart only affected managed services when changed configuration needs it.

Freeze the applicable requirements and expected outcomes before implementation.
Verify actual installed callers/wiring, not file presence, a README, fixtures or a
native Done label. For newly activated controls, obtain two consecutive authorized
host acceptance runs without manual port/process/lock intervention between them.
Under Unified, obtain this evidence through the assigned tier's supported execution
route and existing authorization. These runs are control-activation evidence, not new
tiers, two extra task approvals or prerequisites for unrelated plan publication.
Record raw results separately from assessment; a correct expected denial/nonzero
can pass its case but cannot satisfy a missing implementation or runtime capability.
Keep owned repairs and adopted failure policy intact.

Design timeout tests around observed stages, not assumed startup speed. Replacement
fixtures need finite queue headroom for the predecessor's execution, termination and
release; preserve exact denial/cleanup assertions and uncertain fixture lease state.
Correcting fixture limits does not authorize changing host or assigned-tier budgets.

Report each selected control and caller separately; there is no blanket project
verification inferred from one passing suite. Per control/caller, report **STAGED**, **CORE_VERIFIED**, **ADVANCED_VERIFIED** or
**LIVE_RECLAIM_ENABLED** only for the evidenced scope. Independently report failed,
blocked, not-run and justified-not-applicable checks. Staging and isolated tests
do not prove host activation, validation completion or independent acceptance.

Two acceptance runs are required runtime evidence for newly activated controls,
not a requirement for a separate reviewer. The authorized implementer may obtain
them through the supported route. Separate independent review is optional unless
the owner selects it or an identifiable already-approved requirement calls for it.
Without that basis, record review as "not selected," not pending or blocked, and
do not create a verifier task or require independent approval. Required runtime
checks, safe cleanup and truthful readiness reporting still apply.

When separate review is selected/required, identify that basis and its scope.
A read-only verifier reports findings without edits or workloads. Repair authority,
if separately selected, follows its actual scope; it is not implied by review.
Renew affected separate review after repair only while it remains selected/required.
Never claim earlier evidence certifies changed delivery.
Use canonical Paired Task Orchestration if it is actually selected; do not embed a
second pairing protocol here or automatically create tasks, approvals or hooks.

## 6. Package adoption and migration

Verify the complete source/package manifest and applicable relative links. Inspect
existing scripts/callers before staging; place inactive files outside `.local` and
never overwrite active runtime wiring just to install a definition. Runtime lease
state alone may use disposable `.local` paths. Tests use private fixture directories.

Migrate explicitly: old resource/priority/reentry/reclaim callers need either an
authorized core redesign or the explicit advanced profile and its real dependencies.
The switch selects features, never supplies permission. Preserve lease v2 identity,
retained recovery disposition, historical evidence and the active contract until
authorized cutover. Do not silently change protected plans or every project's copy.

Report the actual source revision, affected controls, changes, caller mapping,
effective limits, tested snapshot, expected/actual results and exact remaining action.
Keep definition delivery, app implementation, independent acceptance and runtime
readiness separate. No automatic skill publication, migration, merge or deployment.


## 7. Adoption identity and capability handoff

Track the full normative contract and executable resources through the actual
project's supported revision mechanism. The package manifest distinguishes normative
instructions, runtime modules, test resources and explanatory material. A core-only
hash cannot identify changed references or engines. The selected content fingerprint
is not authorization, host activation, or evidence of a successful test run.
Preserve earlier snapshots, historical plans, lease formats and recovery dispositions;
a definition revision never grants permission to rewrite live state.

For each selected control record: caller/service, actual shared resource or symptom,
implementation/host capability, governing revision, effective remaining budgets,
expected positive/negative outcomes, observed results, readiness and unresolved action.
Map all transitive conflicting callers before cutover. A staged descriptor is not
installed wiring. Independent health/inventory must not inherit an unrelated lease.

Two consecutive authorized host acceptance runs remain required for newly activated
controls. They must exercise actual participating callers and applicable outcomes
against the same delivered snapshot without manual cleanup between runs. They are
not two additional whole-project tiers or two reviewer approvals. Reuse already
obtained qualifying runs while their relevant inputs remain unchanged. Package
fixture passes, correct production denials and merged task state do not replace
positive activation evidence. Retain the governing host's required workload coverage.

If old callers reclaim processes or use named locks, priorities or reentry, stage
the replacement separately. Choose an authorized core redesign or explicitly
supported advanced migration, with acceptance for that choice. Do not silently
convert cleanup into inventory, hide its failed startup result, or prepend an
advanced flag. Cut over only quiescent approved callers; do not reset leases,
stop services or delete uncertain state as an installation step.


Denials caused only by `REPLIT_ENVIRONMENT=production` were false positives that this
revision removes; re-run the affected acceptance. Other recorded production-denial or
outer-containment blockers are unaffected.
Where no supported equivalent exists, retain the affected staged/blocked status and
name the actual capability needed; no separate approval service or independent
reviewer is a default remedy.
