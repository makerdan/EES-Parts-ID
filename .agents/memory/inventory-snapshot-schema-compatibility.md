---
name: Inventory snapshot schema compatibility
description: Preserve verified inventory snapshots when exported fields expand over time.
---

When inventory snapshot fields expand, manifest validation should continue accepting previously shipped exported-field lists when their recorded fingerprint matches that exact list. Restoring an older row should leave newly introduced columns null or at their safe defaults.

**Why:** Manifest validation binds the ordered field list to its fingerprint. Replacing the supported list outright makes every older verified snapshot invalid even when its data remains safe to restore.

**How to apply:** Add each supported historical field set and its fingerprint check alongside the current set; keep a regression test proving an older verified manifest remains restorable.
