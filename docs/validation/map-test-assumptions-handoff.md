# Map validation test repair

## Scope and admission

Task 2539 was admitted before implementation as local plan
`059cfcfb-d330-42c9-83ea-a0f87c29c10b`, revision 1, bound to `test-standard`.
The admission check passed with Failure Gate contract
`359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`
and Regression Guard contract
`0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
The baseline catalog was version 1 with zero records. No failures are ignored.
Separate read-only verification was not selected.

The approved plan classified this as a material compatibility/behavior repair.
Investigation found that production behavior did not require modification:
the delivered changes correct test fixtures and lifecycle simulation only.
No sanitizer, map, asset generator, generated asset, or validation machinery
was changed.

## Root causes and historical comparison

### Original SVG versus generated fallback

`warehouseMapWebRendering.test.tsx` imported `warehouse-map-raw.ts`, then
asserted that it contained a color profile. Commit `5e13c9df` intentionally
removed the unused large ICC blob from generated fallback strings to avoid
blank maps on low-memory devices. The shared generator still explicitly
performs that optimization. The original `assets/warehouse-map.svg` retains
the profile.

The sanitizer introduction (`0f624fb9`) already allowed ICC data on
`color-profile`. Comparing `3da2d16a` shows only TypeScript non-null assertions
and comments at the relevant element-name checks, not a new element-removal
policy. The web scene builder calls the shared sanitizer; it cannot preserve
an element absent from its input.

The preservation test now reads the original SVG. Separate coverage checks
that the optimized fallback still renders. Reintroducing the large blob into
the generated asset would undo an intentional performance fix, so the
generator and generated assets remain unchanged.

### Multiple map focus effects

The exact-bin fixture stored a single `useFocusEffect` callback.
Commit `4954367a` added a second legitimate focus effect for native offline
inventory refresh. This replaced the pending-navigation callback in the test
harness, so no aisle/section focus was established before the fixture called
`onFocusConsumed`. The runtime router supports both effects.

The fixture now registers committed callbacks in a set using React effect
setup/cleanup, replacing stale callbacks on rerender and removing them on
unmount. Simulated focus invokes all registered callbacks. Production exact-bin
decline/reopen handling from `0394beb6` remains unchanged.

## Requirement-to-delivery map

| Label | Expected outcome | Delivered guard | Evidence / disposition |
| --- | --- | --- | --- |
| R1 | The original bundled floor plan retains its harmless ICC profile and artwork. | `warehouseMapWebRendering.test.tsx`: original-source presence assertion, resulting profile presence, expected viewBox/root, more than 100 paths, no scripts/foreign objects/event handlers. | Corrected input fixture; validation outcome recorded below. |
| R2 | The memory-optimized generated fallback remains usable. | Same suite: profile intentionally absent in input, correct rendered frame/root/artwork, unsafe-content assertions retained. | Additional case; no generated files changed. |
| R3 | ICC data survives sanitization while non-ICC data and active content do not. | Same suite: synthetic ICC and HTML-data profiles plus script/event-handler input; safe href preserved, unsafe href removed, artwork retained. | Exercises the shared sanitizer through the web scene, including its serialization path. |
| R4 | Decline preserves the map; pinned-item action reopens single or multiple bins; consumed offers do not repeat and stale pins clear the action. | `zoneSelectionFlow.test.tsx`: existing eight exact-bin follow-up cases, now exercising every committed focus effect; also asserts pending focus/intent consumption. | Assertions retained; fixture corrected rather than weakening app behavior expectations. |

The old single-callback fixture necessarily skips pending-navigation
consumption after the second hook registers, causing R4's offer assertions to
fail. R1 now first proves the original fixture actually contains the profile;
a sanitizer dropping it then fails the output assertion. R3 distinguishes
safe and unsafe data at the same element/attribute boundary.

## Validation

The supplied task records nine isolated failures on the earlier main revision.
This execution did not repeat unguarded direct Jest commands: the current
admission `focused` route is API-only, and the Parts ID exact-test diagnostic
route requires an existing failed bound `test` step and one exact test name.
Neither route supports an initial two-suite Parts ID run. No gate changes or
alternate runner were introduced to circumvent that limitation.

The assigned full `test-standard` workload passed all 57 steps on 2026-12-07.
Attempt `b5ad77b2-7615-428c-978c-71786e57336c` ran against admitted revision 1
and ended `PASSED`, rerunning 406 test files without checkpoint reuse.
The exact supported invocation was:

```sh
TASK_PLAN_FILE=.local/tasks/059cfcfb-d330-42c9-83ea-a0f87c29c10b.md \
TASK_LOCAL_ID=059cfcfb-d330-42c9-83ea-a0f87c29c10b TASK_PLAN_REVISION=1 \
node scripts/run-locked-tier.mjs .local/tasks/059cfcfb-d330-42c9-83ea-a0f87c29c10b.md
```

Both changed suites passed in that run. Parts ID reported 208 passing suites
and 2,711 passing tests, with 10 existing skipped tests. There were no failed,
timed-out, or incomplete suites. Type checking, lint, security assertions,
code-generation checks, and all remaining standard steps also passed.
Execution took 1,422.7 seconds after acquiring the lock, within its
1,800-second budget.

Detailed local evidence is retained in
`.local/validation-attempts/b5ad77b2-7615-428c-978c-71786e57336c/`
(`terminal.json`, step records and result records). The background execution log
was `/tmp/replit-background-tasks/41261280-fd29-4d8f-beb6-24d4b7834d69.log`.
This tracked handoff preserves the outcome when local/temporary logs are absent
after merge. Only this evidence section was updated after the passing workload;
the tested code and tests have not changed.

A preview screenshot reached the normal startup screen, not the signed-in
map. No claim of signed-in UI verification is made. There are no production UI
changes in this task and no browser-testing run was needed.
