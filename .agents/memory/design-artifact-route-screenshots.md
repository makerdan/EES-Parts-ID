---
name: Design artifact route screenshots
description: Distinguish the screenshot tool's component-preview prefix from actual admin-tools routes.
---

For a design artifact, app-preview screenshot capture may insert `/preview/`
between its registered base path and the supplied path. Check the returned
actual URL before interpreting a missing-component screen as a broken app.

**Why:** Capturing the existing admin editor with `/zone-editor` targeted a
component preview instead of its real client route. The resulting missing-component
message was a capture-target mismatch, not an application failure.

**How to apply:** When capturing an existing non-component route in the design
artifact, `/../zone-editor` was observed to normalize the inserted preview segment
and load the real editor route. Confirm the actual URL and visible content each
time; do not change app routing or authentication to accommodate capture tooling.
