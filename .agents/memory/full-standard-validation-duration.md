---
name: Full standard validation duration
description: How to wait reliably for the workspace standard tier when it exceeds a foreground tool timeout.
---

The root `pnpm run test-standard` can outlast the five-minute foreground shell limit. Admission-wrapped focused API runs can also exceed that limit when blocked on a nested shared-results lock. A foreground timeout can kill the outer owner before it records `reaped.json`, leaving a same-boot validation lease that the safe recovery route cannot release. Intermediate output is not completion evidence.

**Why:** On 2026-12-02, a focused API run stayed behind the shared-results lock until the foreground shell timed out; its incomplete same-boot validation lease had no authentic reaping proof and was correctly denied recovery.

**How to apply:** Run admission-wrapped focused checks and full tiers in the background, then wait for process exit and the terminal result. After any timeout, inspect exact owner/worker and finalization evidence before retrying; PID absence alone is not cleanup proof, and a focused test does not replace the assigned tier.
