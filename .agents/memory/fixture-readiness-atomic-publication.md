---
name: Fixture readiness atomic publication
description: Why polled PID/readiness files in test fixtures must be published by temp-file rename.
---
A file written directly (Node writeFileSync, Python open().write()) becomes visible before its bytes do. A poller using existsSync then readFileSync can read "" under CPU load; Number("") is 0, and process.kill(0, 0) succeeds against the caller's own process group, so the failure can look like an unrelated lifecycle bug ("successor blocked").

**Why:** Measured with 2x CPU oversubscription: 46/300 Python and 156/300 Node direct writes were observed empty. This was the source of intermittent Port Authority nested-finalization failures.

**How to apply:** Publish polled readiness via temp file + rename (os.replace in Python) and parse with a strict positive-integer reader that fails with a clear message. Do not add sleeps or retries around partial reads.
