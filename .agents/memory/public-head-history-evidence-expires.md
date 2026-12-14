---
name: Public-head history evidence expires
description: Why historical release claims must be refreshed after public refs change.
---

A previously clean branch-head history is only evidence for the ref set observed
at that time; new public heads can make both branch and provider-retained
history findings appear in a later mirror.

**Why:** A later fresh remote mirror found historical findings reachable
through current branch heads even though the earlier, owner-approved branch
rewrite had verified the then-current heads clean. Provider-side pull-ref
removal alone would not clear the newer head findings.

**How to apply:** Before claiming public-history readiness, compare a fresh
remote inventory with a fresh complete mirror and classify current heads,
tags, and provider-retained refs separately. Treat changes in ref scope as
requiring a new complete scan, not as a contradiction to quietly resolve by
reusing the older clean result.