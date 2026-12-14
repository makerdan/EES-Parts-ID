# Disposable heavy-validation database delivery

## Scope and execution

The owner's bounded test-infrastructure authorization selects a locally owned,
disposable PostgreSQL route. Existing CI provisions PostgreSQL but runs
standard-plus, not the exact required heavy workload or its task-bound return path.
No remote workflow, paid service, development database or production database was
used for this work.

Execution is in the current main workspace. The owner confirmed that the isolated
executor associated with native task 2221 will remain idle while this work finishes
here, including the subsequent instruction to finish here after the native task
was cancelled. This implementation did not change native task state, canonical
skills, historical results or deployment. This delivery addresses the authorized infrastructure and fixture repair;
native board completion and propagation into an isolated checkout are separate.

The fixture work uses admitted plan
`b769cfa5-b099-4e9b-b5d3-26013b85b1a1`, revision 1, bound to `test-heavy`.
The selected Failure Gate and Regression Guard contracts remain those recorded
by that admission and `docs/validation/admission-contracts.json`.
Runner maintenance is owner-directed gate maintenance, not admission of the gate
to itself. Separate independent review was not selected.

## Requirement-to-delivery map

| Requirement | Delivered guard / behavior | Observed evidence |
| --- | --- | --- |
| Owned isolated target before writes | Private temporary cluster; foreground child PID matches its postmaster; Unix socket inside its owned directory; SQL checks current database, role, socket directory and disabled TCP before schema writes | Corrected real maintenance probe passed; subsequent focused run passed on a new cluster |
| No inherited shared database connection | Remove inherited database/DB/PostgreSQL variables; construct and validate the socket URL; every heavy step receives the isolated environment, including early authorization and later coverage checks | Focused target/environment assertions passed; actual API child suites used the verified disposable target |
| Existing schema setup, fail closed | Reuse immutable SQL-function prerequisite from the initial migration, then existing `push-force` and `inventory_chip_text.sql`; reject errors even on zero exit and require actual schema completion | First probe exposed a zero-exit Drizzle SQL error and is not a schema PASS; corrected probe reported changes applied and verified the helper |
| Invocation and row ownership | Default fixture suffix uses API invocation plus Jest worker; catalog-PDF race fixtures use it; cleanup retains exact returned row IDs until successful deletion | Two focused suites passed: 18 tests, including two isolated helper owners on the real database; cleaning one left both of the other owner's rows, including its shared-catalog decoy |
| Existing workload and evidence | No tier membership, package tier command, lock priority, execution budget, admission seal or required step removed; normal tier report precedes database teardown | Latest registered run was stopped by the service observation limit; no full-tier PASS |
| Bounded fixture harnesses | Synthetic tier runner gets enough time for its 57 contained fake commands; queue fixture uses explicit bounded test-only cleanup grace; three-package synthetic fixtures have bounded completion headroom | Complete validation-runtime contract passed during subsequent heavy runs; earlier failed attempts remain preserved |

## Actual checks before full tier

- JavaScript syntax and Git whitespace checks passed.
- API source and test TypeScript checks passed.
- ESLint did not lint the three test files because the repository intentionally
  ignores them; its zero-error result is not claimed as test-file lint coverage.
- Configuration guards rejected missing/unapproved targets and inherited shared
  database variables; zero-exit schema-error checks passed.
- Corrected real database bootstrap, current schema synchronization, SQL helper
  verification and owned teardown passed.
- Supported admitted focused run selected exactly two API suites:
  `testIsolation.integration.test.ts` and `catalogPdfInventoryRace.test.ts`.
  Both passed, with 18 tests total.
- Failure Gate distribution refreshed through its existing publisher and verified.

The attempted full runtime-contract script failed at successive synthetic
fixture time limits. The last observed failure was the three-package fixture's
15-second subprocess timeout; its bounded limit was corrected before the full
tier. No active ignored baseline was declared, and none of these attempts is
used as full-tier acceptance.

## Evidence and final tier

Generated logs are retained locally under `generated-artifacts/validation/`
and excluded from Git and deployment:

- `disposable-postgres-maintenance.log`: original probe, including the SQL error;
  its printed schema-PASS line was invalid and is superseded by the corrected check.
- `disposable-postgres-maintenance-corrected.log`: actual successful route.
- `catalog-pdf-fixture-focused.log`: admitted two-suite run and teardown.

## Final observed results

Test-bearing implementation revision:
`02363f8946d0bf124adfac4bf90027cc8a278cc8`.
This includes the merged worker-finalization and production-load changes.
Admission remains revision 1 under the selected contracts; no tier or plan
amendment was required for these compatible fixture corrections.

Three registered invocations used the exact `pnpm run test-heavy` command:

1. `DpbnswLw0DUf2CmfnkR0X`: FAILED at fixture ownership. The newly added
   overlap test closed isolated database pools, contrary to the existing
   integration contract. It now isolates helper ownership while sharing the
   harness-owned database client; the contract and API TypeScript check passed.
2. `X1G6FiwBG8-cC4GeJTdNg`: FAILED at the public repository boundary because
   the database-sanitation fixture used an assignment not recognized as a
   synthetic example. Explicit synthetic values corrected the fixture; the
   boundary check passed without weakening it. Its historical findings remain
   reported and were not repaired or erased.
3. `u4xJg8wrGWdcN4MfnKGIm`: STOPPED after approximately 608 seconds when the
   validation service exhausted its observation/polling budget, despite the
   unchanged 2,700-second tier budget. It passed the corrected contracts,
   validation-runtime contract, typecheck, lint and protected-map authorization
   (30 tests), then was interrupted during package tests. No terminal tier PASS
   exists; later required steps, coverage and concurrency are unverified.

Before that interruption, mockup-sandbox recorded a failing test:
`floodFillBounds.test.tsx` — “click in fill mode sets pendingRect to a non-null
rect.” This is an unresolved required-test failure, not an ignored baseline or
a proven pre-existing failure. No supported focused non-API retry route was
identified in the admitted entry points; unrelated Canvas behavior was not
changed under the infrastructure authorization.

After the final fixture correction, the supported admitted focused route ran
again against a fresh owned database: **2 suites / 18 tests passed**, including
the overlapping-owner regression. Its database was stopped and removed.
The interrupted heavy run's PostgreSQL log confirmed shutdown and its
postmaster PID file was absent; its private directory was removed only after
preserving evidence. Subsequent process inspection found no remaining heavy
runner or disposable PostgreSQL process. No validation lease was manually
deleted or reset.

Additional retained evidence under `generated-artifacts/validation/`:

- `heavy-fixture-contract-failed.log`
- `heavy-boundary-failed.log`
- `heavy-service-stopped.log`
- `heavy-mockup-results.json`
- `heavy-stopped-postgres.log`
- `catalog-pdf-fixture-focused-final.log`

**Delivery:** Disposable route and fixture repair implemented and focused checks
passed. **Acceptance: INCOMPLETE** — full required tier did not complete and
recorded a Canvas failure. Ordinary heavy dispatch now uses the isolated target;
this does not certify full-tier acceptance. No deployment occurred. Native task
status was not changed or represented as completed.

Remaining work requires resolving/classifying the Canvas failure and obtaining
complete task-bound heavy evidence through the existing bounded CLI route,
which is available independently of the shorter service observation window.
No second broad run was launched after that transport interruption.

Necessary ownership, admission, cancellation and historical-evidence protections
are retained. No new framework, validation tier, activation gate, synchronization
service or backlog batch was introduced.
