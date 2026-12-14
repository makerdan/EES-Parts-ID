---
name: Cross-run test result artifact schema
description: Shared validation rules for Jest and Vitest JSON result artifacts used by the aggregate test runner.
---

Jest and Vitest result JSON share the execution-count fields and nested assertion results, but Vitest may omit `numRuntimeErrorTestSuites`. Treat that field as optional while requiring the core suite/test counts and nested result arrays.

**Why:** Making the runtime-error count mandatory caused valid Vitest reporter output to be rejected even though it contained complete executed-test evidence.

**How to apply:** When tightening aggregate result validation, preserve the Jest/Vitest intersection and count only passed or failed assertions as executed; pending, todo, and skipped assertions are not positive evidence.

Jest can report `duration: null` for pending, skipped and todo assertions whose
bodies never ran. Accept that representation only for non-executed statuses;
null for passed/failed and malformed numeric timing remain invalid.

**Why:** Treating every present duration as numeric discards legitimate phase
results containing skipped tests and prevents aggregate evidence publication.

**How to apply:** Preserve unexecuted entries and their counts during phase
merging without converting them into positive execution evidence.

Jest Circus initializes duration to `null` and computes it from the assertion's
start time when available. Serialized timing values can therefore be classified
by status and shape; do not infer that arbitrary null, string, negative, or
non-finite timing is valid evidence.

**Why:** The producer's optional timing field represents an assertion that did
not start, not a general-purpose fallback for malformed executed-test evidence.

**How to apply:** When reporting rejected duration data, identify only a
bounded suite basename, assertion label, and duration shape; do not print raw
failure messages or absolute paths.