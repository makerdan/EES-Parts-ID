---
name: Shared-DB fixture prefix wipe
description: Parallel Jest suites against a shared Postgres must never blanket-delete by fixture prefix in setup/teardown.
---

Rule: test cleanup helpers must delete only the rows the current worker seeded (tracked set or suite-specific pattern), never `LIKE 'JEST-ITG-%'`-style prefix deletes.

**Why:** api-server suites run in parallel Jest workers against one shared dev DB (and the `test` workflow can run concurrently with `api-server-coverage`). A blanket prefix delete in one suite's beforeAll/afterAll wiped fixtures another suite was mid-way through using, causing flaky "fixture … not found" failures only in full parallel runs.

**How to apply:** seedFixtures tracks catalogs per module instance and cleanupFixtures deletes only those; suites that insert rows directly must clean up with their own suite-specific pattern. Stale leftovers are harmless because seeding uses onConflictDoNothing. Same principle for user rows: seedTestUser derives email from clerkUserId so users_email_unique can't collide across suites.

Tests that read a globally ordered “latest” row must also avoid assuming their
seeded row owns that slot. Assert local artifacts independently, then make only
the test's replacement row latest when read-back is required; never delete or
rewrite unrelated rows to force ordering.

**Why:** floor-plan metadata is intentionally append-only and shared integration
suites can leave a newer row behind, so a fixed historical fixture timestamp can
make an otherwise isolated test read another suite's plan.

**How to apply:** seed and clean up by the current suite's hashes, use direct
artifact assertions for pre-upload state, and promote only the suite-owned
replacement row when exercising a latest-row API.

Global background jobs that scan all eligible inventory rows need coordination
with other suites' fixture inserts, not just careful teardown. A snapshot of
eligible rows can become invalid while a parallel worker inserts more rows.

**Why:** Full parallel runs made an expansion job count unrelated rows and a
bulk-enrichment job process dozens of unrelated fixtures, although each suite
passed alone.

**How to apply:** Coordinate eligibility-changing fixture writes and global
scan tests in the test database only. Keep production behavior unchanged;
restore temporarily marked rows only if they still carry this test's marker,
so concurrent writes are never undone by teardown.

Object-storage paths in reference-aware cleanup tests must also be unique per
run, not just their inventory rows.

**Why:** Catalog-photo cleanup checks whether any inventory row still refers to
an object before deleting it. Reusing a fixed URL across runs let a stale shared
database row correctly block deletion and look like a cleanup regression.

**How to apply:** Scope each test's old and new object paths with the same
fixture key used for its seeded row, then assert cleanup against those scoped
paths. Never remove another fixture's reference to force deletion.
