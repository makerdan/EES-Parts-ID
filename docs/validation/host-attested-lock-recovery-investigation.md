# Host-attested lock recovery investigation

## Decision

**No supported local recovery path was established for an uncertain retained
validation lease.** Existing Linux facilities can contain **new, explicitly
enrolled** work, but none of the observed facilities supplies a durable,
authoritative association between an old lease and the complete owned workload
after its sole supervisor/evidence publisher is lost.

This is a completed investigation, not recovery, implementation admission,
historical cleanup confirmation, or validation PASS. No recovery command or
adapter is delivered. Future implementation or operational use needs separate
review and authorization. No broad tier, workflow restart, service stop, admission,
seal, binding, baseline, or validation-record change was performed.

## Source and scope

- Inspection date: 2026-11-11 UTC; first runtime probe at 02:43:25 UTC.
- Starting source: `1d9a700095b69ffeb579d8f8634eee949c91e2b7`; clean worktree.
- Read the current serial lock, guarded helper, Python subreaper, owned-worker
  module and proof verifier, plus containment/finalization/interrupted-recovery
  handoffs and the relevant private fixture contracts.
- `docs/validation/safe-resume-delivery.md`, listed in the assignment, does not
  exist in this checkout. Repository search found no `safe-resume` reference.
  No missing policy was invented to replace it.
- Existing release requires matching private `finished` and `reaped` documents,
  exact lease/token/owner/worker identity, current boot identity and termination
  of the original worker; never-dispatched reservations are a separate case.
  An old/missing coordinator only triggers consideration, not cleanup proof.
- Existing subreaper `waitpid`/ECHILD evidence is valid only while that owning
  supervisor remains available to reap and durably publish it. The critical
  helper has no host-attestation fallback.
- Historical owner-directed closure in the interrupted-recovery handoff does
  not create missing technical evidence. That history was not changed.

Only source documents were read about historical ownership. The investigation
did not enumerate, open, rewrite, unlink, or signal retained validation leases,
worker records or historical processes.

## Authoritative documentation consulted

Retrieved current pages on 2026-11-11. Conclusions use the specific documented
semantics below, not the mere existence of a generic Linux feature.

