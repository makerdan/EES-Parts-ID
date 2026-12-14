# Prepared import preservation: delivery and validation

## Scope and governing revision

Task 2459 uses local plan `d8411582-85d5-41a2-bb1e-7198b6a10302`,
admitted revision 3, bound to `test-standard` in
`scripts/validation-steps.mjs`. Governing Failure Gate revision:
`359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`;
Regression Guard revision:
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
Classification: material local-persistence/data-integrity repair, plus
owner-authorized gate maintenance and test-only harness repairs. Guards use
the normal recurrence form; no acceptance coverage was deferred.

Native prepared-import persistence uses staged, user-scoped generations. A
replacement is read back before a single active-generation marker publishes it.
Loads ignore uncommitted staging and clean it without discarding the previous
committed draft. Expiry, owner checks, explicit clear and web encryption retain
their existing contracts.

The owner also authorized reconciliation of the supplied Failure Gate package.
That gate maintenance is documented in `failure-gate-package-reconciliation.md`.
The application plan subsequently adopted the observed-long-runs definition
through supported amendment, retained its standard tier, and preserved all
earlier results. Gate maintenance did not edit live admission history.

## Requirement-to-delivery map

| Requirement | Delivered boundary and detecting assertion |
| --- | --- |
| Chunk write failure preserves current draft | `artifacts/parts-id/__tests__/importDraftStorage.test.ts`: save the initial draft, reject replacement chunk 1, reload the module, assert the initial complete draft restores |
| Publication failure preserves current draft | Same suite: reject the active marker, reload the module, assert the initial draft restores and staging is removed |
| Successful replacement survives restart | Same suite: replace the initial draft, reload, assert the new content restores |
| Previous format remains readable | Same suite: seed legacy chunk/count keys, assert the complete original draft restores |
| Existing user/expiry/clear semantics | Same suite's owner isolation, expiry and logout ordering cases |
| Supplied package and tracked inventory agree | Canonical bundle contract checks all 20 package inventories; selected Failure Gate bytes come from the pinned supplied archive |
| Historical seals survive definition replacement | Admission-history fixtures exercise the exact previous contract, unchanged seals and snapshot paths, dispatch, and explicit amendment |

## Observed results

- Canonical bundle and installer maintenance contracts: passed.
- Admission and historical-admission maintenance fixtures: passed.
- Failure Gate maintenance contract: 76 checks passed.
- A task-owned syntax error in two test assertions was corrected; the supported
  complete typecheck diagnostic then passed.
- Earlier full `test-standard` run: **failed** at `test`. All earlier steps passed,
  including typecheck, lint, package/distribution, admission and Failure Gate
  contracts. The import-draft storage suite passed.
- Parts ID: 204 suites passed, 3 failed; 2,621 assertions passed, 10 failed,
  10 skipped. API and component-preview test legs passed.
- A supported whole-step diagnostic retry reproduced the same 3 failing Parts ID
  suites and 10 assertions. The storage suite passed again.
- `serve-proxy-smoke` was skipped after the failed test step, not passed.

That run's failures were outside the changed persistence boundary:

1. `__tests__/adminNavRows.test.tsx`: eight Upload header bounds/layout cases
   cannot find an expected test node.
2. `__tests__/adminMapCalibrationWorkflow.test.tsx`: calibration workflow does
   not find `Anchors active`.
3. `__tests__/helpers/reactNativeMock.smoke.test.ts`: the inline factory in
   `__tests__/searchKeyboardSubmit.test.tsx` does not delegate to the canonical mock.

At the time of that failed run, those files had not been changed by this task. That is contextual evidence, not a
waiver or proof of pre-existing provenance. No baseline entry was added, no test
was skipped to obtain a pass, and the multiple-failure run does not qualify for
the single-intermittent-failure rule.

