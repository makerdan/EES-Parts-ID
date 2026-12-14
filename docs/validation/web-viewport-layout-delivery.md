# Web viewport layout delivery

## Current outcome: PASS — revision-7 standard run passed (57/57 steps)

Native assignment: **#2401 — Keep Web Layout Viewport-Sized**.
The replacement was provisioned through the supported route. The #2408 main
update was merged into this task branch. Revision 4's final standard attempt
failed with four Parts ID failures; test-only corrections followed. Revision 5's
one authorized fresh standard attempt also failed: two translation-hint cases in
`searchResultsViewport.test.tsx` hit `recordQuery(_kw).catch(...)` with a test
mock that returned `undefined`. The shared-frame suite, API-server and
mockup-sandbox suites passed.

After being informed of that terminal result, the owner authorized one more fresh
standard run. The supported revision-7 amendment and exact-context read-only
admission check passed with the existing scope and tier. The test now flattens
React Native style arrays before checking effective padding; this test-only change
does not alter application behavior. The authorized revision-7 run then passed: attempt
`e782c398-3b44-434f-bc55-999c3dda3faf`, standard tier 57/57 steps. The
empty baseline catalog does not authorize ignoring failures.
Browser observations now include the accessible signed-in areas and the corrected
landscape search flow, with the explicit limitations below. This is not PASS.
Administrative closure/merge of the former assignment is not feature delivery.
The owner-directed exact-lease quarantine below supersedes the earlier lock
blocker; it does not supply passing workload evidence.

Admitted context:

- `TASK_PLAN_FILE=.local/tasks/3570d9ed-a090-4b4b-86a0-93453d23dc0f.md`
- `TASK_LOCAL_ID=3570d9ed-a090-4b4b-86a0-93453d23dc0f`
- `TASK_PLAN_REVISION=7`
- Bound tier: **standard**.
- Sealed plan SHA-256:
  `31667802e0f937b71eedccca73668ceea404184ab7c03b28a164883f206dcce4`.
- Both declaration guards and the read-only check passed with the same matching
  Failure Gate and Regression Guard runtime fingerprints listed below.
- The complete candidate included the owner's exact-lease quarantine exception;
  no historical seal or claim was reused. Earlier blocked observations below
  remain historical, not the current admission disposition.

Preflight inspected source snapshot
`2bb216f6fcd48688435d1b15f9bbc643a766b5d1` in this isolated executor.
This is an inspected snapshot, **not a tested implementation**.
Separate independent verification: **not selected**.

## Governing context

Canonical sources were read under `.agents/skills/`, including the normative
Failure Gate Unified and Regression Guard references. The read-only
`currentContracts()` check succeeded against the independently tracked
`docs/validation/admission-contracts.json`:

| Contract | Actual matching runtime fingerprint |
|---|---|
| Failure Gate Unified | `aa61cf97262dc7a9a2ef50604ac89c74a0cc35fd89516bbf262aff3248df513d` |
| Regression Guard | `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4` |

Package-relative normative fingerprints are respectively
`93b7acdb815b3a486751ee9999db60e0b50204982ba2ebcee0af24f793b9f525`
and `1e19c766f4eb453d7a123df93a10ea43925dc520a10f6fa078b9143d1d2bf4a3`.
These use a different encoding from runtime fingerprints.
The older current-pin claims in `task-admission.md` are not substituted for
the actual selected pin and successful source comparison.

Unified Light supports the requested narrow web layout change, reuse of existing
tests, and no additional review or infrastructure. The material accessibility
and compatibility classification and planned R1/R2 coverage remain applicable.
Ordinary assignment authorizes this scope, but does not waive local admission.

`failure-baseline.json` parsed as version 1 with an empty records array.
At initial preflight the intended tier was **standard**, not yet bound.
`validation-steps.mjs` composes it from FAST plus STANDARD_EXTRA, including root
`pnpm test`. Current binding and actual run evidence are recorded separately.

At initial preflight the root returned font startup before its providers; the web
tab bar had absolute positioning and an 84px allocation; results used the
75%-window-height maximum for mobile layouts. These source observations supported
continuing the sizing investigation after admission, not a universal overflow
diagnosis or measured browser result.

## Exact recovery observation

The actual canonical `.local/serial-validation.lock` was present with SHA-256:
`e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`.
Its retained worker state says `running`, its boot differs from this executor,
and its proof directory has no original reaped publication. Numeric owner and
supervisor PIDs were not visible. None of these facts establishes termination.
No matching replacement claim was found in accessible local claims; inaccessible
environments were not assumed empty.

The supported `serial-lock.mjs --owner-recover --resource validation` route was
invoked under standing recovery authorization with that exact hash and native
reference `#2401`. An initial request using `2401` without `#` was rejected by
input validation (exit 2); the corrected exact-reference request exited **4**:

```json
{
  "operation": "owner-authorized-stale-lease-recovery",
  "status": "capability-denied",
  "capability": "complete-workload-termination-or-resource-boundary-fencing",
  "detail": "No verified complete original-supervisor proof or supported exact-workload host termination/resource fence",
  "dispatchInhibited": true,
  "workerCleanupConfirmed": false,
  "validationPass": false
}
```

The supported route retained its private request at
`.local/serial-validation.lock.recoveries/owner-v2-e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94/request.json`.
Its inhibition prevents participating new dispatch; it is not a fence against
historical work. Lease, guard, worker evidence and admission history were not
manually modified or removed. No unrelated services were stopped.

Provisioning was deliberately not queued behind this unresolved prerequisite.
No recovery policy or runner changes are part of this delivery.

## Requirement-to-delivery map

