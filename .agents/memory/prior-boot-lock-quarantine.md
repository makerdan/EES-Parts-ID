---
name: Prior-boot lock quarantine
description: How stale leases from an earlier container boot are cleared , which resources are eligible, and why whole-tree evidence checks fail.
---
The owner approved treating a lease from an earlier machine session (or a copied workspace's foreign namespaces with a stale heartbeat) whose recorded holders are gone as safe to clear without a manual command.
**Why:** inherited prior-boot leases stalled every tier until its budget expired.
**How to apply:** a stalled queue wait usually means a current-session or live holder, or corrupt evidence; check logs for an `AUTO-CLEARED` line before suspecting inherited leases.

Owner-approved prior-boot quarantine (`serial-lock.mjs --owner-recover`) covers the `validation` lease and, for the prior-boot route only, `shared-test-results` and `codegen`.
**Why:** finalized-proof checks compare boot ids; the owner policy (2026-11-27) treats previous-boot leases with absent PIDs as quiescent. The user approved extending this to shared-test-results on 2026-11-27 and codegen on 2026-11-29.
**How to apply:** follow the current documented standing recovery authorization when the recorded owner and worker are proven gone; no additional approval is required for that scope. Use the exact lease SHA-256 and a task reference in `#<number>` form. Workers dirs accumulate thousands of historical proofs, so change detection must bind to the lease's own proof tree. A bounded whole-tree snapshot fails with "unbounded evidence".
Even a single real standard run can exceed the ordinary proof snapshot limit
because nested validation fixtures retain their own worker records.
**Why:** a stranded standard run contained hundreds of files inside its own
proof directory, not just historical sibling directories.
**How to apply:** preserve compact, bounded fingerprint support for validated
prior-boot quarantine; do not assume selecting one lease's subtree makes it
small, or relax ordinary same-boot recovery limits to accommodate it.

Task copies can retain prior-boot lease files that block checks even when no
other task is running locally.
**Why:** an inherited lease was mistaken for active cross-task contention.
**How to apply:** inspect recorded process identity and boot evidence before
attributing waits to another task. A successful owner recovery can exit 2 while
reporting `"status":"recovered"`; inspect that result rather than assuming the
nonzero exit means no recovery occurred.

A successful quarantine never converts the interrupted validation into a pass.
