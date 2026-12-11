# Same-boot cleanup and original-evidence recovery

## Approved scope and design

Owner-directed runner maintenance, approved in the current conversation:
**Use existing supervisor evidence**. No new containment, service, tier,
deadline, canonical skill, admission identity or application change.

The existing Linux subreaper owns the transitive local workload. Its ECHILD
observation remains authoritative only when recorded by that original supervisor.
Process groups, PID absence, operator permission and elapsed time are not
substitutes. Recovery cannot retrospectively establish containment.

Normal error handling must continue cleanup and terminal-publication attempts
within the existing finalizer allowance. Publication failures remain failures.
Persistent errors retain exclusion. Original terminal reaping evidence must not
be rewritten to change an outcome on retry.

Explicit recovery may use the original durable reaping record when final state
publication was interrupted, including nested proof verification. It preserves
all original evidence, uses the existing kernel guard, rechecks exact identity
before release and records recovery with validation success false. Ordinary
acquisition continues to require the existing complete finished/reaped pair.

## Implementation sequence

1. Repair Python exception cleanup/publication without extending deadlines.
2. Extend the existing recovery helper for original reaping evidence, nested
   evidence preservation and exact-request idempotency. Keep missing-reaping
   and replacement-lease denials.
3. Regression hardening: exercise supervisor loss with a live detached leaf,
   authentic complete reaping, interrupted terminal/recovery publication,
   replacement during release, nested resources, repeated recovery and no PASS.
4. Run maintenance checks only in an isolated fixture copy whose leases, proof,
   output and commands cannot access live protected resources. Preserve the live
   incident and report these results separately. Refresh the existing package.

Dependencies: existing Node, Python/Linux subreaper, flock and filesystem.
No new package, external service, environment setting or migration.
Ordinary adequate tier remains standard; maintenance checks are not tier PASS.

## Regression Guard

**Covers:** Publication errors abandon finalization; recovery releases unfinished
descendants, replaces another lease, loses nested evidence, or upgrades an
interrupted validation outcome.

**Test location:** `scripts/test/same-boot-recovery.test.mjs`, integrated into
the existing Port Authority suite.

**What it checks:** Real isolated acquiring wrappers and original Python
publishers; missing ECHILD proof denies release even with absent publishers;
authentic complete reaping permits exact guarded recovery without changing
original evidence; replacement and publication faults preserve exclusion;
repeated recovery is safe; all recovery receipts explicitly deny validation PASS.

## Current incident

Initial reviewed active resource: validation, lease SHA-256
`e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`.
Its root and enrolled nested supervisor both recorded running/null in the
current boot and namespaces, without reaped records. No original workload
containment binding beyond the lost subreapers was recorded. Publisher
interruption is established; the exact external action that ended them is not.
This is not the older two-lease incident described in earlier handoffs.

The current execution is not eligible for the approved original-evidence route.
No workload termination, recovery or validation success is inferred.
No live lease or historical record may be edited by this maintenance.

## Confirmed mechanism and actual repair

The current root and its enrolled child lost their original publishers while
their retained records still said running. No root or child ECHILD record
exists. The accessible evidence cannot distinguish the exact external kill,
host interruption or earlier process failure; no historical cause is invented.
The prior two-lease incident's missing nested publication is separately
documented in the earlier handoffs, not attributed to this new execution.

The source-confirmed remaining defect was the Python generic exception path:
it attempted best-effort termination/reaping and exited 4 without attempting
terminal proof publication, even after successful cleanup. That abandoned
recoverable transient registration, running-state and terminal publication
errors. It now retries original publication while continuing owned cleanup.
The existing exception-path two-grace-interval bound is unchanged, and remains
capped by existing normal and inherited finalizer deadlines. TERM precedes
KILL, including newly discovered descendants; nested shutdown stays cooperative.
Error-path exit remains 4, even if the original command returned zero.

Terminal retries retain the original terminal record/code. They do not replace
a durable zero/nonzero reaping outcome with the exception-handler outcome.
Registration/enrollment errors can complete publication only when the original
supervisor itself observes ECHILD and validates nested proof.

Recovery keeps the original lease/state/reaping bytes unchanged. Under the
existing flock it verifies original ECHILD, exact lease/resource/token and
owner/worker identities, current boot/namespaces, original process termination
and all enrolled nested finished/reaped identities. It snapshots the whole
bounded proof tree and nested resource evidence, syncs a separate recovery
intent, then rechecks evidence and the entire lease before unlinking.
The record explicitly distinguishes incomplete original final-state publication
and sets `validationPass: false`. It never supplies an attempt/step PASS.

An exact repeated request acknowledges the archived intent if the target is
absent. A replacement always denies, including a live replacement owner.
Malformed/partial conflicting archives, unsafe or oversized evidence and
unresolved nested workers remain blocked rather than overwritten.

## Actual verification

Baseline catalog: version 1, zero records; no ignores or owned baseline changes.
Canonical contracts and pins unchanged. Separate verification not selected.

The source-only fixture creates an exact byte-verified copy of the runner and
test dependencies under a new retained private directory. It contains no
application artifacts, installed packages, database settings, secrets, inherited
task/lease/result context or application commands. All commands, leases, queues,
proof and output belong to that copy. The real copied owned-command supervisor
bounds the fixture run and retains kernel descendant containment. Deliberate
negative fixture leases do not enroll as successful outer resource proof.
The original live validation lease is compared before and after the run.
This is isolation of a maintenance fixture, not a second live validation lock.

