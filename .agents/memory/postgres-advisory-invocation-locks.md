---
name: PostgreSQL advisory invocation locks
description: Coordinate long-running invocations and safe cleanup across hosts without a persisted lease table.
---

An invocation can hold a PostgreSQL session-level advisory lock for its full
lifetime. A cleanup transaction can use `pg_try_advisory_xact_lock` on the same
key: failure means a live session owns it, while success holds the key through
the cleanup transaction and is automatically released at commit or rollback.
The session lock is automatically released when its connection closes.

**Why:** Host-local process IDs cannot establish whether another host's worker
is still active, and a check separated from deletion can race with a new owner.

**How to apply:** Derive one stable namespaced key from the invocation ID, use
the same hash function at both boundaries, and keep the transaction try-lock in
the same transaction as the destructive operation.
