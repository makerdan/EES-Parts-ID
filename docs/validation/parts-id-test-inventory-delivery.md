# Parts ID full-run inventory delivery handoff

**Assigned task:** #2219 — Prevent Parts ID checks from silently losing test coverage  
**Sealed plan:** `c676f3b5-78a6-49dd-8ca9-5e0f64f64d8c`, revision 1  
**Plan hash:** `f6a5b37ca4154c2c68fedb1fa019c06aaaf36191275e742ac188afe95dae0a7e`  
**Failure Gate contract hash:** `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`  
**Regression Guard contract hash:** `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`

## Requirement and guard

The sealed plan requires full Parts ID runs to fail when configured Jest discovery
or the published result artifact omits an intended test file. Focused selections
remain supported and must still execute at least one assertion. The guard must
derive its expectation from the live Jest configuration and honor its explicit
path exclusions.

## Delivery

- `artifacts/parts-id/scripts/run-tests.mjs` now checks that `testMatch` remains
  bound to the supported patterns, independently inventories matching files
  after configured exclusions, and compares that set with `jest --listTests`
  before full runs.
- Full-run result identities are compared with the same inventory. Jest result
  entries may expose the path as `testFilePath` or `name`; missing identities,
  missing files, unexpected files, and duplicates fail explicitly. A failed
  identity check also marks the copied JSON artifact unsuccessful so its status
  agrees with the wrapper exit code.
- Focused runs skip the full-tree inventory check and retain the existing
  positive executed-assertion requirement.
- `scripts/test/api-suite-floor-contract.test.mjs` uses a copied wrapper and
  disposable Jest fixtures to cover the configured exclusion, complete
  inventory, inventory growth with old discovery, missing result files,
  missing result identities, narrowed `testMatch`, both supported result path
  fields, and a positive focused run that skips discovery.

## Validation and outcome

The sealed `standard` tier was run through the supported completion-selection
route. Final result: **PASS, 56/56 steps**. Its root test workload passed with:

- Parts ID: 201 test files, 2,489 executed assertions, 2 snapshots.
- Canvas: 21 test files, 291 executed assertions.
- API Server: 133 test files, 1,994 executed assertions.

The first full run exposed that one real Jest result entry used `name` rather
than `testFilePath`; that implementation defect was corrected. The subsequent
contract run also caught that an unsuccessful artifact flag must be written
before copying the file; this was corrected and covered. No validation gaps
remain for the sealed task scope.

The adopted baseline catalog was version 1 with zero records at admission; no
failure was waived or added to the baseline.
