---
name: Standard-tier database pool pressure
description: How to classify API integration failures caused by concurrent validation.
---

Concurrent database-backed validation tiers can exhaust the shared PostgreSQL connection limit, producing `53300` / “too many clients already” failures in otherwise healthy API integration tests.

**Why:** Concurrent tier runs can overlap API test legs and exhaust PostgreSQL during fixture setup; affected suites have passed repeatedly when run alone with Jest in-band.

**How to apply:** Avoid overlapping full validation runs against the shared database. Separate isolated suite evidence from a passing full gate.

Even a single tier's full API run can cause unrelated deadlocks or transient shared-state assertion mismatches. Passing isolated retries establishes intermittency, not permission to report the full validation as passed.

**Why:** API Jest workers share one database; independent reruns may fail in different suites while focused feature suites continue to pass.

**How to apply:** Investigate suite failures in the context of concurrent workers, rather than assuming a passing isolated rerun proves the full gate succeeds.

Coverage still needs database-sensitive suite isolation even when a single
combined coverage report is required.

**Why:** Global cleanup tests and ordinary API workers share the invocation
identity. Overlap can change exact cleanup counts or delete active fixtures;
single-report collection does not make those suites concurrency-safe.

**How to apply:** Preserve isolation when changing coverage scheduling or
worker controls; do not relax cleanup assertions to accommodate another
worker's rows.

Static cache warmers are part of this pressure budget: avoid fan-out queries that each acquire a pool client during concurrent validation. Prefer one transaction/client with bounded in-request retry, while keeping persistent failures explicit.

**Why:** A cache initializer can turn a single request into several simultaneous connections and fail before the actual business query runs, making an otherwise healthy integration contract appear broken.

**How to apply:** When a cache warmup touches multiple database tables, account for its peak client usage separately from the steady-state request pool and test one transient acquisition failure deterministically.