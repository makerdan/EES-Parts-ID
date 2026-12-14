---
name: Nested fake-timer cleanup
description: Nested Jest teardown runs before outer component cleanup and cannot drain a live recurring timer.
---

Unmount a rendered screen while fake timers are still installed before flushing
pending timers and restoring real timers. Do not use `runAllTimers` against a
mounted screen that owns an interval.

**Why:** Nested Jest `afterEach` runs before the outer screen cleanup. Adding a
legitimate recurring UI clock therefore made the nested drain execute the
interval repeatedly until Jest's infinite-timer limit, rather than uncovering a
screen request failure.

**How to apply:** Explicitly await unmount in the nested teardown and relinquish
the outer fixture's ownership, then drain only pending one-shot work and restore
real timers. Keep a separate clock lifecycle assertion proving its interval is
removed on unmount.