| Source | Relevant guarantee and limit |
|---|---|
| [Linux cgroup v2, core interface and delegation](https://docs.kernel.org/admin-guide/cgroup-v2.html) | Fork inherits cgroup membership. `cgroup.kill` targets the whole subtree, handles concurrent forks, and is protected against migrations during killing. `cgroup.events` `populated=0` means no live processes in that subtree, not that an arbitrary historical workload was enrolled or never migrated out. Delegation containment depends on migration permissions. |
| [pidfd_open(2)](https://man7.org/linux/man-pages/man2/pidfd_open.2.html) | A descriptor refers to a particular task; poll reports its termination/reaping. It does not report descendant termination. Opening a PID later is not resurrection of a lost descriptor or guaranteed recovery of the original incarnation. |
| [PR_SET_CHILD_SUBREAPER](https://man7.org/linux/man-pages/man2/PR_SET_CHILD_SUBREAPER.2const.html) and [wait(2)](https://man7.org/linux/man-pages/man2/wait.2.html) | Orphans reparent to a living ancestor subreaper. ECHILD concerns the caller's children; an unrelated replacement cannot adopt arbitrary old work by setting itself as a subreaper. |
| [PR_SET_PDEATHSIG](https://man7.org/linux/man-pages/man2/PR_SET_PDEATHSIG.2const.html) | Parent-death signal is not inherited across fork, refers to parent-thread death, and does not supply tree-wide completion attestation. Already-dead ancestors can precede configuration. |
| [PID namespaces](https://man7.org/linux/man-pages/man7/pid_namespaces.7.html) | Namespace-init death sends SIGKILL to namespace members. This is prospective membership containment, not enrollment of arbitrary already-running descendants or a durable historical lease receipt. |
| [Replit Workflows](https://docs.replit.com/features/workspace-tools/workflows) and [Editor & Tools](https://docs.replit.com/features/editor/editor-and-tools) | Documents command execution, ordering, and Run/Stop. The inspected page bodies do not specify per-worker incarnation identity, complete owned-descendant enrollment, post-supervisor-loss attestation, or a durable restart-bound cleanup receipt. |

Replit documentation search asked explicitly about per-worker cgroup delegation,
termination attestation after supervisor loss and restart evidence: it returned
no relevant documentation. A second search found the workflow/editor pages above.
The search summary's suggestion of process orchestration is **not** treated as
a guarantee. Fetched page bodies, before embedded site metadata, describe UI
lifecycle controls only. This is bounded evidence of **no identified supported
interface**, not a claim that Replit has no internal containment infrastructure.

## Bounded read-only runtime observations

Python probes read only `/proc/self/{cgroup,mountinfo,status}`, namespace links,
specified cgroup control metadata/events, and known system-manager socket paths.
They did not traverse unrelated workloads or read process environments/secrets.
Each shell inspection had a finite tool deadline; no registered tier was invoked.

| Observation | Actual result |
|---|---|
| Kernel/identity | Linux `6.18.62`, x86_64, UID 1000 |
| Security limits | `CapEff=0000000000000020`, `NoNewPrivs=1`, `Seccomp=2`; no effective CAP_SYS_ADMIN |
| Mounts | `/sys` read-only; `/sys/fs/cgroup` is a read-write cgroup2 mount |
| Shell membership | `/user.slice/shell.slice/shellexec-<invocation>.scope`; different invocations have different scope names |
| Cgroup permissions | Root directory, `cgroup.procs` and `cgroup.subtree_control` writable by UID 1000. Root `cgroup.kill` owned by UID 65534, inaccessible for writing. Current shell scope and user/shell slice controls, including `cgroup.kill`, writable by UID 1000. No writes to those existing control files were attempted. |
| Existing events | Root/current ancestor scopes report `populated 1`, `frozen 0`. These are not historical ownership or cleanup evidence. |
| Service manager | `systemctl` and `systemd-run` not on PATH; `/run/systemd/system`, system D-Bus and UID-1000 user bus paths absent. Slice/scope names alone do not establish an accessible systemd lifecycle API. |
| Individual kernel identity | `os.pidfd_open(os.getpid())` succeeds; descriptor closed immediately |
| Namespace permissions | Private `unshare --pid --fork true`: exit 1, operation not permitted. Private `unshare --user --map-root-user --pid --fork true`: exit 0. Each subprocess bounded to 5 seconds. No namespace of existing work was entered. |

Writable metadata alone did not establish cgroup usability; the private experiment
below established that narrower fact. The observed writable common ancestors also
mean same-UID cooperative workers can potentially move outside a chosen subgroup.
They are not a protected, host-exclusive attestation boundary.

## Candidate assessment

| Candidate | Exact incarnation / descendants | Supervisor/coordinator loss | Restart and permissions / false positives | Decision |
|---|---|---|---|---|
| Existing durable subreaper finalization | Exact local binding plus genuine ECHILD publication covers cooperative adopted descendants | Coordinator loss can be handled by a surviving subreaper; loss before final publication leaves unknown evidence | Same-UID cooperative proof, current-boot check; missing/corrupt/foreign-boot proof denied | Existing supported normal path only; cannot reconstruct lost proof |
| pidfd | Excellent identity for an already-open single task; no tree ownership | Worker pidfd becomes readable while detached leaf remains alive, demonstrated below | Descriptor can be deliberately handed to a living trusted custodian, but loss of all holders/reboot has no durable receipt; reopening an old numeric PID is unsafe | Not a containment attester |
| Private cgroup v2 subtree | Complete membership requires enrollment before dispatch and prevention/accounting of all escape/migration; directory path alone is reusable | Kernel subtree survives fixture supervisor death; surviving leaf remains populated; subtree kill plus terminal events works in fixture | Available here, but shared UID can write common-ancestor migration controls; no immutable host-issued lease-to-cgroup generation binding, trusted custodian or durable restart history exposed. Zero on an empty/unrelated/recreated group is a false positive for an old lease. SIGKILL write alone is not completion. | Useful prospective primitive, not the full recovery capability |
| Private user + PID namespace | Init-death guarantee covers processes enrolled in that namespace, not older arbitrary work | Prospective namespace can survive coordinator loss via living init; init loss triggers kernel killing | Creation works with user namespace, not direct PID namespace. Not a host-wide privilege grant. Namespace handle/membership must be bound and retained before dispatch; no durable historical mapping or reboot attestation | Cannot retrofit historical containment; creation-only probe, no namespace teardown guarantee claimed from a fixture |
| PDEATHSIG / process groups / snapshots | Parent signal or group membership is not a transitive ownership set; setsid can escape a group | Parent exit or empty group can coexist with a living detached descendant | Catch/ignore/registration races, PID reuse, permissions and inaccessible `/proc` cannot become release authority | Rejected as standalone evidence |
| Workflow Stop / workspace restart / changed boot ID | No documented per-worker immutable identity or complete ownership receipt in inspected public surface | UI status does not establish exact descendant cleanup | Restart may replace only a scope/namespace/executor; a changed boot ID has no authenticated mapping to the prior ownership domain. No restart was performed. Permission-denied/unknown host results remain unknown | No supported attestation identified |

No kernel snapshot or elapsed interval was promoted to cleanup proof. Inaccessible
or unavailable facilities fail closed. Remote/provider work would additionally
need its own authoritative ownership/termination evidence; local cgroups cannot
attest it.

## Private fixture evidence and regression boundary

Classification: investigation and pure diagnostic fixtures; no production behavior
changed. Regression coverage is self-satisfying at the existing real guarded
release and successor-dispatch boundary, not a new recovery policy.

Executed once:

```text
python3 docs/validation/fixtures/host-containment-investigation.py
```

Outer shell bound: 90,000 ms. Each release/successor subprocess: 15 seconds.
Successor queue: 150 ms, heartbeat 50 ms, stale threshold 100 ms.
Fixture coordinator/worker/leaf lifetimes and cleanup are finite (3-second
readiness/cleanup waits, 30-second inert worker/leaf safety lifetimes).
All paths are generated by the fixture: temporary private leases and one fresh
child cgroup **under the executing shell's own scope**. No caller-supplied path
or live recovery mode exists. The harness is a private subreaper and uses pidfds
for exact fixture identity. Only its private supervisor and subtree are signaled.

Actual results, exit 0 for this diagnostic program, **not validation PASS**:

| Fixture observation | Actual boundary outcome |
|---|---|
| Missing coordinator; absent original worker PID; elapsed lease age; missing proof; corrupt proof; unavailable host attestation | Six separate cases: actual guarded release exit 4; actual serial-lock successor exit 3; lease bytes unchanged; no successor marker |
| Killed private supervisor, detached leaf alive | Supervisor pidfd reports terminal; leaf pidfd remains nonterminal; original process-group snapshot empty; private cgroup reports `populated 1` |
| Surviving descendant and empty original group | Two additional real release/dispatch denials, same unchanged-lease/no-successor assertions |
| Completed private subtree cleanup | Actual private `cgroup.kill` followed by `cgroup.events populated 0`, leaf pidfd terminal and adopted-leaf wait/reap. This is the positive **kernel primitive** control, not positive host recovery attestation. |
| Empty cgroup without bound proof | Ninth release/dispatch denial: release 4, successor 3, unchanged lease and no dispatch. Even actual completed fixture cleanup cannot authorize an unattested lease release. |

The unavailable-attestation case exercises the **actual existing boundary with no
provider/evidence**, not a mock provider returning a fabricated success. The same
boundary still refuses release after real cgroup cleanup. No candidate met the
full recovery evidence contract, so there is intentionally **no positive lease
release or successor dispatch control** and no synthetic terminal proof.

Temporary negative-control files and the confirmed-empty private cgroup were
disposed of. No uncertain real worker lease was created or removed. These fixtures
are not wired into a tier, do not activate runtime controls, and make no claim
about missing historical finalization. No screenshot/app test applies.

Additional finite checks: two namespace-creation subprocesses above; `git diff
--check` produced no errors. No registered fast/standard/standard-plus/heavy tier
ran, and no historical failed/skipped result was relabeled.

## Required external support and future boundary

For the retained uncertain workload, a real host facility must already possess:

1. A trustworthy, immutable association between the **original** lease/token,
   owner and worker incarnations, and an exclusive host containment generation,
   established before dispatch. PID, start ticks and boot identity alone cannot
   reconstruct an unrecorded complete descendant set.
2. Enforcement covering every owned descendant despite double-fork, setsid,
   reparenting and supervisor/coordinator death, with no unaccounted migration,
   remote execution or new dispatch during terminal confirmation.
3. An authorized exact-scope terminal operation and independently retrievable
   completion evidence. Permission denial, partial cleanup, unreadable scope,
   lost receipts, or uninterruptible work must remain uncertain.
4. Durable generation-specific evidence across task/workspace/host restart,
   including which old containment domain was actually destroyed. A reused path,
   different boot ID, output line, workflow exit or absence is insufficient.
5. A separately authorized guarded transition that consumes only that authentic
   evidence while preserving unrelated leases and historical records.

No such existing provider or retrospective binding was identified here. Merely
adding a cgroup launcher now cannot attest earlier work. Host-owner evidence
about the original containment domain is required; if it was never recorded,
this investigation cannot recreate it. No local recovery implementation is
recommended on the evidence available.

Follow-up guidance reviewed. Existing interrupted-recovery/downstream ownership
remains unchanged; no duplicate continuation, speculative host service, recovery
implementation, or second validation task is proposed.

## Reproducibility fingerprints

SHA-256, as inspected/exercised:

```text
d651f3c02f08616a4682d09b3119d7e22e0c924172ca6500fb0a4fb9e45660e9  docs/validation/fixtures/host-containment-investigation.py
297a6038da64a3566fb292ae564287b6032f6d8c6a9a016bc19241ae4924a762  scripts/serial-lock-critical.mjs
066bc15802601088ffebfb24742172dfe933064c4850be29b4c92b525306c53a  scripts/serial-lock.mjs
cad7f594829f00e7e4eef367c41accb3de797047ce26af7b9c88ce3a325eb5d9  scripts/owned-worker.py
1e376a9179e327ef8cd61f75c86e34d1009a40e9b28b7599a9fac77e8dd7bdeb  scripts/lib/owned-worker.mjs
c5b546274df9a9e799e24626f0df13fb2a5e3c4bbf80f64eae947484fd8c38ee  scripts/lib/worker-proof.mjs
```