| Label | Planned outcome and guard | Actual delivery | Disposition |
|---|---|---|---|
| R1 | Shared web frame bounds startup/auth/stack/tabs; oversized content and mounted resize cases in `webViewportLayout.test.tsx`, with native sizing preservation and safe omitted-constraint negative control | `WebViewportFrame.tsx`, root composition, shrinkable web `DismissKeyboard`, relative web tab allocation. The DOM-contract suite ran in the final standard attempt; its omitted-constraint negative control failed because the test regex removed the `#root` token from a grouped selector instead of the standalone viewport rule. The React Native mock smoke check also rejected the suite's inline mock factory. Both test-only causes were corrected and the suite passed in the revision-7 standard run (attempt `e782c398`). | PASS (automated contracts); rendered observations and gaps remain as recorded below |
| R2 | Navigation/final content/actions remain reachable for long results/forms/dialogs and locally wide panels; extend `searchResultsViewport.test.tsx`, `searchAdvancedFiltersModal.test.tsx` and additionally affected owning suites | Search web results use remaining flex space; native retains 75% cap. Compact-height web uses mobile filter controls. Settings panel/body, filter panel/body, reference header, aisle sheets, SSO error and import table have local bounds/reflow/scroll ownership. The final standard run executed the owning cases; two platform instances of the translation-hint test failed to locate the Search button by role/name. The test now uses its accessible label. Later recordQuery-mock and style-array test corrections followed; all owning suites passed in the revision-7 standard run (attempt `e782c398`). | PASS (automated contracts); accessible dialogs/results/query table/navigation were observed with stated gaps |

Rendered matrix: see `web-viewport-browser-observations.md`. Public login/signup
were measured at 1440×900, 768×1024, 390×844 and 844×390, including mounted resize,
document bounds, internal short-height scrolling and final action reachability.
Login keyboard focus was observed at 844×390. Redirects are not observations of
protected screens. Admin, signed-in tabs/overlays, map gestures, browser zoom,
theme changes, mobile toolbar/keyboard and native-device behavior remain
unverified. No mocked geometry or source assertion is pixel-level evidence.

## Historical continuation before the owner's quarantine exception

This section is historical. The later explicit owner direction and successful
manual quarantine supersede it for this one lease. Do not retry the guarded owner
route or contact support under the current instruction.

Obtain authentic complete original-supervisor finalization for this exact retained
incarnation, or an actually supported exact-workload termination/resource fence
through separately authorized recovery maintenance. Owner authorization alone,
missing PIDs, boot mismatch, task merge and fixture success cannot supply it.
Do not ask the owner for original receipts or delete the exclusion.

After supported recovery succeeds, reconcile preserved claims/history, prepare the
replacement draft at its planned path, provision with this replacement's native
reference, export the exact returned context and pass the read-only admission
check before application changes. Then perform the unchanged R1/R2 implementation,
requested single browser session and one admitted standard completion workload.
No application acceptance requirement has been deferred or declared satisfied.

## Authorized recovery maintenance follow-through

The owner subsequently explicitly authorized separate recovery maintenance to
establish supported termination or fencing for this exact retained workload,
then continue application admission only if recovery succeeds. This authorization
is sufficient for the scoped maintenance; no repeated owner approval is required.

A bounded read-only assessment of source snapshot
`f9fe83bdb6e82620b56e93cb3f3fc24d84f8ca60` found:

- The lease still matches the exact authorized SHA-256 above. The existing
  owner-recovery inhibition and immutable request remain present.
- The root and two retained nested worker states all still report `running`.
  No original `reaped.json` was found in their bounded retained evidence tree.
  Their state records contain no historical containment or fencing binding.
- The root's boot differs from this executor, though its recorded PID/mount
  namespace strings match. Neither circumstance proves continuity or cleanup.
  Numeric owner and supervisor PIDs remain invisible.
- No system manager, system D-Bus or user-bus endpoint was available at the
  documented inspected locations. Root `cgroup.kill` is not writable;
  `cgroup.procs` is writable. Current shell cgroup membership identifies this
  inspection invocation, not the historical workload.
- The supported recovery code still requires complete original-supervisor proof
  and nested finalization. No host termination/fencing adapter is installed.
  Installing a launcher or containment group now cannot retrospectively establish
  membership of the historical workload.