Private attempt evidence is retained under `.local/validation-attempts/`:
full attempt `83806b2a-9dc0-44f9-99e9-aab2485b162e` and diagnostic attempt
`4eb27370-7d94-4a70-959f-5481b5c0bdfd`. These identifiers locate evidence;
neither attempt establishes task completion.

## Remaining boundary

The package mismatch is resolved and the requested persistence tests pass.
The owner subsequently authorized investigation of the remaining suites. The
supported plan amendment retains the standard tier and now covers three
test-only repairs:

- Header bounds tests configure the same mapped `useApiHealth` export consumed
  by the screen, rather than a separate automatically mocked module.
- Calibration's press helper awaits the asynchronous event handler without a
  nested interaction scope. Its separate live-map fixture publishes persisted
  anchors when confirm refreshes the map, rather than permanently returning an
  empty snapshot. Additional assertions require no refresh after a partial
  failure and exactly one refresh with the saved anchors after success.
- Keyboard submission starts with the canonical React Native factory and
  overrides only its TextInput host.

All original assertions remain. Production layout, keyboard behavior and anchor
transactions are unchanged. Fresh revision-3 full attempt
`f2a40904-884f-430e-aa5a-6fade65851b8` passed every step before `test`,
including typecheck, lint and package contracts. Parts ID improved to 206
passing suites, one failing suite, 2,630 passing assertions and one failing
assertion. The remaining calibration badge failure reproduced in an exact
isolated retry. The native draft suite, header tests and keyboard mock checks
passed. API and component-preview tests passed; `serve-proxy-smoke` was skipped.

After correcting the live-map fixture, exact diagnostic attempt
`279ebad5-624e-4216-8029-f2438d2ec5e2` passed the complete selected workflow.
The preceding diagnostic also exposed an overbroad newly added badge assertion
after delete: deletion refreshes editable anchors, not the independent live-map
snapshot. That added assertion was removed; all original delete assertions
remain. Earlier failures and diagnostic records remain retained. This is a
test-fixture correction, not an intermittent-failure classification.

## Assigned-tier result before synchronization

Fresh full attempt `e45400e9-474d-48fd-9a49-d908349e6bdd` ran the admitted
revision-3 `test-standard` workload to terminal **PASS: 57/57 steps** in
1,043 seconds, within its 1,800-second execution budget. No earlier failed
step was reused as successful evidence and no intermittent-failure exception
was needed.

- Parts ID: all 207 suites passed; 2,631 assertions passed, 10 skipped.
- API serial leg: nine suites passed and one skipped; 106 assertions passed,
  two skipped. API parallel leg: all 125 suites and 1,938 assertions passed.
- Component-preview leg: all 21 suites and 291 assertions passed.
- Proxy smoke: all 12 checks passed.
- Typecheck, lint, draft-storage tests, the three repaired test boundaries,
  canonical package checks, historical-admission fixtures and gate/distribution
  contracts all passed.

The reported skipped tests were existing suite skips, not exclusions added to
make this task pass. No required tier step was skipped. Private terminal and
per-step evidence remains in `.local/validation-attempts/` under the attempt ID.

Tested implementation SHA-256:

| File | SHA-256 |
| --- | --- |
| `artifacts/parts-id/utils/importDraftStorage.ts` | `33c98b1504b219795bfac47f7a4a98953d3250eefbbab05513088969221bdb95` |
| `artifacts/parts-id/__tests__/importDraftStorage.test.ts` | `c96430389f19e18322762fd61fff33f5d26a2aea282b679d876e621b73dc5d3e` |
| `artifacts/parts-id/__tests__/adminMapCalibrationWorkflow.test.tsx` | `b49b4dc119581e0b356d9677d013d6d9cf187526148f3d1c753c49777690db77` |
| `artifacts/parts-id/__tests__/adminNavRows.test.tsx` | `6ac9f0ae209635a7ac40dc1027b7711c1de13e549ce2a64f6e9218052388ffa4` |
| `artifacts/parts-id/__tests__/searchKeyboardSubmit.test.tsx` | `b00974f0193d4e3c6fd4addc037ce36535bf3fe0212e18c8489b1d0ba6450d00` |

