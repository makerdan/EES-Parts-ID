---
name: RNTL stalled event tests
description: A test-harness limitation around never-settling async handlers and request deadlines.
---

In this project's React Native Testing Library setup, awaiting a press whose async handler awaits a never-settling mocked fetch can hold the surrounding `act` open even when fake timers advance the request deadline. Accelerating the deadline timer alone did not resolve the test hang.

**Why:** Multiple ways of advancing fake timers and accelerating the real timeout left a rendered floor-plan upload test waiting until Jest's per-test timeout, although direct deadline tests passed. A synthetic timeout rejection let the rendered UI test complete and verify recovery feedback.

**How to apply:** Test actual request deadline behavior in the authenticated fetch wrapper with controlled timers. In rendered screen tests, reject the request with a timeout-shaped error to verify that loading ends, retry remains available, and local state is preserved. Do not let a never-resolving request drive an awaited press in this harness.