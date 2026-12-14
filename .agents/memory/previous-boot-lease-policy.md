---
name: Previous-boot lease owner policy
description: Owner decision that previous-boot validation leases with gone processes are quiescent and recoverable by quarantine.
---

A validation lease whose worker state records a previous boot ID, and whose
recorded owner, worker and nested workers are all gone, is proven quiescent.
Recover it by quarantine (move, never delete or edit) through the owner-recover
route. Termination proof and resource fencing are not required for it. Same-boot
leases, unreadable state and corrupt leases keep the original-supervisor rules.

**Why:** On 2026-11-26 the owner overrode the earlier policy that "a changed
boot is not cleanup proof". Their reason was that no process survives a boot.

**How to apply:** Before moving a lease, stop or confirm the absence of any
current-boot queued waiters, such as the test-fast workflow. Otherwise they
can race the move. Lock files are local and are not merged, so every executor
must recover its own copy of the lease.