The failure assertions detect the original destructive algorithm because, after
the old draft is cleared, rejecting either a replacement chunk or its final
marker makes a fresh load return no draft rather than the expected original.
The successful-replacement assertion separately rejects implementations that
never publish new content. No device process termination was performed; restart
restoration is observed through fresh module instances over retained storage.

## Synchronization with newer main-project changes

Completion encountered source conflicts while synchronizing with main. The
resolution preserved the selected observed-long-runs package and regenerated
its distribution with 127 required entries. Historical-contract conditions
were equivalent on both sides and were retained. Package source provenance
continues to name the owner's supplied archive.

Main also introduced atomic three-anchor confirmation. The merged workflow
retains its complete-set retry and public-read assertions, plus this task's
checks that failure leaves the live snapshot untouched and refresh publishes
the saved content. The test now explicitly completes the live-map refresh
separately, rather than having a synchronous fixture imply immediate activation.
The keyboard fixture retains main's equivalent canonical-factory call.
These changes preserve incoming functionality rather than restoring the old
sequential-write contract.

The native persistence implementation and owning regression suite remain
byte-identical to the passing target above. Admission checks still pass for
revision 3, the same contract pins and standard tier. The previous full PASS
does not certify the changed merged workflow or regenerated distribution;
completion validation and review must assess the synchronized state.

Native task completion is submitted separately and is not implied by this
document.
No independent verification was selected. No production deployment, other
workspace propagation, or runtime mirror update is claimed.

## Completion gate outcome after synchronization

Completion run `RYT-yDtvi1rbkOZD9UNai` failed; the task was not marked complete.
Its code review passed. The completion service launched all four registered
tiers despite this task's standard-only binding:

- Fast and standard-plus rejected the pending context as bound to another tier.
- The observed standard command created full attempt
  `07a45917-bec0-4ea4-9aa8-1a8d5a65ed8e`, which passed the checks before
  typecheck, then rejected `inputs changed during step execution` after
  typecheck. The report labels this `disposable-database-setup`, but the raw
  log identifies an input-fingerprint change, not a database setup error.
- Heavy ran outside the assigned tier and failed at `verify-fts`. Its output
  is not a replacement for a standard-only completion result.

No additional baseline waiver, tier amendment or validation-configuration
change was made to bypass these failures. The merged state remains
**INCOMPLETE** pending resolution of completion's multi-tier dispatch and a
stable complete standard-only validation run.

The owner then authorized that completion-selection repair. See
`standard-completion-selection-repair.md` for the implemented one-target
configuration, passing maintenance controls and retained strong input checks.
The live completion registry now exposes only the assigned standard command;
the four tier workloads and lightweight Project button remain available.
No heavy-tier defect was repaired or waived. A fresh complete standard run
must validate this repaired, synchronized target before acceptance.

## Native provider-contract correction (admitted revision 4)

The next completion dispatched only standard, confirming selection was repaired.
Observed run `4c938a4e-dfed-4f8d-ab89-fd028621c7f2`, full attempt
`5bbf9c37-b693-4fd0-9942-e8680a347518`, stopped at `tsc` after the compiler
succeeded: `input-drift.json` identified mode changes to
`lib/api-client-react/src/generated/api.ts` and
`lib/api-zod/src/generated/api.ts`. Both now have mode `0600`.
No permissions, files or fingerprint checks were exempted. This is failed
validation, not a compiler failure or a passing application result.

Completion review also found the installed SecureStore API rejects colon keys.
The old permissive Map mock hid this incompatibility, so prior draft-suite
passes did not prove native provider compatibility. The original native
namespace was already invalid; retaining it would not satisfy working native
persistence. Revision 4 was amended and guarded before application changes,
under the existing preservation requirement and owner's instruction to continue.
Its tier and contract pins are unchanged.

