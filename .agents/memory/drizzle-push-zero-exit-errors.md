---
name: Drizzle push zero-exit errors
description: Fresh disposable databases exposed a zero-exit SQL failure during Drizzle schema synchronization.
---

Do not treat Drizzle schema-push exit code zero alone as schema readiness.
Check its actual successful completion output and reject SQL error output.

**Why:** On a fresh local PostgreSQL cluster, Drizzle printed a missing
`immutable_array_to_string` error and stack trace but exited zero. A subsequent
independent SQL-helper check succeeded even though schema synchronization had
failed, so that helper check alone was also insufficient.

**How to apply:** Bootstrap the existing schema's SQL prerequisites before
current-schema synchronization, reject incomplete/error output, and verify the
actual disposable route. Keep failed probe evidence rather than relabeling it
after a corrected run.
