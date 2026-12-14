---
name: Guarded Git read checks
description: Distinguish guarded Git access failures from actual contract failures.
---

A read-only Git-based check can be blocked on `.git/index.lock` by the
workspace tool guard. `GIT_OPTIONAL_LOCKS=0` may allow status inspection but
does not reliably resolve the guard for diff-based provenance checks.

**Why:** A provenance check using only diff, log, and rev-parse was blocked
before its assertions, despite optional index locking being disabled.

**How to apply:** Inspect the check's exact Git operations first. For verified
read-only operations, use the tool's documented scoped Git opt-in when needed.
Do not extend that permission to history changes, staging, or destructive Git
commands. Preserve the distinction between an unavailable check and a failed
assertion; neither is a pass.
