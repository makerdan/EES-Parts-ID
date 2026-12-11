---
name: Synthetic test-all fixture lock isolation
description: Why contract fixtures that run scripts/test-all.sh must wrap it in a fixture-local serial-lock lease.
---
test-all rejects a bare SERIAL_LOCK_HELD_RESOURCES label and re-execs under the live workspace shared-test-results lease (stripping SERIAL_LOCK_FILE but not SERIAL_LOCK_QUEUE_DIR). Fixtures must run it under `serial-lock.mjs` with a private SERIAL_LOCK_FILE/QUEUE_DIR so the valid context is accepted.
**Why:** otherwise a stale or busy live lease causes false contract failures and contention with real work.
**How to apply:** use the contract's isolated test-all runner helper for any new synthetic test-all case.
