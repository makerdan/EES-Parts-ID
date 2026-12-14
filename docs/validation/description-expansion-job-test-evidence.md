# Description-expansion job integration test evidence

The three focused cases use the test database and the API Jest runner with
`--runInBand --runTestsByPath src/__tests__/expandDescriptionJob.integration.test.ts`
and a case-specific `--testNamePattern`. The full file also passes with all
three cases enabled. This is test evidence, not a change to production lease
or recovery rules.

| Case | Reproduced signature | Classification and repair |
| --- | --- | --- |
| High-confidence/manual edit | Initially the suite failed to load: TypeScript TS1005 at `catalogPdf.ts:1262` and TS1128 at `catalogPdf.ts:1269`. **Zero assertions ran**. With the unrelated PDF router mocked at this test boundary, the case passed alone; no SQL error code or lease failure was observed. | Unrelated module-load blocker, not database capacity or lease behavior. Fixture ownership and cleanup now use inserted IDs, not a shared-prefix deletion. |
| Cross-instance single worker | Alone after bypassing the PDF parse blocker, the ownership, 202/409, live-owner and duplicate checks passed, but `processed` was **5 rather than 3**. The expectation depended on the preceding manual-edit case having filled EXACT and HIGH. No PostgreSQL error code was observed. | Test-order/fixture-state assertion failure, not worker claiming. Seed the expected EXACT and HIGH state for this case even when selected alone; keep the duplicate-worker and owner checks intact. |
| Remote-owner expiry | With PDF parsing isolated, all live-owner and post-expiry assertions passed, but `afterAll` threw `TypeError: releaseConcurrent is not a function` when this case was selected alone. No PostgreSQL error code was observed. | Teardown initialization error, not premature or missing lease recovery. The gate release defaults to a no-op until installed; the remote row is tracked for owned-ID cleanup. |

For comparison, PostgreSQL capacity pressure is a separately documented
shared-validation pattern (`SQLSTATE 53300`, “too many clients already”);
it was **not** reproduced by these focused runs. A pre-lease failure with
that code must be reported as capacity, not “fixed” by relaxing the lease
assertions. The targeted runs above passed individually and together without
`53300`; shared-tier results should be assessed separately.

The test-only eligibility trigger takes a shared advisory lock on inserts or
updates that make a row eligible. Thus fixtures are inserted before taking
the exclusive snapshot lock, and the lock is released before restoring null
descriptions. Cleanup deletes only the inventory IDs and job IDs created by
this run; temporarily protected rows are reset only if they still carry
this run's marker.