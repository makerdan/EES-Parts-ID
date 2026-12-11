# Self-contained vendor-filter integration fixtures

## Approved outcome

Repair only the vendor-filter integration suite's missing lookup data. Preserve
all existing search assertions and other owners' database rows. Do not change
application behavior, schema, canonical skills, validation membership or budgets.
The owner authorized this fixture repair after the main-workspace investigation.

## Evidence

On a fresh disposable PostgreSQL database, the full standard run and one admitted
focused retry both failed the twelve vendor-specific presence assertions. The
focused run observed zero vendor dictionary rows. The suite creates inventory
fixtures but does not create the name-to-code mappings it requires.

## Approaches

1. **Recommended: real, suite-owned lookup rows.** Create the minimum twelve
   name/code mappings before the first search. Reuse compatible existing rows
   without editing them and track only IDs returned by successful inserts.
   This preserves the real database-backed dictionary and HTTP search path.
2. **Test-local dictionary injection.** Supply the mappings through a suite-local
   mock while exercising the real resolver and search. This avoids database
   cleanup but no longer tests loading these aliases from PostgreSQL.

The recommended approach matches the authorized outcome and existing fixture
patterns without adding a service, broad seed operation or new test framework.

## Design

- Keep lookup setup and ownership local to the vendor-filter integration tests,
  using a small focused test helper if needed.
- Insert each required vendor code with its asserted human-readable alias,
  primary flag and test ownership note. Use conflict-do-nothing, never an
  overwrite or delete/reinsert of existing canonical rows.
- Record only returned row IDs. A reused pre-existing row is not owned and must
  not be deleted or modified during cleanup.
- Verify that the resulting lookup rows satisfy the required mappings before
  any request initializes the search dictionary cache. A conflicting existing
  mapping is an explicit setup failure, not permission to replace user data.
- Clean only the inserted row IDs, retaining ownership information until each
  deletion succeeds. Register ownership immediately after successful inserts so
  partial setup can still be cleaned.
- Preserve the twelve target-presence assertions, cross-vendor exclusion checks,
  result-code assertions and existing concurrent inventory-decoy test.
- Leave the unrelated working-tree `.replit` change untouched.

## Recurrence protection

The existing twelve presence assertions fail if the required lookup setup is
removed, as demonstrated by the retained clean-database failures. Add a bounded
ownership regression exercising a pre-existing required mapping and an unrelated
decoy: setup and cleanup must leave their exact values unchanged, while deleting
only newly inserted lookup rows. Re-establish owned lookup fixtures before the
remaining HTTP cases execute, and clean test-owned control rows separately.

The ownership control must distinguish rows the helper inserted from rows that
already existed; it must not pass by checking only that some unrelated row exists.
No shared pool shutdown, blanket dictionary deletion or skipped assertion is
permitted.

## Execution and verification

After review, prepare the implementation plan and provision a new repair scope
through the existing local admission route. Do not amend the completed
verification-only task into a silent repair or reuse its ID for different work.
Select standard: this is test-bearing fixture repair, not heavy concurrency or
an application schema/API change.

Use existing owned disposable PostgreSQL setup. Run the supported focused API
route first, verifying the full suite and ownership controls actually execute.
Then run exactly one supported locked standard workload in a monitored
background process with unchanged finite budgets. Report current source,
admission revision, all package artifacts, failed/skipped checks and database
cleanup. Do not claim a focused pass is full-tier acceptance.

## Completion boundary

Deliver the narrow fixture patch and its evidence. No production writes,
publishing, automatic isolated-task resumption, unrelated repairs or extra tiers.
Report unrelated failures without waivers or expanding scope. Independent review
is not selected.

## Spec self-review

Scope, ownership, setup ordering, conflict behavior, cleanup, regression coverage
and validation are explicit. No placeholders or unapproved product changes are
included. Source implementation waits for written-design review.
