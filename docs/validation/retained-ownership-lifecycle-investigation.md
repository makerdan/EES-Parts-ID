# Retained validation ownership across environments

## Finding and disposition

Investigation completed on 2026-11-11 UTC for Task #2355. **The storage boundary
is verified; the specific transport/interruption event is not.** Lease-associated
worker evidence lives under the project filesystem's `.local/` directory, not
solely in a process or kernel lock. It can remain visible in a different execution
environment. The available records do not distinguish restart/resume from a
snapshot or isolated-task copy, nor identify who stopped the original supervisor.

The assignment's F-001 observation remains historical evidence, not a statement
of this checkout's current state. At inspection the active validation lease was
absent and the matching owner-312/worker-605 record was **finished**, not running.
Its separate reaped record was present. Neither this difference nor the reported
completion of #2354 establishes what happened between the two observations.
No recovery operation was performed here. F-003 remains **unverified**, Medium
provisional; do not turn the transport hypothesis into an implementation defect.

`test-fast`: **NOT RUN** for this investigation, as explicitly allowed by its
read-only maintenance scope. No live admission or tier PASS is claimed. A retained
log independently records a failed fast run; it is not this investigation's run.

## Scope, contracts and evidence method

Starting HEAD: `d676092ccfa5fba3ae23ac02d19cda5ac0f58c82`; initially clean worktree.
The only delivered change is this report. The supplied native draft and
`.local/tasks/task-2355.md` agree. No identity, seal, binding, baseline, runtime
record, process, workflow or application was changed. Maintenance exception:
canonical Failure Gate Unified `references/gate-maintenance.md`.
Regression Guard: verification-only **self-satisfying**, with the evidence
comparisons below; separate verification not selected.

Full normative file hashes were recomputed, not just core skill hashes:

| Contract | Package-relative sorted manifest digest | Independent project runtime pin, also recomputed |
|---|---|---|
| Unified, bounded-recovery-and-maintenance-acceptance | `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b` | `cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135` |
| Regression Guard, portable-enforcement-and-full-contract-revision | `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3` | `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4` |

Both manifests and `docs/validation/admission-contracts.json` matched. Their
different encodings are intentional: the runtime pin uses ordered repository
paths from `scripts/lib/task-admission.mjs:12–35`. Baseline catalog parsed as
version 1, zero records; no failure was ignored.

Bounded read-only shell probes read named project records, public `/proc` boot
and namespace metadata, and visibility of the two PIDs. No process environments,
secrets, private platform databases, signals, tier dispatch, restart or lifecycle
experiment were used. Local output paths below are evidence locators, not claims
that ignored files will be delivered with this report. Hashes identify the
observed bytes; timestamps are filesystem metadata, not authenticated events.

## Evidence-linked timeline