Native account keys now encode each exact UTF-16 code unit as four hexadecimal
digits. All native suffixes use dots; every key uses only the installed API's
accepted characters. This also avoids sanitization aliases between distinct
account IDs. Web's existing colon keys, AES-GCM envelope and IndexedDB key
storage are unchanged. No invalid colon-key migration is attempted: the
validating native API cannot have written those keys. Unversioned count/chunk
data is supported within the compatible namespace, not represented as evidence
that historical invalid keys existed on real devices.

| Requirement | Detecting guard in `importDraftStorage.test.ts` | Current evidence |
| --- | --- | --- |
| Real native key compatibility | Get/set/delete and fault injectors enforce the SDK regex; old colon, empty, slash, percent and space keys reject | Implemented; current bound tier pending |
| Previous draft survives chunk/commit failure | Both iOS and Android cases reload storage and require exact original content with staging removed | Implemented; current bound tier pending |
| Successful publication restores new content | Both platforms reload and require replacement; only active generation remains | Implemented; current bound tier pending |
| Interrupted staging is ignored | Seed a partial unpublished generation, reload, require original and removal of staging | Implemented; current bound tier pending |
| Publication survives later cleanup failure | Fail deletion of previous generation after commit, reload, require new content and cleanup | Implemented; current bound tier pending |
| Owner isolation and explicit logout cleanup | Punctuation/Unicode IDs remain distinct; failed replacement then clear leaves no data | Implemented; current bound tier pending |
| Web storage remains compatible | Existing encryption/reload/expiry/corruption tests plus exact unchanged web key assertion | Implemented; current bound tier pending |

The current diagnostic adapter requires a failed full attempt at the same
sealed revision; revision 3's failures cannot authorize a revision 4 filtered
retry. Therefore use the fresh full assigned standard workload, which includes
the owning suite, rather than bypassing admission for an unguarded focused test.
Prior passing evidence remains historical. No device storage fault or physical
restart has been claimed.

## Revision 4 first full run and retained-archive correction

Completion review passed. Observed standard run
`d9b42231-d7d0-4d18-abc6-355015033ce9` (full attempt
`43fcbcd9-3582-4e23-8e77-01a2336b5e6a`) passed typecheck and all preceding
checks through spec-check tests, then failed `failure-gate-package-sync`.
The application `test` step was not reached, so no current native unit-suite
result is inferred from that run. It remains FAILED, with no baseline waiver.

The validated tracked ZIP was missing the four new required maintenance files,
even though preparation had verified a refreshed working copy before submission.
Inspection of the resulting commit and archive manifest confirmed the older
archive was retained; the mechanism replacing the working copy was not observed.
The supported publisher regenerated the archive, all 128 required entries passed
its read-only check, and the refreshed ZIP was explicitly staged and committed.
The read-only package check passed again against that committed state.

This is a package-delivery correction within the already authorized maintenance,
not a tier/workload or application-plan change. Keep the admitted revision 4
standard binding and run fresh validation; earlier step results cannot validate
the changed target or supply a complete PASS.

## Subsequent main synchronization

Completion paused for newer main changes before dispatching validation. Merged
the incoming active-step exception bookkeeping and stronger failed/not-skipped
assertions with this task's per-path content/mode diagnostics and permission
mutation fixture. Kept a single active-step variable; no checks or features
were removed. Regenerated the binary distribution through its publisher rather
than merging generated bytes. The rebase completed and revision 4 admission
still passes with its original standard binding and contract pins.

The first post-merge maintenance check reached and passed the combined recovery
fixtures, then its workspace-root no-plan probe consumed the completion context
queued before the rebase and failed for missing per-file checkpoints. This is a
failed maintenance observation, not application evidence or a baseline waiver.
After confirming that transport was consumed, a serialized retry with no pending
transport passed both configuration and complete runtime maintenance contracts.
Their synthetic FAILED/PENDING lines remain expected negative controls.
Completion context must be queued after maintenance fixtures, not before.

The complete standard workload remains required against this merged target.
