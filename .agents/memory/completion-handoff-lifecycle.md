---
name: Completion handoff lifecycle
description: Why the completion handoff is durable (pending/claimed/finished) instead of consume-once, and what that means for maintenance probes.
---
The completion handoff is never deleted by readers. One bound-tier run claims it; the
record then stays (claimed, then finished with an outcome) and rejects every plan-less
tier start until a new completion request archives it.

**Why:** completion fans out all four registered tiers in lock order; a consume-once
record let later tiers fall back to ad-hoc runs, so the result depended on ordering.

**How to apply:** plan-less runner probes in the live workspace are rejected while any
handoff record exists — run maintenance fixtures in disposable directories. Nested
runners inside the accepted run pass only via the inherited claim token. Inspect state with the read-only
`task-admission.mjs handoff-status` (exit 3 = fail-closed); never delete
or hand-edit handoff records; a killed claimant is recorded INTERRUPTED by the next
completion request. Changing scripts/task-admission.mjs also stales the packaged
Failure Gate archive (re-run the package sync).