Two consecutive final runs of:

```sh
node scripts/test/same-boot-recovery.test.mjs
```

each passed **14 cases**, with the enclosing original supervisor exiting zero.
No manual process or lease intervention occurred between runs.
Logs: ignored `generated-artifacts/same-boot-recovery/delivery-1.log` and
`delivery-2.log`. Each isolated copy retains its exact `source-manifest.json`,
original fixture leases/proof and recovery archives. This is maintenance
evidence, not full tier PASS or current-environment lease recovery.

| Requirement | Actual cases and detecting assertions |
|---|---|
| R1 supervisor loss with a surviving descendant | Kill the exact private supervisor; the setsid leaf and command remain alive. Recovery denies, preserves exact lease, and creates neither reaping nor recovery evidence. |
| R2 confirmed complete workload termination | Real original ECHILD with failed command outcome; exact guarded recovery succeeds twice in separate sequences, preserves evidence and admits normal successors. |
| R3 lease replacement during recovery | Inject replacement at archive directory sync with a real live replacement owner. First and repeated requests deny; replacement bytes remain intact. |
| R4 interrupted cleanup/publication | Kill original publisher after durable reaping/before final state for a zero-exit command. Recovery succeeds without altering state or claiming PASS. Transient running/terminal and startup registration faults finalize through the original publisher; persistent terminal failure retains exclusion but is recoverable from original reaping. |
| R4 recovery publication interruption | Archive directory sync fault returns nonzero and retains lease. The exact fault-free retry re-syncs preserved intent and releases safely. Partial/conflicting archive controls still deny without overwriting. |
| R5 nested workers/shared resources | Actual nested acquiring wrappers produce original proof. Corrupted nested finalization denies outer recovery; restoring only fixture-injected corruption permits evidence-preserving recovery. |
| R6 repeats and original outcomes | Concurrent/repeated requests retain a single intent; changed identities/resources and live owners/workers deny. Every recovery record/reply says validationPass false. |
| R7 normal cleanup never hides failure | Cooperative cancellation cleans and releases with failure. Registration fault never dispatches. A zero-exit command with a repaired publication error still returns 4 through the real acquiring wrapper, without rewriting original command outcome. |

The final runs include the pre-existing recovery fixture group: prior boot,
namespace mismatch, legacy/missing/unreadable/symlink proof, wrong hash/token,
missing reason/authorization, live owner/worker, archive write failure,
post-unlink sync restoration, replacement and normal successor controls.

The first fixture attempt used a 350 ms queue wait that could expire during
normal helper startup, before dispatch. It failed with a readiness timeout.
The fixture was corrected to use the existing harness's 5,000 ms queue wait;
no production timeout or coverage changed. Earlier 8- and 11-case passes
preceded expanded coverage and are not the final 14-case evidence.

## Current disposition and next action

Only one canonical active serial resource was found: `validation`. Its enrolled
root and child lack original reaping evidence. No active canonical
`shared-test-results` lease was present. Historical manual-retirement archives
and deliberately retained private negative-test leases were not changed.

The current validation lease remains blocked and byte-identical to the initial
hash above. The repaired route was not invoked on it with incompatible inputs.
No host action, app restart, lease deletion or historical proof reconstruction
was performed. Ordinary validation remains blocked; the application services
were not restarted or stopped.

Official Replit documentation search identifies Command Palette → **Restart
compute** as stopping/restarting the development VM and terminating its processes,
including shell sessions. This is the smallest documented compute-level reset
candidate, rather than an app/workflow restart. It will interrupt all development
services, terminals and validation, discard process memory and disconnect this
session. Save work first. It requires separate owner approval and an actual
supported host action; authorization or a changed boot ID alone is not proof
that it occurred or that the exact retained execution was covered.

No programmatic compute-reset/host termination receipt interface is available
through this runner. Therefore reset and subsequent reconciliation remain
separate from this source repair: confirm actual complete-compute termination
and its applicability to this exact execution before any separately authorized
retirement. Do not manufacture a `reaped.json`, relabel the old run or claim
that reset alone invokes this original-evidence recovery route.

References: [Editor & Tools](https://docs.replit.com/features/editor/editor-and-tools),
[Agent and AI](https://docs.replit.com/help/agent-and-ai),
[Networking and app errors](https://docs.replit.com/help/networking-and-app-errors).

## Remaining limits and rollback

The original supervisor must durably record ECHILD. SIGKILL of all publishers
before that point is still unrecoverable locally; this patch adds no
retrospective containment, cross-boot attestation or remote-work termination.
Missing nested proof or a partial conflicting recovery archive retains exclusion.
The supported bounded archive may refuse oversized evidence without deleting it.

Source rollback restores only the changed runner/helper/tests and uses the
existing publisher to refresh its distribution. Preserve original leases, proof,
recovery intents, admissions, history and any successor state. Never restore an
old lease over a successor. No ledger, identity, binding, tier membership,
canonical package definition, deployment or unrelated cleanup was changed.

## Subsequent cleanup repairs

The separately authorized startup-cancellation and independent sibling-cleanup
fixes, their regressions and current disposition are recorded in
[cleanup-gap maintenance](cleanup-gap-maintenance.md). The results above remain
the historical original-evidence repair results, not acceptance of later changes.
