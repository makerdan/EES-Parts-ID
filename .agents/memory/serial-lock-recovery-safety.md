---
name: Serial-lock recovery ownership
description: Non-obvious invariants for reclaiming crashed or stale serial-lock holders safely
---

Stale recovery must preserve the original token and ownership evidence under the same kernel guard used for acquisition and release. A stale waiter has no authority to terminate pre-existing work. Same-boot recovery requires compatible original complete-workload reaping evidence or an explicit never-dispatched reservation through the supported route; unknown ownership retains exclusion. Token-mismatched release or heartbeat operations must fail closed.

For same-boot recovery, distinguish interrupted terminal-state publication after original ECHILD from
loss of the supervisor before any kernel termination evidence was recorded.
The former can support explicit evidence-preserving recovery; the latter
cannot be repaired by a replacement supervisor or retrospective containment.

**Why:** The owner approved using existing supervisor evidence rather than
adding future containment that cannot prove historical termination. Recovery
must not conflate missing final-state publication with missing termination
evidence, or fabricate successful validation from either.

**How to apply:** Keep the original records unchanged, validate exact execution,
environment and nested ownership under the existing guard, and record recovery
separately. For same-boot ownership without original termination evidence, stop local recovery and
obtain a separately authorized supported complete-environment termination
boundary; an application restart is insufficient.

The holder's own queue entry must not block stale recovery. Queue precedence should ignore the PID currently recorded as the lock holder; otherwise a crashed or stale holder can leave its queue record behind and prevent the only waiter able to reclaim it from reaching the reclaim path.

Do not infer authority to retire a suspended holder or its queue record from stale heartbeat timing. Any recovery beyond the supported finalized-worker route requires separately scoped authority and containment; never clear uncertain ownership to let a successor run.

Prior-boot recovery policy is owner-selected. Consult the current recovery
section in `replit.md`; earlier maintenance reports requiring historical host
termination or fencing for every prior-boot lease are superseded.

**Why:** The owner explicitly changed that policy. Historical safety assessments
must not override a later authentic owner instruction or be mistaken for current
project policy.

**How to apply:** Follow current project guidance through the supported guarded
route, preserve historical outcomes rather than relabeling them, and do not
apply the prior-boot exception to same-boot ownership. Dispatch inhibition alone
remains neither resource fencing nor termination evidence for same-boot work.

A retained lease in a maintenance fork is not automatically the reported
executor's recovery target, even when the fork's newer boot would make that
copy eligible for prior-boot quarantine.

**Why:** Forking can change boot and namespace identity while preserving an
unrelated historical lease. A technically eligible copy does not establish
association with the owner's reported blocking execution.

**How to apply:** Refresh the exact reported lease hash and actual executor
association before operational recovery. If only a different copy is accessible,
report that boundary and continue isolated maintenance without retargeting it.

For same-boot recovery, writable cgroup controls are not retrospective host attestation. A private
cgroup can remain populated after its leader pidfd reports exit and its original
process group is empty. Even genuine subtree termination cannot establish that
an old uncertain lease's complete workload was enrolled in that subtree.

**Why:** Private kernel experiments established this distinction; the exposed
same-UID migration controls did not supply a protected historical scope binding.
Public workflow lifecycle documentation did not identify a durable cleanup
attestation interface.

**How to apply:** Recheck the current host surface, but require original
pre-dispatch ownership-to-containment binding and authentic generation-specific
terminal evidence before proposing recovery. Do not confuse a prospective
containment primitive with evidence for historical work.

Dead or PID-reused queue entries should be removed immediately during precedence inspection, not retained until the stale-heartbeat timeout. A crashed holder's orphaned queue record can otherwise remain an older peer and strand every successor after the lock itself is reclaimed.

Detached workers must not inherit caller-facing output pipes. Relay output with backpressure, and wait for both worker streams and queued relay writes to drain before reporting a normal exit. Killing the wrapper must still close its caller-facing descriptors immediately.

Recovery fixtures must wait for complete matching worker attachment in the lease before simulating a stale heartbeat, not just a child-written PID file. Keep intentionally inert fixture workers finitely budgeted and check successor failures before waiting for the holder.

Do not assume the command that writes a fixture PID file is itself the registered
lease owner. Readiness must establish the command's relationship to the registered
supervisor as well as the supervisor's identity and dispatch state.

**Why:** Introducing independent subreaper supervision changed the ownership
layer without changing the command's PID publication. Direct PID equality then
prevented recovery fixtures from ever reaching their intended failure scenario.

**How to apply:** When changing supervision layers, revisit test readiness
assumptions explicitly; retain identity and ancestry checks rather than replacing
them with existence checks or longer sleeps.

**Why:** Worker startup and lease attachment are separate publications. Attachment refreshes the lease timestamp; racing it can undo simulated staleness, time out a successor, and leave a fixture waiting forever for its inert holder.

**Why:** A detached wrapper can disappear while its child keeps running, and release failure can leave the lock file behind. Treating the lock file or queue as independent state either permits overlap or deadlocks recovery. A live stale wrapper can also retain its queue position after its lock is reclaimed, so tests that suspend it can mistake an expected queue delay for reclaim failure.

**How to apply:** When changing serial-lock metadata, output forwarding, process-group cleanup, token checks, or queue ordering, preserve guarded metadata reads, PID/start-tick identity checks, successor-token protection, and recovery tests that exercise wrapper loss, stalled output readers, and stale heartbeats. For a live stale owner, allow its heartbeat to observe token replacement unless the test is specifically validating atomic queue-record retirement.

Guarded helper startup can consume an entire short heartbeat interval before
protected work starts; it is not free execution time.

**Why:** Adding a separate dispatch helper exposed false lease-loss at a strict
heartbeat/stale boundary and consumed nested fixture startup allowances.

**How to apply:** Keep startup state transitions atomic where possible, anchor
freshness to actual outer dispatch, and preserve the ancestor's original deadline
for nested work. Establish complete fixture readiness before fault injection.
