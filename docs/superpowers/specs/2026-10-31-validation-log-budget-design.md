# Validation log storage budget

## Goal

Bound retained validation log storage without changing active-run behavior or losing the diagnostic information needed to understand failures.

## Design

Keep the existing 30-day terminal-record retention. Terminal logs have two additional limits: 8 MiB per run and 256 MiB total. Active runs are excluded from both size enforcement and expiration cleanup. Logs are only compacted after their worker has finished and published terminal status.

When a terminal log exceeds 8 MiB, retain a clear truncation marker, the beginning of the log, and its tail within the cap. Before compaction, capture the failed step and its exit status and copy a bounded failure excerpt into the JSON record. Prefer the final `Jest failure diagnostics` section when present; otherwise retain the log tail. Limit that excerpt to 64 KiB and display it in `status` output so it remains available even if the raw terminal log is later removed.

After expiration cleanup, enforce the aggregate 256 MiB budget by removing the oldest eligible terminal log files until the remaining terminal logs fit. Keep their compact JSON status records until the normal 30-day expiry. Never remove a RUNNING record or its log, malformed or unclassified evidence, or the newest terminal run during the cleanup pass. If active output temporarily makes total workspace usage exceed the terminal-log budget, do not modify it; enforce the budget after it becomes terminal.

## Failure handling and tests

Failure status, overall exit code, failure step, and step exit status remain in the JSON record. The bounded excerpt preserves the named Jest suite/test, assertion text, and stack where emitted by the API Jest wrapper. Tests cover individual-log compaction, aggregate oldest-first eviction, age expiry, missing or malformed records, preservation of active/current evidence, and status output when the raw log has been evicted.

## Scope

Change `scripts/observe-validation.mjs` and `scripts/test/validation-runtime-contract.test.mjs`. No change to validation tiers, active-run output, or the API Jest formatter.
