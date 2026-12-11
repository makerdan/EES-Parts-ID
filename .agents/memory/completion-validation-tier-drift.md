---
name: Completion validation boundaries
description: Distinguish selected-tier evidence, completion dispatch and observer limits.
---

A successful manually selected tier does not constrain the later completion
callback's dispatch. Keep scoped workload evidence distinct from completion.
Consult current project instructions for registration and selection; do not
silently run extra tiers or use a failed check as passing evidence.

**Why:** Completion has historically launched broader registered workloads than
the task requested, adding contention and unrelated failures.

**How to apply:** Confirm the live selected command before completion and retain
each run's actual terminal result. A scope mismatch is a blocker to reconcile
through supported controls, not permission to skip the assigned checks.

Observer lifetime and workload lifetime are different. A service observation
timeout does not prove that the supervised workload stopped or failed.

**Why:** A normal tier can outlast a host service's polling window; forced
termination can also leave unresolved process and lease ownership.

**How to apply:** Inspect terminal evidence and exact worker ownership before a
retry. Reattach to live work, use supported recovery for proven-dead ownership,
and never label an interrupted or unobserved run as passed.

Read the first explicit error, not only the final summary label.

**Why:** Older runner exception handlers mislabeled input-fingerprint changes
after successful compiler execution as database setup failures.

**How to apply:** Separate command success from overall input-integrity rejection.
Use retained per-path drift evidence when available; a Git-clean tree does not
establish unchanged filesystem permissions.
