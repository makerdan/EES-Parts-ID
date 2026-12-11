---
name: Screen-view test timing
description: Screen-view telemetry integration coverage can fail only under concurrent standard-tier database load.
---

Screen-view telemetry can pass repeated isolated retries after a zero-row failure.
That pattern alone does not establish database pressure or a pre-existing failure.

**Why:** An isolated baseline run reproduced the same symptom that had previously
been attributed to concurrent database load. The polling predicate, rather than
an inadequate timeout, was defective. Historical load reports were context, not
proof of cause or regression ownership.

**How to apply:** Inspect the wait condition before increasing timeouts. Retry the
named case three times when diagnosing intermittency, but use actual baseline
evidence and the task diff for provenance; passing retries alone never justify
an ignore or a pre-existing classification.