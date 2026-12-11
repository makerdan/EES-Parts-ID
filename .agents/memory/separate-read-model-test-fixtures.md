---
name: Separate read-model test fixtures
description: Keep refreshed status snapshots distinct from editable-resource fixtures in workflow tests.
---

When a screen edits one resource but shows saved status from a separately refreshed snapshot, model both lifetimes in the workflow fixture. Publish the persisted snapshot only when the refresh boundary is invoked; assert that partial failures do not publish it.

**Why:** A permanently empty secondary fixture made a successful multi-request save look broken. Waiting longer for the primary mutation could not make the status appear. Conversely, assuming every mutation refreshes every snapshot adds assertions the application never promised.

**How to apply:** Trace the status element's actual data source before changing waits. Retain real status computation and request assertions, and update only the fixture that owns the refresh boundary.