The current official Replit documentation search returned
[Task lifecycle](https://docs.replit.com/features/agent/task-lifecycle) and
[Console](https://docs.replit.com/features/workspace-tools/console). It identified
no documented generation-bound complete-workload termination receipt or effective
resource fence across isolated task copies. Task Stop and compute restart were
not promoted to that guarantee. This reports the inspected exposed interface,
not a claim that Replit has no internal host containment capability.

No new kernel fixture, broad workload, supervisor signal, service stop, host
restart, recovery-policy edit or admission attempt was justified by these
unchanged prerequisites. The previous exact-target recovery denial remains the
observed operational result; an identical request was not needlessly repeated.
No safe new adapter could be implemented against a real available capability.
**Maintenance assessment finished; operational recovery remains BLOCKED.**

The remaining step is host-assisted reconciliation: establish an authentic
binding to the original execution domain and obtain complete termination or
resource-fencing evidence for that exact retained workload. This cannot be
supplied by another owner authorization or by an invented local success marker.
Replit's documented technical-support route is the signed-in help menu or
<https://replit.com/~?supportform=true>. No support request was sent by the Agent.
Provide the exact lease fingerprint and missing-capability description above,
not private worker tokens, environment contents or credentials.

Once genuine support and a compatible guarded recovery route are available,
reconcile the retained request before retrying; do not silently replace its
immutable authorization payload. The application task remains incomplete and
unadmitted, with all R1/R2 and browser/standard requirements unchanged.

## Owner update and recovery retry

The owner stated that the validation run holding the lock is idle and will remain
so, and asked to continue. The exact retained owner-recovery request was retried
against the unchanged lease. It again returned **capability-denied** for
`complete-workload-termination-or-resource-boundary-fencing`, with
`workerCleanupConfirmed:false`, `dispatchInhibited:true` and
`validationPass:false`. The owner's statement was not substituted for a
generation-bound stop receipt or effective resource fence. The lease and
inhibition remain in place; no admission, application edit or validation run
followed. The smallest supported next step remains host-assisted confirmation of
complete termination or an effective fence for this exact workload.

## Exact-lease owner-directed manual quarantine

The owner explicitly directed a one-lease exception to the prior-boot restriction,
specified four checks and move-only quarantine, and prohibited another guarded
owner-recovery attempt or support contact. No general recovery policy was changed.

All checks passed under the existing persistent kernel guard:

- Lease SHA-256 matched
  `e3749a3bb0234c25e3a44ed0c6b69e1a9d7a756ca4608fe660927744da2e0a94`.
- Its exact worker state's boot ID was
  `ec5727b0-cc56-4b34-9c11-201976b08c39`, different from current
  `afd4e975-ae35-43b6-9e75-5e43f422e923`.
- PIDs 163017 and 163070 were absent (recorded start ticks 262291 and 262443).
- No running serial-lock, owned-worker or validation process was observed.
  Only the inspection command's own ancestor chain was excluded from matching.

The lease, entire workers directory and owner-recovery inhibition were **moved**,
not deleted or edited, into
`.local/lock-recovery/20261127T214407203028Z/`. Its private `recovery.json`
records the required reason, hash, both boot IDs and checks. The persistent guard
and `.local/serial-validation.lock.recoveries/` remained in place.

This is an owner-directed manual quarantine, not a successful guarded recovery or
new proof from the historical supervisor. The interrupted run stays **INCOMPLETE**.
No tier result, seal, identity or historical evidence was relabeled. Application
work still requires normal supported admission and its unchanged standard tier.

## Implementation and remaining validation

Implementation target: working tree based on
`29478568301793ee3e79074d4d20af9c83aeccf2`. The 17 changed/new application and test
files have aggregate SHA-256
`821dd8484659d2e136b6d32d7f647ddf3b0a7f36d92be50b56622e479515ee52`
(sorted relative path, NUL, file SHA-256, LF). This identifies the written target,
not a fully tested snapshot. Documentation/progress-only changes are excluded.

The implemented design remains the approved responsive frame, not scaling.
`WebViewportFrame` supplies 100vh fallback then 100dvh for the shared root and web
modal portals without adding global overflow suppression or zoom interception.
Startup/font loading, Clerk loading and the full route stack share it; native
receives only its original children. Web bottom navigation reserves its actual
84px normally, or 52px plus safe-area bottom in short landscape, via normal
layout. Existing screen/map/list/form ownership is retained.

Local constraints addressed source-observed risks:

- Settings formerly imposed a 220px body minimum in addition to panel padding,
  title and footer. The web panel is bounded and its body alone can shrink/scroll.
- Floating filters formerly allowed a 480px body irrespective of their region.
  The web sizing chain is now shrinkable/bounded; short-height browsers use the
  compact full-screen filter surface instead of consuming the results area.
- Aisle summary details formerly had no panel height bound; web details now scroll
  while close/browse actions remain outside. Empty state retains its close action.
- The reference header now wraps on web rather than forcing its action row and
  title to remain side-by-side. Callback error content has a web scroll owner.
- Import preview columns have local horizontal scrolling and a 720px inner width;
  native rendering is unchanged. Existing query-result horizontal scrolling stays.

These are source/constraint assessments, not pre-change pixel measurements.
The Metro web bundle returned HTTP 200 after the coherent code batch; this checks
bundling, not the unexecuted component cases or signed-in rendered acceptance.
No auth/backend/API/schema/data behavior, packages, deployment or general
validation infrastructure was changed. Separate filter-reset and Admin header
ownership remain outside this task.

### Actual standard workload outcome

- Registered command: **test-standard** (`pnpm run test-standard:observed`).
- Validation service run: `zcZhOJ9b3BSdeZ1ncpQQo`, **FAILED**, exit 1.
- Observation run: `0875e3dc-46ba-49d8-a9b8-182589516d4c`, terminal FAILED.
- Bound attempt: `7eeca117-949f-43ea-931b-cc843d85e53d`, terminal FAILED.
- Retained log:
  `validation-runs/0875e3dc-46ba-49d8-a9b8-182589516d4c.log`.
- The first 22 registered setup/contract steps passed. During
  `public-repository-boundary`, the runner rejected **inputs changed during step
  execution**. The browser session wrote its report concurrently with validation;
  the changing input fingerprint invalidated continuation.
- The report labels the catch-all failure `disposable-database-setup`, but the
  underlying log is an input-change rejection, not evidence of a database outage.
- Typechecks, lint, bundle contracts and app tests were **SKIPPED** by fail-fast.
  Negative controls are written, not executed. No new baseline ignores were added.

A checkpoint resume cannot reuse a changed fingerprint. The supported diagnostic
route requires a recorded failing registered step; the app-test step never ran,
so it cannot be used to bypass this failure. The task explicitly permits one
broad completion dispatch, which has been consumed. A fresh full standard run
needs explicit owner direction; do not launch it silently or relabel this run.
Do not overlap future source/report writers with validation.

### Actual browser outcome and access prerequisite

The one requested tester completed a single unauthenticated session. Login and
signup document dimensions matched the four requested viewports. In 844×390,
local scroll owners held 716px and 726px content in 390px client regions; final
actions were reachable by internal scrolling. Mounted resize and login Tab focus
were observed. A transient 8px callback-redirect measurement is retained in the
browser report as unconfirmed, not a clean callback PASS.

No documented approved development test-admin identity was available. An existing
personal admin account was not impersonated without specific approval, and no
identity or approval record was created/changed. Signed-in tab/route/overlay/Admin
geometry, one tall dialog, one wide table and map interaction therefore remain
unobserved. Owner confirmation of an existing development admin to use for
read-only programmatic browser access would unblock that part of the same session.

The native task remains incomplete. Quarantine and admission succeeded; full
layout acceptance and standard-tier PASS have not been established.

### Owner-authorized continuation and supported amendment

The owner selected **Continue both checks (recommended)** after the full
explanation of the report-write failure, the original broad-dispatch limit and
the proposed existing-development-admin browser access. Revision 1 and its failed
attempt remain retained unchanged. The supported `amend --candidate --reason`
route admitted revision 2, with the same local identity, standard tier, workload
and governing fingerprints. Its subsequent read-only admission check passed.
Revision 1 plan hash:
`8533c8136d821cc16ca8752810bed4cd04fff4505f54abeac7ea5ad755190185`.

The amended authorization permits continuing the same browser session using
the existing approved development administrator via supported Clerk login claim
override, read-only; no role/approval/authentication/data changes. It also permits
one fresh registered standard run once browser/source/report writers finish.
There is no automatic authorization for another broad run after that one.
Supported diagnostic and eligible resume controls are unchanged.

### Reconciled source inventory

The actual `app/` file inventory matches these route categories; manually
declared stack screens were not treated as exhaustive:

| Category | Actual paths | Intended owner |
|---|---|---|
| Tabs | `/`, `/photo`, `/map`, `/upload`, `/help` | Shared frame/tab allocation; individual results, form, map or list region |
| Authentication/approval | `/login`, `/sign-up`, `/pending`, `/banned`, `/sso-callback` | Shared frame; existing form/card or screen scroll owner; callback error web scroll |
| Routed tools | `/catalog-review`, `/edit-item`, `/ai-log`, `/admin-inbox`, `/admin`, `/admin-map-calibration`, `/admin-audit-log` | Shared frame; each tool's list/form/map owner |
| Fallback/startup | `+not-found`, font loading, Clerk loading | Shared frame; transient/non-authorizable states separately labeled |
| Admin hub sections | Data Import, AI & Enrichment, Warehouse, People & System | Hub/form vertical scroll; import/query tables local horizontal scroll |

Actual modal owners, with source presentation category (not a claim of rendered
observation):

| Presentation/category | Actual owners |
|---|---|
| Page-sheet/full-frame forms and references | `ReferenceModal`, `ContactSheet`, `PartDetailsEditor`, `BinEditor`, `KeywordEditor`, `BarcodeEditor`, `BulkShelfAssign`, `CatalogPickerModal`, `ShelfCatalogEntry`; history details in `BarcodeScreen` |
| Full-frame camera/barcode/measurement | `BarcodeScanModal`, `MeasurePartScreen`; scanner modals in `BarcodeEditor`, `ShelfCatalogEntry`, routed `edit-item`, Search and Photo ID |
| Full-frame viewers/content | `PhotoLightbox`; Search reference/detail/preview/measurement owners; Photo ID preview |
| Bounded sheets/panels | Settings and advanced filters in Search; `SavedFiltersSection`, `AisleSummarySheet`, `SizeVariantDropdown`, `AddPartModal`, catalog-review add/duplicate surface |
| Short confirmations/error details | `ConfirmDialog` confirm/alert variants; `ErrorFallback`; screen-owned destructive confirmations (open-only, never confirm) |
| Non-modal map overlay | Map action menu and its dismiss overlay remain map-owned, alongside the aisle summary |

Full-frame modal portals inherit the web viewport rule. Bounded bodies are not
converted into generic page scrolling. Native page-sheet/full-screen safe-area
presentation is retained. Only actually observed rows in the browser report count
as rendered evidence; unavailable or intentionally unsafe actions are gaps, not
passes.

### Rendered short-height search defect and correction

The signed-in browser continuation found actual F1: at 844×390 the web results
region was 6px with the translated-query hint visible and 92px after dismissing
it. This was an application acceptance defect, not a follow-up or ignored failure.

The correction keeps the hint in the web FlatList header, so it scrolls with
results instead of consuming their allocated height. Native retains its existing
persistent hint. Short landscape web navigation now uses the existing compact
52px-plus-safe-bottom allocation, still reserving actual space; normal web stays
84px. Web list footer clearance is 16px because the bar already reserves its
space; native overlay clearance and the native 75% result cap are unchanged.

Added concrete cases:

- `webViewportLayout.test.tsx`: actual tab options rerender 84→52→84 with
  viewport inputs, retaining relative web positioning.
- `searchResultsViewport.test.tsx`: trigger translated-query publication through
  the existing search handler, assert the hint element belongs to the web list
  header but not the native header; assert web 16px clearance, native landscape
  84px clearance/75% maximum. Removing the hint from header children is a safe
  negative control that must fail ownership. These are written component
  contracts, still not executed.

The same tester's focused F1 confirmation measured 124px results height at
844×390 without the hint, versus the comparable pre-fix 92px. Mounted
844×390→390×844→844×390 preserved query/state; portrait results had 546px.
The owner could scroll to its end and hit-test the final rendered row, tabs and
advanced-filter control. The list is virtualized, so this is not a traversal of
every loaded row. Provider responses did not produce a hint in the confirmation;
hint-visible rendered geometry remains **unobserved**, not PASS. Its real
component ownership case is the explicit automated guard for that state.

The existing SQL table was safely populated by one constant read-only SELECT,
not an upload: 12 columns, one row. At 390×844 its local owner had scrollWidth
1336/clientWidth 277 while document width stayed 390; horizontal owner scrolling
made the final column visible. At 844×390 the document stayed 844px and the final
column was again reachable in the local 731px owner. Import preview rendering
remains unobserved because populating it would require an upload.

### Final browser-session disposition before standard

All requested browser work used one testing agent/session with its owner-approved
access continuation, a focused F1 fix confirmation, and missing-only observations.
The tester confirmed all report writes finished. No second broad browser pass or
independent reviewer was started.

The retained report now includes all four Admin hub sections at all four target
sizes; accessible AI Log/Admin Inbox/Audit Log observations, return-to-hub
navigation, read-only editor close/footer reachability at all sizes, and stable
current light-theme colors across resize/navigation. SQL query results provided
the genuinely wide local panel without an upload. No inventory, role/approval,
authentication, settings or backend code was changed.

Rendered limitations remain explicit:

- Map Calibration content is blocked by the existing AuthGate allowlist, even
  through normal in-app admin navigation (F7), so its geometry is unobserved.
  This task does not change auth logic to bypass it.
- Catalog review had no existing review job reachable without an upload.
  Photo/camera/barcode viewers had no existing photo in the opened editor; no
  capture/upload was performed. Measurement was not opened. Those contents are
  not claimed as rendered PASS.
- Hint-visible post-fix geometry, genuine browser zoom, theme reload persistence,
  real mobile toolbar/keyboard and native-device behavior remain unobserved.
- Signed-in measurements used the development host serving the same Metro entry
  bundle; the session could not be used on the separate Expo hostname.
- F2 nested result-card controls and F4 no-history dashboard Back are separate
  admitted-policy-checked, unadmitted follow-up suggestions #2406 and #2407,
  not current-scope deferrals. No additional native proposal call was made.
  F3, F5, F6 and F8 remain recorded with their actual observed/uncertain status.
  HTTP 429 provenance is unclassified, not an ignored baseline.

Final application/test target before the authorized run:
working tree based on `4cc50315fca9940e61e6ae830376a9adecefbb59`,
with application-only binary diff SHA-256
`4783d3e91678cce115d90aa6b5dc10464e4f32d4bab629cc9918f876c3365de3`.
Across the 18 application/test files changed relative to the initial implementation
base, the sorted-path/NUL/file-SHA-256/LF aggregate is
`b7b0173a9bb6e14795bab50695b93ffa936392e47d8acd536e20bfcae95621fa`.
The admitted workload hash remains
`6ea2dadafb06f5807bb2cf99087ef6d932062c2fd283b6a7b9568f6452987ba3`.
Documentation was finalized before dispatch; terminal run evidence will be
appended only after the runner has stopped.

### Authorized fresh standard result and corrected typecheck diagnostic

- Registered command: `test-standard`, exact unchanged observed shell command.
- Validation service run `tRDQ_Unr-XNEiFGNj5TcG`: **FAILED**, exit 1.
- Observation run `e05ff67b-9014-4e40-b619-8f58f3355cb5`: terminal FAILED.
- Full bound attempt `20c065a9-a132-4eed-840f-88cd5a737a2f`, revision 2:
  terminal FAILED at `tsc`, step exit 2.
- Retained log:
  `validation-runs/e05ff67b-9014-4e40-b619-8f58f3355cb5.log`.
- The first 31 registered steps passed, including the previously interrupted
  repository-boundary step. The tree stayed stable throughout this run.
- Attributable failure:
  `searchResultsViewport.test.tsx(225,74) TS2353`: `exact` is not supported by this
  installed React Native Testing Library's `ByRoleOptions`.
- Removed that unsupported option; matching the exact name uses the helper's
  normal string-name behavior. No production application code changed.
- Supported `task-admission retry` selected **only tsc** against that failed full
  attempt. Diagnostic `c93e7585-75eb-4f1c-9b37-f59a69998578` executed tsc with
  **code 0**, `observation: successful-diagnostic`, `completionEligible: false`.
  Its nonzero wrapper/terminal status intentionally preserves diagnostic-only
  semantics. It is not another failed typecheck or a full-tier PASS.
- The diagnostic finalized and released its validation lease. Current
  application/test diff SHA-256 after the test-only correction:
  `d7045847f2da1cbcd1e360e961091a713fad252ea057443200e52a5ce54ebbc5`.

Lint, application tests and all downstream standard checks remain skipped; no
negative control has executed. The test correction changes the input fingerprint,
so full checkpoint reuse is ineligible. Revision 2's authorized additional full
dispatch is consumed. Further full standard execution requires owner direction;
do not launch it silently or claim task completion on this diagnostic result.

### Bounded completion-rerun authorization

The owner subsequently selected **Allow completion reruns (recommended)** after
being told that the full run stopped on the attributable regression-test option,
the corrected typecheck diagnostic passed, and downstream checks were skipped.
The supported amendment admitted revision 3 and its read-only check passed,
retaining the same identity, standard workload and governing fingerprints.
Revision 2 hash:
`a677141da9408b1acc36f5142c92cac34eb330ccb2c86346d679e970ce900be8`.

The new finite allowance is **up to three additional full standard-only
attempts**, bounded failed-step diagnostics first after attributable fixes.
Stop on an unrelated blocker or repeated failure preventing progress. It does
not authorize auth, infrastructure, tier or scope changes. Browser work is
finished and reports are not written during full validation.

Before the first attempt in this allowance, application/test source is the clean
snapshot `0bd3c6f8e44592b5855ad9f550dd93045a18bf0c`; only this handoff changes
before dispatch. No previous failure supplies PASS or reusable full-tier coverage.

### Additional standard attempt 1 of 3: interrupted observation, new lock blocker

- Validation service run `C86M8EvgsUZvJiXJq6WAS` exceeded its 600-poll observation
  budget; its persisted result is **STOPPED**, exit -1, about 606 seconds.
- Observation run `d5ebb664-207a-4432-be0d-2054788e9b27` subsequently recorded
  FAILED: its observer worker exited without a terminal result; last step was
  `port-authority-contract`.
- Bound full attempt `6728f27b-ba6e-4d97-b7c5-fc7be46ffbde`, revision 3, has
  **no terminal full-tier report**. It remains **INCOMPLETE**, not PASS.
- Its retained results contain 41 executed steps with code 0, including tsc,
  lint, API-spec typecheck, browser dependency/bundle contracts, mock lint,
  parser and static-boundary checks. The attributable typecheck fix therefore
  also passed in this full attempt.
- There is no recorded result for `port-authority-contract` or downstream app
  `test`. Partial fixture output is not a contract PASS; all new component and
  negative-control cases remain unexecuted.

Read-only inspection found a **new** validation lease, SHA-256
`e69f4e665615db6f5dd0d36fd37ef4fb0e4ff084034edeebaab11e46bb4f8cc1`.
Its state still says running/null, although the recorded lease owner and
supervisor are absent and no named serial-lock/owned-worker/validation process
was observed. Recorded and current boot IDs matched at inspection, unlike the
owner-quarantined historical lease. There is no authentic terminal cleanup proof.
Absence observations do not supply that missing proof.

No new lease, guard, worker state or recovery history was moved, deleted or
edited. The earlier one-lease manual authorization does not cover this different
incarnation. The bundled core recovery route is not a substitute for this host's
different serial-lock format and safety contract; no alternative lock or fake
cleanup record was used. No guarded recovery was retried.

Two attempts remain in the owner's finite allowance, but dispatch is blocked
by this retained lease. The smallest continuation requires genuine authority for
this exact new incarnation and a supported safe recovery disposition. If the
owner directs another exact-lease manual quarantine, all incarnation/quiescence
checks must be rechecked and raw history preserved without claiming cleanup or
validation PASS. The ten-minute registered observer also needs a documented
tracked finite-background execution alternative, retaining the same admitted
standard workload and 1800-second post-lock budget, before another long attempt.
No infrastructure implementation or recovery-policy change is authorized here.

### Owner-approved new quarantine: stopped at a live queued workflow

The owner selected **Authorize quarantine and background run**, explicitly
covering the exact new lease above and a tracked finite-background standard
transport for the remaining two attempts. This is not a general recovery-policy
change or permission to stop unrelated work.

On reinspection, the lease and root worker-state hashes were unchanged. The
host had restarted since the previous inspection, so its current boot no longer
matched the recorded boot. Recorded process-incarnation checks completed without
finding a live matching prior incarnation.

The no-running-validation check **FAILED**: a managed `test-fast` workflow was
actively queued on the retained validation lease. Its live process chain includes
the pnpm test-fast caller, its shell and the serial-lock waiter. Workflow logs
confirm it has not acquired the lock or begun the fast workload. A finite
60-second process observation found the same waiter still alive.

The quarantine routine stopped before opening the guard or moving any file.
The original lease digest still matches exactly. No workers, guards, history or
queued process were moved, deleted, edited or signaled; no background attempt
started. Application services were left running.

Continuation now requires the queued workflow to end naturally or genuine
authority to stop only that queued `test-fast` workflow through its managed
lifecycle, leaving its configuration/history intact. That cancellation would not
be a test PASS. Afterward, recheck the approved exact-lease quarantine conditions,
then admit the already authorized transport exception before further validation.

### Exact new quarantine completed after managed waiter cancellation

The owner explicitly authorized stopping the queued fast-check workflow and
asked to remove it if possible. `stopWorkflow` stopped that pending run, and
subsequent workflow status was `finished`. Its definition was not deleted:
the same `isValidation` entry defines the registered `test-fast` command and
the Project merge-gate dependency. Removing it would change/break the validation
contract rather than merely dispose of the queued execution. Its configuration,
command, gate wiring and history remain intact. No other workflow was stopped.

After cancellation, both the preliminary and guard-held exact quarantine audits
passed. The lease/root-state hashes were unchanged, 315 recorded identity checks
found no live prior incarnation, exact owner/supervisor start ticks did not match
any current process, and no serial-lock/owned-worker/validation process remained.
Unreadable state would have stopped the operation.

- Exact lease SHA-256:
  `e69f4e665615db6f5dd0d36fd37ef4fb0e4ff084034edeebaab11e46bb4f8cc1`.
- Retained worker boot: `e01338e4-d39c-400e-9a82-bc20661c909b`.
- Current boot: `76a9b38e-2032-444d-bbd3-586d2cedf977`.
- Quarantine: `.local/lock-recovery/20261128T030129901839Z/`.
- Moved, never edited/deleted: `serial-validation.lock` and its `.workers/`
  tree. No `.owner-recovery` sidecar was present.
- Private `recovery.json` records reason, both boot IDs, exact hashes and all
  checks. The persistent guard and `.recoveries/` history remain in place.
- Interrupted attempt `6728f27b-ba6e-4d97-b7c5-fc7be46ffbde` remains
  **INCOMPLETE**, with `validationPass:false` and no authentic cleanup proof
  claimed. Earlier failed/interrupted results were not rewritten.

The exact-context revision-3 read-only admission/declaration checks then passed.
A complete separate candidate records the already approved one-lease exception
and tracked-background transport for the remaining two standard attempts, with
the existing 1800-second budget, unchanged workload and no competing service
transport. Its supported amendment and fresh check precede dispatch.

The supported amendment succeeded as **revision 4**, and its exact-context
read-only check passed with the same governing pins and bound standard tier.
Completion selection returned only `test-standard`. Its sealed hash is recorded
above. No service completion-context transport was queued.

The next dispatch is additional full standard attempt **2 of 3** under the
owner's finite rerun allowance (one remains afterward). Invocation is the
documented `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` alternative,
with exact revision-4 context, in a tracked background shell; its selected
package command supplies the existing 1800-second execution budget. Source
HEAD before these handoff-only edits is
`f7020468fc0fc9bda707d76f45c59d1f45ff2d11`. The runner's immutable attempt
record supplies the actual tested input fingerprint/target. Browser/report and
source writes are finished before dispatch. This pending entry is not PASS;
actual terminal evidence will be recorded only after the process ends.

### Revision-4 background attempt: FAILED before application tests

The tracked background job terminated normally with exit 1 and preserved a real
terminal report; this was not another observer timeout.

- Full attempt: `a5d6a6db-59f2-4ac1-82f0-5d6335cf6fc9`.
- Context: the same local identity, revision 4, bound **standard** tier and
  governing contract pins recorded above.
- Applicability fingerprint:
  `0a32fcc4046fddfb30d5fb610e271373c468bcc9b56a6a5229aa4f57d8a0ce4f`.
- Terminal: **FAILED**, finished `2026-11-28T03:06:48.211Z`.
- Results: 14 steps passed, `validation-runtime-contract` failed, and the
  remaining 42 steps were skipped by fail-fast. This includes `test`: the new
  R1/R2 component assertions and negative controls still have **NOT RUN**.
- Timing: 211.9 seconds after lock acquisition; 1800-second budget unchanged,
  with 1588.1 seconds remaining at the report.
- Retained immutable evidence:
  `.local/validation-attempts/a5d6a6db-59f2-4ac1-82f0-5d6335cf6fc9/`.

The actual unexpected assertion is
`the canonical tier report must identify the failed package-test step` in
`scripts/test/validation-runtime-contract.test.mjs:3171`. Its nested tier instead
failed earlier at `api-suite-floor-contract`, where
`scripts/test/api-suite-floor-contract.test.mjs:917` asserted
`invocation A cleanup must not remove invocation B's pending evidence`.
This is distinct from the expected synthetic failure-fixture output that
triggered the earlier log monitor.

Both source files have identical Git blob identities at the inspected
pre-implementation snapshot and current implementation HEAD. This supports
treating the required validation-runtime repair as outside this layout task;
it is not proof that the failure is pre-existing or permission to ignore it.
The rechecked version-1 baseline catalog still has zero records. No baseline
exemption or self-classified ignore was applied, and no infrastructure source,
check membership or assertion was changed.

### Supported isolated diagnostic: successful observation, not completion

The exact-context supported retry selected only the recorded failed registered
step, without a full-tier rerun:

```sh
node scripts/task-admission.mjs retry "$TASK_PLAN_FILE" \
  --retry-attempt a5d6a6db-59f2-4ac1-82f0-5d6335cf6fc9 \
  --retry-step validation-runtime-contract
```

- Diagnostic attempt: `bd14ce7e-7b0c-4fee-9440-cbb248a4d328`.
- Applicability fingerprint:
  `20e375ada025526a808dd446807bb6e6984a2f8f8e4836ba31abd0b25ff4300c`.
- The selected step succeeded; terminal observation is
  **successful-diagnostic**, with `completionEligible:false`.
- Its intentional unsuccessful completion status is retained as **FAILED**;
  the outer admission command returned 2 after its diagnostic-only child
  returned 1. These transport exits do not overturn the successful selected-step
  observation or the original full-tier failure.
- Finished `2026-11-28T03:10:53.747Z`; 198.4-second diagnostic execution.
- Retained immutable evidence:
  `.local/validation-attempts/bd14ce7e-7b0c-4fee-9440-cbb248a4d328/`.
- The validation lease was absent after normal diagnostic cleanup; no further
  quarantine or manual proof was needed.

This passing retry establishes **intermittency only**, not pre-existing
provenance, a baseline exemption, R1/R2 execution or standard-tier PASS.
At that historical point, additional full attempt **3 of 3 remained unused**.
It was later used after the #2408 runtime-contract repair reached this executor.
Any changed workload, governing contract or scope still requires its supported
amendment; do not silently reuse a stale admission after a repair.

At the revision-4 handoff point, layout source and browser observations were
delivered as recorded above; automated guard execution was incomplete and the
final authorized standard attempt had failed. Revision 5 authorization is recorded
after that attempt's full evidence below.

## #2408 main update and final authorized standard attempt

The task branch was updated by merging `main-repl/main` at `8bce5dbb`. This
included merged #2408 fix commit `d216e532` and its validation-runtime contract
repair. The clean merge commit is `525111da`. It also carried intervening main
changes; no layout scope, tier or governing contract was amended. The exact
revision-4 admission check passed again after the merge with the same standard
tier and Failure Gate / Regression Guard fingerprints above.

The tracked fresh standard attempt was the authorized **attempt 3 of 3**:

- Attempt ID: `f8011ef6-c0e2-4ea0-8ad0-e80b5db46543`.
- Context: local ID `3570d9ed-a090-4b4b-86a0-93453d23dc0f`, revision 4,
  bound tier **standard**.
- Applicability fingerprint:
  `23950a214560b114118e435a2931692491deeede0628edb27435a11990c31325`.
- Finished `2026-11-28T17:18:02.207Z`; terminal status **FAILED** after
  1,061.4 seconds under the existing 1,800-second budget.
- Retained evidence:
  `.local/validation-attempts/f8011ef6-c0e2-4ea0-8ad0-e80b5db46543/`.
- The repaired `validation-runtime-contract` passed in 189.2 seconds; the
  port-authority contract passed all 113 cases. In total, 59 registered steps
  passed, `test` failed, and `serve-proxy-smoke` was skipped by fail-fast.
- The Parts ID runner reported 206 test files: 203 suites passed and 3 failed;
  2,574 tests passed, 4 failed, and 10 were skipped. Mockup-sandbox and API-server
  suites were reported passed. No test-budget violations were reported.

The four Parts ID failures were:

1. `searchResultsViewport.test.tsx`: the web and iOS translation-hint cases
   could not match the Search action using the prior role/name query.
2. `webViewportLayout.test.tsx`: the safe negative control did not detect removal
   of the standalone `#root` viewport rule because its regex matched the earlier
   grouped `html, body, #root` selector.
3. `reactNativeMock.smoke.test.ts`: the new test's inline React Native factory
   did not delegate to the canonical shared mock.

After the full attempt ended, the test-only corrections were made: the Search
test now queries its accessibility label; the negative-control regex is anchored
to the standalone rule; and the web test uses the canonical React Native mock
with only its DOM-backed `View` and `ScrollView` overrides. The revision-4
read-only admission check had passed before that attempt, but these corrections
had not yet been executed.
The earlier supported retry attempt was refused before dispatch because retained
attempt history contained missing or unfinalized cleanup proof. That condition
does not authorize deleting evidence or running Jest outside the supported
admission route. At this point all three originally authorized full standard
attempts were exhausted.

## Revision 5 owner authorization and pre-dispatch state

After receiving the full attempt-3 failure details, the owner explicitly
authorized exactly one additional standard run after test fixes. A complete
separate candidate preserved the existing task identity, standard tier, scope,
contracts and regression declaration. The supported amendment succeeded as
revision **5**; both declaration guards and the exact-context read-only check
passed. The sealed plan SHA-256 and current context are recorded at the top of
this handoff.

The new authorization permitted one fresh run, not a retry, resume, new tier or
additional attempt after failure. The known test-only corrections were included
in the working tree. No baseline record or validation-runtime behavior was
changed. The earlier retry refusal remained applicable to diagnostic retry; the
amendment directed the fresh run through `run-locked-tier.mjs`.

## Revision 5 final attempt outcome

- Attempt ID: `8b216b26-6fa3-41b1-bcbf-8688fbbf665b`.
- Context: local ID `3570d9ed-a090-4b4b-86a0-93453d23dc0f`, revision **5**,
  bound tier **standard**.
- Tested source commit: `9f8d91148cc7ea9d13a86d91fab5f89f369fae49`.
- Applicability fingerprint:
  `38e1ad612a421aa2eeac2da56ef0f0c0b77c438cd4369bdfd5590040109a8b78`.
- Finished `2026-11-28T19:15:05.442Z`; terminal status **FAILED**.
- Retained evidence:
  `.local/validation-attempts/8b216b26-6fa3-41b1-bcbf-8688fbbf665b/`.
- The standard report lists 55 steps passed, `test` failed, and
  `serve-proxy-smoke` skipped by fail-fast. The tier ran 982.6 seconds after lock
  acquisition under the 1,800-second budget; no test-budget violations occurred.
- Test summary: Parts ID had 205 suites pass and one fail (2,576 passed, 2 failed,
  10 skipped); API-server and mockup-sandbox suites passed.
- The sole failed suite was `searchResultsViewport.test.tsx`. Its web and iOS
  translation-hint tests both threw when the `recordQuery` test mock returned
  `undefined`, before those cases could complete their scroll-owner assertions.
  `webViewportLayout.test.tsx`, including its omitted-constraint negative control,
  passed.

The revision-5 additional attempt is consumed and remains failed evidence. The
owner subsequently authorized exactly one new attempt after correcting the test
mock. Revision 6 records that authorization and the same standard scope/tier.

## Revision 6 authorization and pre-dispatch state

The supported revision-6 amendment passed both declaration guards and the
exact-context read-only admission check. It authorizes one fresh standard run
after making the `UserHistoryContext.recordQuery` test mock return a resolved
promise. No application implementation, tier, baseline or acceptance scope
changed. The current admitted context and plan hash are listed at the top.

All earlier attempt and cleanup evidence was preserved. No direct test command
was used, and source/report inputs were not changed while the fresh run was active.

## Revision 6 final attempt outcome

- Attempt ID: `5f7d284d-d4f4-45fb-bce1-2706a7fc28a9`.
- Context: local ID `3570d9ed-a090-4b4b-86a0-93453d23dc0f`, revision **6**,
  bound tier **standard**.
- `HEAD` at dispatch: `dd9c31228223b16aca107825984614e4de664d70`.
- The tested working-tree change to
  `artifacts/parts-id/__tests__/searchResultsViewport.test.tsx` has SHA-256
  `34fbdeffff5e7b340945304b013660419112ac9138767f74559858cbf9316793`.
- Applicability fingerprint:
  `53b7a28a82856c25e3e2241127e400b1a68d7ca5a114b75c77a00617e7e7523e`.
- Finished `2026-11-28T21:28:21.964Z`; terminal status **FAILED**.
- Retained evidence:
  `.local/validation-attempts/5f7d284d-d4f4-45fb-bce1-2706a7fc28a9/`.
- The report lists 55 steps passed, `test` failed, and `serve-proxy-smoke`
  skipped by fail-fast. The tier ran 968 seconds after lock acquisition under
  the 1,800-second budget; no test-budget violations occurred.
- Test summary: Parts ID had 205 suites pass and one fail (2,576 passed, 2 failed,
  10 skipped); API-server and mockup-sandbox suites passed.
- The only failing suite was `searchResultsViewport.test.tsx`. Its web and iOS
  cases now reach the scroll-owner checks, but their assertions compare
  `contentContainerStyle` as an object. The rendered value is an array containing
  separate style objects, so both padding assertions fail. The shared-frame
  `webViewportLayout.test.tsx` suite passed.

The one attempt authorized by revision 6 was consumed. The owner subsequently
authorized a new supported amendment and one additional fresh standard run.

## Revision 7 authorization and pre-dispatch state

The revision-7 amendment passed both declaration guards and the exact-context
read-only admission check. It authorizes exactly one fresh standard run, with the
same task identity, tier, contracts and acceptance scope. The `recordQuery`
promise mock remains fixed, and a test-only recursive style flattener now merges
style-array entries before the two effective-padding assertions. No application
implementation, baseline or tier changed.

Preserve all earlier attempt and cleanup evidence. Do not run direct tests or edit
source/report inputs while the fresh standard run is active. Record the terminal
attempt ID, applicability fingerprint and actual outcome below after it stops.
Stop after any failure; this amendment authorizes no further broad run.

## Revision 7 terminal result

- Attempt: `e782c398-3b44-434f-bc55-999c3dda3faf` (mode full, no parent), sealed
  task `3570d9ed-a090-4b4b-86a0-93453d23dc0f`, revision 7, bound tier standard.
- Terminal status: **PASSED**; applicability
  `9bc210e9dfb5794d2ecb2c9acc74a0522ac8236ef8f4c819c99f511caa89b1af`;
  finished 2026-11-28T22:09:21.845Z; 57/57 steps; 397 files rerun, 0 reused.
- Test step: Parts ID 206 suites / 2,578 passed, 10 skipped; mockup-sandbox
  9 suites / 106 passed, 2 skipped; API server 125 suites / 1,938 passed.
- No further broad validation was run. Automated results are component/DOM
  contracts; measured browser geometry and its recorded unobserved items
  (real mobile-browser toolbar/keyboard, native devices) remain as stated above.
