---
name: React compiler asynchronous boundaries
description: Preserve genuine async request ownership when newer Hooks lint cannot infer an awaited continuation.
---

Separate account/prop-derived state resets and user-event loading changes from
external request work. Keep actual I/O results and errors in explicit Promise
continuations, with the original cancellation and generation guards.

**Why:** Newer Hooks/compiler lint followed directly invoked async functions and
effect-event wrappers and still reported state setters after awaited work.
Replacing a wrapper alone did not resolve the boundary. Runtime compiler opt-out
directives did not suppress these lint checks.

**How to apply:** First determine whether a setter is really synchronous. Derive
local resets with a guarded input identity or a keyed component; prepare manual
request state in the user action. For real asynchronous I/O, make result/error
continuations explicit. Never hide a pure reset in a timer or merely rename its
setter. A deferred polling start must retain generation fencing so cleanup can
invalidate it before it runs.

Navigation-effect mocks must invoke callbacks after commit, respect callback
identity, and run their cleanup—not execute callbacks inline during render.

**Why:** Moving visible inventory from refs to state exposed a test-only feedback
loop: an inline focus mock repeatedly loaded inventory, published a new array,
and triggered its own next render. Changing mutation responses or request timing
did not repair the incorrect navigation lifecycle.

**How to apply:** For an always-focused test screen, model focus with an effect
depending on the memoized callback and retain explicit callbacks for simulated
return focus. Preserve the real refresh/navigation assertions rather than
suppressing visible state updates to make a mock stop looping.
