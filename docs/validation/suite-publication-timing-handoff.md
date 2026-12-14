# Suite publication timing maintenance

## Scope and authority

Owner-directed gate repair from the “Separate Suite Publication Timing” plan.
This is a material validation reliability repair, with normal Regression Guard
coverage for R1. It uses the canonical `.agents/skills/failure-gate-unified/`
maintenance exception and `.agents/skills/regression-guard/` delivery contract.
No live task identity, seal, binding, ledger or baseline record is changed.
The baseline catalog was validated: version 1, no records, no errors.
Separate read-only verification was not selected.

## Delivery

`scripts/test-all.sh` captures `end_ms` immediately after capturing runner exit,
before publication. Its manifest and summary use that runner-only duration.
Publication still uses `run_owned`, shares the original whole-harness deadline,
and must succeed with valid evidence for a suite to pass. Runner timeout exit
handling and aggregate evidence validation remain unchanged.

Budgets, tier membership, application behavior and CI policy are unchanged.
The existing distribution contract includes the runtime test, so
`node scripts/publish-failure-gate.mjs --sync` refreshed and verified all 58
required archive entries.

## Requirement-to-delivery map

| Requirement | Actual guard and assertion |
| --- | --- |
| R1: publication must not create a false runner-budget failure | `scripts/test/validation-runtime-contract.test.mjs`, `publication overhead excluded`: runs the real composite shell harness with stub runners and publisher clock advancement; all runner durations are 179000ms, each publication adds 2000ms, the first unchanged budget is 180000ms, and aggregate exit is zero. |
| Preserve runner budget rejection | `real runner overrun rejected`: runner duration 181000ms against 180000ms returns nonzero. |
| Preserve timeout rejection | `runner timeout rejected`: runner exit 124 remains non-success even with valid published evidence. |
| Preserve publication and evidence failure rejection | `publication failure rejected`, `missing evidence rejected`, `invalid evidence rejected`: each returns nonzero through the composite harness. Existing artifact cases also reject stale, partial and contradictory evidence. |
| Preserve whole-harness deadline | Existing runtime cases exercise aggregate reporter expiration and pre-dispatch deadline expiration with exit 124 and descendant cleanup assertions. Production supervision is unchanged. |

The deterministic clock advances at actual runner and publication dispatches,
not by fabricating report JSON. Moving the end timestamp back after publication
would produce 181000ms in the positive case, failing its exact-duration assertion
and causing the unchanged aggregate reporter to reject the first suite.

## Tested source

SHA-256:

- `scripts/test-all.sh`: `e3c634ea43a9eb7170cfce7f113d35625ebdb614324e93265ccd8bbcc7da4cb8`
- `scripts/test/validation-runtime-contract.test.mjs`: `072a14c67d12f22551fe6b4942956a95f1ff8d59212dc36164557236bd6c4734`
- Unchanged `scripts/test-timeout-report.mjs`: `41679562636069c168e8097f639627bcaf54e819d58d2fd77b3daee98dfc4484`
- Unchanged `scripts/publish-test-result.mjs`: `4b4c2246e6e9b09e8350bc74bca2966be03cf17b790a6f6977741fc0044f0aca`

## Acceptance

Maintenance command:

```sh
node scripts/owned-command.mjs 240000 1000 node scripts/test/validation-runtime-contract.test.mjs
```

Observed result: exit **0**. All six `[publication-timing]` cases listed above
completed, followed by `Validation runtime contract: test database mode and Node
declarations are aligned`. The same run completed the existing whole-harness
deadline and evidence-validation assertions. Expected failure diagnostics from
negative observer fixtures are not failures of the maintenance command.
Shell syntax, JavaScript syntax, baseline validation and distribution
synchronization also succeeded. Maintenance acceptance is complete, with no
remaining gap in R1. The original combined timing behavior is detected by the
positive fixture's exact duration and aggregate-success assertions.

This maintenance command is not an ordinary `test-standard` PASS. No real
application suites or database workloads are authorized by this maintenance
acceptance. Activation in the main project occurs only after merge.
