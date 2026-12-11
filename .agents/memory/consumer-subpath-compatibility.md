---
name: Consumer subpath compatibility
description: Package ranges may permit versions that lack subpaths used by a consumer.
---

Check the actual consumer's resolved module subpaths, not just whether its
declared semver range is satisfied. Scope compatibility constraints to the
affected consumer instead of globally upgrading older callers.

**Why:** The React Hooks lint plugin allowed validation-error major 3 or 4, but
with the workspace's Zod 4 it loaded a /v4 subpath unavailable in the resolved
major 3 package. The lockfile was semver-valid yet lint could not start.

**How to apply:** Exercise the installed consumer and its required subpath in
the existing dependency contract. Preserve older callers that still need their
previous major version. Once startup works, distinguish newly reachable rule
violations from the dependency compatibility defect itself.

When the committed override and lockfile already select the compatible package,
compare the installed consumer's link before changing declarations.
Use a frozen-lockfile installation to reconcile stale links.

**Why:** Task environments can retain an older installed graph after receiving
corrected tracked resolutions. A compatible lockfile alone does not prove the
consumer is loading that version; changing it again would add unnecessary drift.
