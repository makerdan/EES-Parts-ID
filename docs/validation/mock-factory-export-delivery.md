# Mock-factory export detection delivery

## Context

- Task reference: 2225.
- Admitted plan: local ID `46ac8157-d71f-45ef-a654-c4d29102629f`, revision 2.
- Classification: material type-safety validation repair. The checker previously
  missed class exports reached through package barrels.
- Governing Failure Gate pin:
  `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Governing Regression Guard pin:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Separate read-only verification: not selected.
- The prior public-repository-boundary failure is resolved by the signup-alert
  delivery recorded in `signup-alert-delivery.md`; its replacement
  standard-plus run passed. No baseline exception is applied.

## Requirement-to-delivery map

| Label | Recurrence and expected outcome | Planned guard | Actual delivery and evidence | Gaps |
| --- | --- | --- | --- | --- |
| R1 | A Jest factory mocks a direct or barrel module exporting a runtime class without preserving its identity; checker reports the violation. Cyclic barrels terminate, and non-class exports do not create false positives. | `scripts/test/validation-parsers.test.ts`: direct, named and star exports across multiple hops; aliases and cycles; non-class controls; missing and preserving factories. | Implemented in `scripts/src/check-mock-factories.ts` using AST-parsed export links and cycle-safe fixed-point resolution. The fixtures cover those paths, default export handling, imported local aliases, and third-party exclusion. The corrected fixtures passed in replacement standard run `wVZiRyOANm2DLSVAFX_Ca`. | None. The first run's incorrect expected alias was corrected and retained in the record below. |
| R2 | Existing partial API-client barrel mocks must not drop newly detected error classes. | Review the actual test consumers before changing factories; retain each existing hook stub. | Reviewed the scanned API-client mocks and relevant class consumers. The partial factories now spread the actual API-client barrel before their hook stubs, preserving real class exports while keeping test-specific replacements. `lint-mocks` passed in both the initial and replacement standard runs; the replacement standard tier passed. | None. |

## Completion validation

- Selected command: `test-standard` (`pnpm run test-standard:observed`).
- First run ID: `_JTXpZy46ZBn5Z2RNcHFr`; terminal status: FAILED.
- Steps through `lint-mocks` passed, including the re-export checker. The
  `validation-parser-tests` assertion failure stopped the tier; subsequent
  steps were skipped.
- After the assertion correction, the user approved one replacement run at the
  same tier. Supported amendment revision 2 records this authorization and
  preserves the first failure.
- Replacement run ID: `wVZiRyOANm2DLSVAFX_Ca`; terminal status: PASSED, exit 0.
  Duration: 503,390 ms. This is the sole replacement run; no further retry.
- The completion callback then launched every registered tier rather than
  honoring the sealed standard-only selection. In that separate run,
  `test-fast`, `test-standard`, and `test-standard-plus` passed; `test-heavy`
  was stopped before completion when the callback's observation window ended.
  This extra fan-out is not the task's authorized validation selection. The
  scoped replacement standard result above remains the completion evidence.
- Full logs:
  `.local/state/workflow-logs/_JTXpZy46ZBn5Z2RNcHFr/validation.shell.exec.0`
  `validation-runs/be76ab39-0cf5-468d-a6bf-f1ad13573761.log`, and
  `.local/state/workflow-logs/MwAGCYPMAPkOAHfDBvAO5/`.