| Time/order | Evidence | Fact and limit |
|---|---|---|
| Earlier historical maintenance | [Safe resume delivery](safe-resume-delivery.md#observed-maintenance-checks-before-recovery), especially lines 76–84 and the subsequent recovery amendment | Reports a background stop ending an owner and cleanup supervisor before finalization. That historical example concerns owner 69952/worker 70005, **not** 312/605. It proves a previously reported failure mode, not this incident's cause. |
| Earlier recovery research | [Host investigation](host-attested-lock-recovery-investigation.md), [recovery handoff](stale-lease-recovery-handoff.md), [operator boundary](stale-lease-recovery.md) | Reuse #2335/#2342 conclusions: no identified authenticated cross-boot continuity API; PID absence and boot mismatch are not cleanup authority. Their fixture results are not fresh tests or historical cleanup evidence here. |
| Assignment observation, capture time unavailable | `.local/tasks/task-2355.md`, What & Why | F-001 reported active lease owner 312, worker 605, running/code null, different boot, absent PIDs, no reaped record. Exact earlier lease bytes/hash and event journal are not supplied; do not reconstruct them from a later worker record. |
| 2026-11-11 12:48:51.643218 UTC, recorded mtime | Worker directory listed below, `state.json.go` | Empty dispatch barrier exists. Its mtime does not identify when a fork/snapshot occurred or certify actual dispatch chronology. |
| 12:55:10.281857 / .287199 UTC, recorded mtimes | Same directory, `reaped.json` / `state.json` | Current bytes say reaped/finished, code 0. Records match on all fields except phase. They record owner 312/start 52060 and worker 605/start 52423, boot `c0cf9e0e-de31-4c83-85f3-77aa1d60e0c7`. No provenance chain ties this later observation to a particular cleanup/recovery event. |
| 15:15:01.470235 UTC, recorded log mtime | `.local/state/workflow-logs/WO92wdZN_5_vJ6GAnJPJI/test-fast.shell.exec.0` | 167-line retained log contains a **terminal failure**, not merely an abrupt truncation. Fast declares 45 steps; fails at validation-runtime-contract, skips port-authority-contract and subsequent steps. The log lacks the lease token/owner incarnation needed to bind it to 312/605. |
| 15:30:18 UTC inspection and subsequent bounded probes | `/proc/sys/kernel/random/boot_id`, namespace symlinks, named worker files | Current boot `9f708251-b895-4573-bd93-c5ac19ba6a2f`; PID namespace `pid:[4026532691]`, mount namespace `mnt:[4026532541]`. Recorded namespaces are `pid:[4026532609]`, `mnt:[4026532606]`. PIDs 312/605 absent; active `.local/serial-validation.lock` absent; persistent guard exists. This is observation in this isolated checkout only. |

The worker directory is
`.local/serial-validation.lock.workers/1c669df546dce88eec8b3e68c005803e77ba60d53d1380355fd9136de8445eac/`.
Exact observed SHA-256:

```text
534c21297d2ce594724fbb94a0a11de9c557ced4679c3fe2d28dd0883c7b5df7  state.json
18d7302a5a7bebc9cffb1769fea0ce68a5f80a87d8ab08351e142bf599663c46  reaped.json
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  state.json.go
816216141831f5a9829b688bfd6c4b53d6b5a0fdd4e0eca08201992c84eb785e  retained test-fast log
```

Two other retained workers also have numeric PID 605 but different owners,
start ticks and boots. They were excluded from the incident correlation.
Numeric PID equality alone would produce a false match.

The log's nested API preflight assertion says “invocation A cleanup must not
remove invocation B's pending evidence”; the outer assertion expected timeout
124 but received 1. Its terminal report says FAILED, with 122 seconds execution
against 900 seconds budget. This does **not** demonstrate host interruption or
supervisor termination. No retry, fix or baseline classification was attempted;
intermittent-assertion work remains with #2352. A code-0 retained worker cannot
be used to relabel this code-1 log: they are not proven to be the same invocation.

## Verified mechanism and unresolved alternatives

| Boundary | Source evidence | Supported conclusion |
|---|---|---|
| Durable placement | `scripts/serial-lock.mjs:268–281`; `scripts/lib/owned-worker.mjs:24–45,84–89` | Canonical lease and token-addressed worker directories are project-local `.local` files. Lease evidence is deliberately retained even after success. |
| Publication | `scripts/owned-worker.py:23–48,135–160,191–222` | Atomic synced records publish running, then reaped before finished after ECHILD. Loss before final publication can leave running state; storage/discovery failure also cannot be equated with cleanup. |
| Exclusion | `scripts/serial-lock-critical.mjs:85–101`; `scripts/lib/worker-proof.mjs:36–57` | Ordinary reclaim requires matching finalized records and current boot. Current prior-boot finished bytes do not satisfy that validator. No validator/recovery command was invoked against them. |
| Version-control boundary | `.gitignore:83–85`; `git check-ignore` and `git ls-files` on the exact paths | Files are ignored and untracked. That establishes Git behavior only. |
| Publishing boundary | `.replitignore:1–8` | `.local` is excluded from deployed images. No task-copy or restart filtering contract follows from it. |
| Environment transition | Current boot/namespaces differ from retained record | Prior-environment evidence is present in this project filesystem. Persistence versus transport cannot be distinguished from these bytes. |

Possible histories remain distinct:

- **Restart/resume with persistent storage:** compatible with changed boot and old
  bytes; no restart event/old-to-new runtime association was available.
- **Snapshot/fork inheritance:** compatible with documented isolated project
  copies and the current task context; no source snapshot manifest, copy
  timestamp, exclusion rules or source-runtime identity was available.
- **Supervisor killed before publication:** compatible with the earlier running
  observation and a known historical failure mode, but no signal/exit receipt
  exists for this exact worker. Later finished bytes are not evidence of that kill.
- **Later finalization or another snapshot selection:** compatible with differing
  earlier/current observations, but no event links them. Do not infer #2354
  mutated these particular files from its task status.

These alternatives can coexist: copying state does not itself explain why the
source state was unfinished. No evidence establishes that the earlier source
workload was globally dead while the copied lease was blocking.

## Authoritative platform documentation

Public documentation was searched and page bodies fetched on 2026-11-11:

| Source | Documented behavior / limit relevant here |
|---|---|
| [Task system](https://docs.replit.com/core-concepts/agent/task-system), [Task lifecycle](https://docs.replit.com/features/agent/task-lifecycle) | Accepted tasks run in isolated project copies; reviewed changes can be applied to main. No inspected guarantee identifies the copy's runtime-state inclusion policy or maps old lease owners to destroyed execution domains. |
| [Checkpoints and rollbacks](https://docs.replit.com/features/version-control/checkpoints-and-rollbacks) | Checkpoints capture project files and other project state; rollback restores selected state. This does not identify which checkpoint, if any, carried these records or promise process-finalization receipts. |
| [Workflows](https://docs.replit.com/features/workspace-tools/workflows), [Console](https://docs.replit.com/features/workspace-tools/console) | Workflow ordering and Stop controls are documented. Sequential ordering concerns that workflow, not global task-copy fencing or durable descendant cleanup across runtimes. |

Searches specifically included task-copy exclusions, `.gitignore`,
`.replitignore`, restart persistence and descendant termination. No supported
public interface for the missing event-level continuity was identified. This is
bounded documentation evidence, not a claim about Replit's internal systems.
Deployment filesystem advice returned by search was not applied to workspace
persistence: they are different lifecycle surfaces.

## Prevention recommendation, without speculative implementation

The verified prevention boundary is **publishing/retaining owned-run state before
the executing environment is interrupted or its filesystem is reused**:

1. For planned lifecycle changes, prefer allowing the existing bounded run to
   finish. Observe its authentic matching finished/reaped publications and normal
   guarded release in the **source runtime** before treating it as quiescent.
   Do not use a broad shell/compute stop as a substitute for that observation.
2. If cancellation is needed, use only an already supported, authorized
   exact-run cooperative control that leaves the supervisor alive to finalize.
   Stop buttons alone do not supply that guarantee. This report adds no control.
3. Preserve historical worker evidence across source delivery and copies.
   Do not add `.local` deletion hooks, alternate lock paths, age/PID-based
   release, boot-mismatch auto-reclaim, or wholesale copy exclusion that drops
   admissions/history. Same-runtime exclusion and unknown ownership remain intact.
4. Before proposing a transport-specific implementation, obtain supported
   lifecycle evidence identifying the actual copy/restart boundary and its
   state-selection controls. Without it, neither “exclude locks from task copies”
   nor “clear locks on startup” is a verified fix. Existing #2354 owns operational
   reconciliation; #2356 owns ending waits when explicit recovery is needed.

These operational precautions reduce a known loss-of-publisher risk; they do
not guarantee prevention of an involuntary host failure, prove task-copy
filtering exists, or authorize recovery. No new implementation is proposed:
the exact transport defect remains unverified and downstream work already owns
the supported next actions.

## Requirement-to-delivery map and validation limits

| Requirement | Delivered evidence | Disposition |
|---|---|---|
| R1 ownership/log/runtime correlation | Exact retained worker identity, hashes, current boot/PID observation, terminal log and nonmatching PID controls above | Complete bounded investigation; old active lease bytes and event chain unavailable |
| R2 facts versus inference | Timeline and distinct restart/copy/termination alternatives; current state explicitly differs from task snapshot | No invented historical cleanup or causal attribution |
| R3 supported prevention | Source publication/quiescence recommendation; platform documentation limits; existing recovery owners reused | No speculative lifecycle implementation |
| R4 preserve exclusion and history | Only this report added; no runtime mutation, signals, recovery, restart, or bypass | Self-satisfying verification-only scope |
| R5 honest validation | Both full-package pins and baseline read; static source/record comparison; `git diff --check` | `test-fast` omitted by investigation plan; no tier PASS, acceptance or activation claim |

Current `scripts/validation-steps.mjs` includes validation-runtime-contract
before port-authority-contract in fast. That ordering explains omitted coverage
in the retained failure log; it does not justify rerunning either check here.
No app/UI change was made, so screenshot verification is inapplicable.
Follow-up guidance was read; #2354/#2352 and the now-active #2356 cover the
known next actions. No duplicate recovery or speculative transport task is filed.
