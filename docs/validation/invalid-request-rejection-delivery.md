# Invalid request rejection delivery

## Admission and baseline

The task was admitted as sealed revision 1 with the `standard-plus` tier. The
baseline catalog was empty. No pre-change full-suite run was made because API
Jest global setup mutates the test database; the supported focused route enforces
`DATABASE_ENV=test`, and global setup rejects other database modes.

## Requirement-to-delivery map

| Requirement | Delivery and coverage | Result |
|---|---|---|
| Reject null and other non-object reference history entries before downstream work | `/api/reference/ask` validates each history member before reading `q` or `a`; `reference.multiTurn.test.ts` asserts 400 and no provider/cache calls. Existing valid multi-turn tests remain in the same suite. | Focused suite passed |
| Reject absent bodies on contact, reference ask, and admin Quick Lookup | Each handler checks for a parsed object before destructuring. Contact integration asserts no database insert; Quick Lookup integration asserts no AI call or cache row; reference ask asserts no AI/cache calls. Existing valid request, auth, and limiter tests remain. | Focused suite passed |
| Return safe 415 responses for unsupported JSON charset and content encoding | Global classification requires the exact body-parser error type and 415 status, uses fixed response text and bounded categories, and retains the request ID. `routeHandlerErrorPath.test.ts` also covers strict top-level `null` (400), malformed JSON (400), oversized bodies (413), and unexpected route errors (generic 500). | Focused suite passed |

## Verification

The admitted focused route ran the four affected suites serially: **4 suites and
90 tests passed**.

The single assigned `test-standard-plus` run stopped before the API test phase at
`ci-validation-parity-revision-contract`. That check found the parity report
revision (`d9c69dd`) did not match the analyzed checkout revision (`34649da`);
the report and contract are outside this change. The tier stopped after 11 of 62
steps, with the remaining steps, including API coverage, skipped. No baseline
provenance is claimed for this failure, and no second broad tier run was made.

During earlier parallel focused execution, an existing screen-view polling
timer-count test failed once and passed in an isolated run; the final serial
focused run passed it. This demonstrates intermittency only, not pre-existing
failure provenance.
