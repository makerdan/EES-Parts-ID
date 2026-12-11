---
name: Native source handoff integrity
description: Recover literal dollar quoting in a task-description source handoff using supplied cryptographic fingerprints.
---

Source patches transported through native task descriptions can arrive with
literal `$$` delimiters reduced to `$`. Do not treat a parse failure from those
bytes as a new application defect, or silently accept a mismatched patch hash.

**Why:** An otherwise complete source handoff had two shortened PostgreSQL
dollar-quote delimiters. Restoring only those delimiters reproduced both the
supplied file Git fingerprint and the entire patch SHA-256 exactly.

**How to apply:** Check the supplied whole-patch and file fingerprints before
diagnosis. A narrowly identified transport correction is justified when it
reproduces those fingerprints exactly; otherwise request a corrected source
handoff rather than guessing. Return repair-only deltas separately from
imported source and preserve the original admission records.
