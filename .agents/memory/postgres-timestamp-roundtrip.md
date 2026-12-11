---
name: PostgreSQL timestamp round-trip precision
description: Avoid using a JavaScript Date read from PostgreSQL as an exact timestamp equality fence in guarded deletes.
---

PostgreSQL `timestamptz` values can retain sub-millisecond precision that JavaScript `Date` drops. Comparing a selected `Date` back to the stored timestamp can silently match zero rows.

**Why:** Jest login cleanup initially reported an eligible candidate that was not deleted because the timestamp returned through `pg` had lost its fractional microseconds.

**How to apply:** When a row lock is held, re-evaluate eligibility against the locked row and fence the delete with stable identity fields. If exact time comparison is required, keep the comparison in SQL or preserve the original database precision instead of round-tripping through `Date`.
