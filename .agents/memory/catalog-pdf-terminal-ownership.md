---
name: Catalog PDF terminal ownership
description: Atomic status and photo-snapshot finalization at the PDF worker success boundary.
---

Finalize the inventory photo snapshots and successful PDF job status in one database transaction; only delete replaced private photos after that transaction commits. Treat post-commit object deletion failures as cleanup failures, never as a reason to invoke inventory rollback. On failure, retain processing ownership until rollback settles before publishing failed; on late cancellation, roll back even if the page loop already ended.

**Why:** If a success status commits before snapshot finalization and finalization then fails, the worker's error handler can roll back inventory while leaving the job marked successful and unresumable. Publishing failed before rollback lets Resume undo the newer worker's changes; skipping rollback on a late cancellation leaves committed inventory under a cancelled job.

**How to apply:** Any new completion or resume path that clears rollback snapshots should share a transactional status boundary. Test failure injection at the snapshot update, cancellation after the final page check, and Resume while the failing worker's rollback is paused.