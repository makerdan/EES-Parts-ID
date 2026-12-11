---
name: Canonical skill bundle rebases
description: How to reconcile generated canonical skill package manifests after upstream bundle changes.
---

When rebasing a generated canonical skill bundle manifest, use the package selection declared by the active contract, not whichever side's manifest happens to apply. Once the merged package directories are in place, regenerate every listed file digest from that resolved tree and run the bundle contract.

**Why:** Upstream changes can rename or replace package entries while the branch still carries a different selected bundle; accepting one side can leave the tracked manifest invalid or describe a package that is not installed.

**How to apply:** Use this when resolving a manifest conflict or updating selected canonical skill packages. Verify both the package count and exact file inventories against the active contract.

A path-only package move can reveal inventory hashes that were already stale.
Compare against the pre-change source and the owner-selected package before
updating those hashes; never alter selected package bytes just to match an old
inventory expectation.

**Why:** A previously accepted definition cutover left the independent bundle
inventory pointing at an earlier revision; fixing its directory key exposed that
separate mismatch.

**How to apply:** Preserve the original failure evidence, reconcile only the
affected selected package entry, and keep historical contract fingerprints intact.
