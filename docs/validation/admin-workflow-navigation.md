# Admin workflow navigation delivery

## Scope and admission

Task 2386 implements the approved workflow grouping without backend, API,
authorization, schema, global-header, or inventory-row behavior changes.
The admitted plan is `.local/tasks/24363257-3d6d-41bb-ba87-46ac81e92daa.md`,
revision 1, bound to `test-standard`. Its local admission and both declaration
guards passed before application changes. Separate independent verification was
not selected.

## Requirement-to-delivery map

| Requirement | Delivery | Evidence and disposition |
|---|---|---|
| Preserve the four hub sections and remembered section | Existing section restoration retained; per-section workflow choices live in screen state | `adminNavRows.test.tsx`: restoration, hub return, workflow restoration, touch-target size and selected accessibility state passed |
| Group imports | Catalog includes spreadsheet/paste and PDF import; Floor Plan remains on the same simple page | `adminNavRows.test.tsx` checks PDF import appears only in Data Import; existing import handlers were not changed |
| Separate enrichment and setup | Enrichment contains keywords, measurements, Quick Enrich, Enrich All, manual description review and database expansion; AI Setup contains existing status/provider/model/fallback controls | Navigation, enrichment, AI-status and browser interaction suites passed |
| Separate warehouse workflows | Inventory contains add/measure, browse/edit and CSV export; Scanning & Shelves contains barcode assignment and both shelf tools | Navigation checks plus existing search add-part shortcut, inventory pagination and retry cases in `adminQueryWorkflow.test.tsx` passed |
| Separate people, operations and analytics | People contains users/inbox; Operations & Logs contains SQL, backups/history and both logs; Analytics opens the existing dashboard | Navigation, query, backup and browser interaction suites passed |
| Keep maps together | Dashboard Map Tools includes calibration and existing external map links | `adminMapToolsSection.test.tsx` passed, including configured/missing-domain behavior and external map actions |
| Preserve running work and pending reviews | Screen owns state and polling; activity links reveal enrichment/review and backup work; typed description edits are retained before blur | `adminEnrichmentWorkflow.test.tsx` switches away during a running job, returns through the activity link, verifies completion; pending-review case edits a field, switches tabs, returns, saves and discards |
| Preserve shared API controls | API status/restart remain in the existing header | Existing narrow/wide header checks in `adminNavRows.test.tsx` passed |

The rendered tests exercise the actual screen and controls, not a separate
navigation model. Hiding/removing relocated tools, resetting state on a workflow
switch, or dropping focused description edits would fail the corresponding
assertions.

## Observed validation

- Seven focused Admin suites: **103 tests passed**. Six suites passed together;
  after correcting the navigation test's PDF component stub to use React Native
  Text, that suite passed independently with 22 tests.
- Parts ID TypeScript check passed.
- ESLint on the changed application files passed; `git diff --check` passed.
- The unauthenticated preview capture reached the Parts ID startup screen; it
  does not establish a signed-in visual check of the Admin screen.
- Full registered `test-standard` run `Bb1u9e83E1N-6AVEMtrwb`: **STOPPED**, not
  passed. Its observer run is `c2281e21-a5b9-45bd-a187-dc4de839da0b`.
  The validation service exhausted its polling budget at about ten minutes while
  `port-authority-contract` was executing. The observer subsequently recorded a
  missing-terminal-worker failure. This is not a completed product-check result.

## Recovery and remaining blocker

The owner's explicit environment-scoped authorization was used with the existing
`serial-lock.mjs --owner-recover` operation for the original prior-boot lease.
That operation returned `recovered`, archived the exact original lease/state
under its private recovery directory, left the original worker state unchanged,
and explicitly recorded cleanup and validation PASS as **false**. A subsequent
normal admission acquired and released the lock successfully.

The stopped full run created a different lease with **same-boot** unfinished
worker state. The owner and supervisor are absent from the current process view,
but there is no `reaped.json` or other positive cleanup confirmation.
The existing owner-recovery operation explicitly rejects this case:
`same-boot uncertain workers require ordinary positive finalization, not owner recovery`.

The exact missing capability is authentic terminal cleanup evidence for that
same-boot validation supervisor, or a supported containment/control route that
can establish its entire workload has ended. Process absence alone is not that
evidence. The lease, persistent guard, worker records and logs remain preserved.
No replacement lock, fabricated finalization, new broad run, baseline waiver or
manual deletion was used.

**Completion state: BLOCKED.** Implementation and scoped checks are delivered;
full bound-tier completion evidence remains unavailable. Do not mark the task
complete or start conflicting validation until this ownership is resolved.

## Subsequent standard-run repair

After a genuine boot change, the supported exact prior-boot recovery operation
retired that stopped run's lease while preserving its original evidence and
false cleanup/PASS disposition. A monitored full standard run then passed the
previous stopping point but exposed a distinct API-spec fixture teardown
defect. That defect was repaired, including retaining nested codegen proof
through Jest teardown. The next full run exposed outdated Expo Router mocks in
three Admin suites; those mocks and the user-filter test's refreshed host lookup
were updated. The final task-bound standard attempt passed all **57/57** steps,
including typecheck, lint, API-spec tests, and the complete workspace test step
(203 Parts ID suites, 125 API server suites, and 9 Canvas suites; documented
skips retained).
See [the fixture-lifetime repair and current recovery boundary](api-spec-fixture-evidence.md).
The failed same-boot lease was later retired only after the owner-selected
compute restart changed the boot identity and the exact prior-boot recovery
checks passed. Its archive still records cleanup/PASS as false. The successful
full-run evidence is task attempt
`21c43429-becb-4aa5-a41b-22978d72f7cf`, bound to plan revision 1 and
`test-standard`; the current full-tier completion state is PASS.
