# Web viewport browser observations (task #2401)

Scope: one browser layout pass against the running Parts ID Expo web preview (`artifacts/parts-id: expo`), read-only. No code edits, no uploads, no enrichment/backup runs, no saves, no contact or AI messages, no sign-out, no theme change. No CSS zoom, transform, or deviceScaleFactor was substituted for browser zoom.

## Access and limits

- **Public pass (unauthenticated, Expo host):** unchanged from the first pass below.
- **Signed-in pass: partial.** The owner authorized the existing approved development admin for a Clerk programmatic claim override (testing/clerk-auth.md). It was used read-only with a single-use sign-in ticket. No user was created and no role, approval, or auth logic was changed. The admin identity is intentionally not recorded here.
- **Host limit:** the Clerk session is bound to the development preview host, not the Expo host. Signed-in observations therefore come from the dev-domain web build of the same app. The Expo host stayed unauthenticated, so signed-in Expo-host coverage is a gap.
- **Admin tab mapping:** the tab labeled "Admin" is `app/(tabs)/upload.tsx`, so its URL is `/upload`. This is expected, not a defect.
- **Rate limiting:** several dev-domain loads returned HTTP 429. Their cause/provenance is unclassified; they are not a waived validation failure or proof of a layout regression.
- Read-only DB check (earlier): `SELECT role, status, count(*) FROM users GROUP BY 1,2`, counts only, no identifiers recorded.
- Notebook global `REPLIT_EXPO_DEV_DOMAIN` was not injected; the Expo host was taken from the shell environment.
- **Browser zoom: not exercised.** Automation does not provide genuine browser zoom.
- **Theme:** no toggle or persistence change. Effective current colors were retained across resize/navigation in the final observations; reload persistence was not tested.

## Public screens measured

Geometry: `innerWidth×innerHeight`; `documentElement` scrollWidth/scrollHeight; `[data-testid=web-viewport-frame]` bounds; inner scroll owner (`overflow-y` auto/scroll with scrollHeight > clientHeight); last action bottom (last `button`/`a` in DOM).

| Route | Viewport | innerW×H | doc SW×SH | frame | inner owner | Final actions |
|---|---|---|---|---|---|---|
| /login | 1440×900 | 1440×900 | 1440×900 | 1440×900 | none | Sign In, OAuth in view |
| /login | 768×1024 | 768×1024 | 768×1024 | — | none | Sign In bottom 588; last action (Apple) bottom 811 |
| /login | 390×844 | 390×844 | 390×844 | — | none | Sign In bottom 498; last action bottom 721 |
| /login | 844×390 | 844×390 | 844×390 | 844×390 | `DIV>DIV>DIV>DIV>MAIN>DIV`, y0 h390, scrollHeight 716 / clientHeight 390 | Sign In 385–434 before scroll; after owner scroll to bottom Sign In 59–108, Apple bottom 331 — reachable |
| /sign-up | 1440×900 | 1440×900 | 1440×900 | 1440×900 | none | Apple bottom 694 |
| /sign-up | 768×1024 | 768×1024 | 768×1024 | — | none | last action bottom 826 |
| /sign-up | 390×844 | 390×844 | 390×844 | — | none | last action bottom 745 |
| /sign-up | 844×390 | 844×390 | 844×390 | 844×390 | owner scrollHeight 726 / clientHeight 390 | Apple bottom 607 before; 271 after owner scroll — reachable |

- Mounted resize (no reload): `window` marker survived `setViewportSize` across all four sizes on /login and /sign-up.
- Document never scrolled beyond the viewport on /login or /sign-up at the four sizes (the 844×390 overflow is local to the card owner).
- Keyboard Tab on /login at 844×390: Email → Password → Sign In → Create-account link → Google → Apple; each focused element was inside the viewport after focus. No Enter/Space pressed.

## Public redirects (labeled, not observed)

- At 1440×900: `/`, `/photo`, `/map`, `/upload`, `/help`, `/pending`, `/banned`, `/sso-callback`, `/zz-unknown-route`, `/catalog-review`, `/edit-item`, `/ai-log`, `/admin-inbox`, `/admin`, `/admin-map-calibration`, `/admin-audit-log` → **/login** (REDIRECT, auth gate). The admin routes showed a "Session expired. Please sign in again." toast and 401 resource errors.
- At 390×844 and 844×390: `/`, `/photo`, `/map`, `/upload`, `/help`, `/pending`, `/banned`, `/sso-callback`, `/zz-unknown-route` → **/login**.
- `/sso-callback` (redirected to /login): one 844×390 pass logged document scrollHeight 398 after landing on /login; a recheck measured 390 (transient, not claimed geometry). A 390×844 value of 852 was reported in a run summary but not confirmed in the logs, so it is unverified.

## Signed-in observations (dev-domain host, approved admin session)

Viewports are as noted. "Pass" means the element was inside the viewport and hit-tested as itself or the layout had no document overflow.

| Area | Viewport | Measurements | Result |
|---|---|---|---|
| Shell and tab bar, mounted resize | 1440×900, 768×1024, 390×844, 844×390 | Marker survived each resize; document width and height equal the viewport; tablist bottom within viewport (844×390 bottom 388); all five tab right edges inside width. Only inner owner: the search results region (see F1). | Pass, except F1 |
| Admin Hub | 390×844 | Four section tiles visible; "Back to Admin Hub" returns to the hub. | Pass |
| Data Import | 390×844 | Owner scrollHeight 1487 / clientHeight 527. "Choose SVG floor plan file" (visible label "Choose SVG File") at y 580–629, x 33, 309×49, inside the viewport after owner scroll; center hit-test is the button. Not clicked; no file chooser opened. | Pass (reachable after scroll); REF orb touches its right edge (F5) |
| AI & Enrichment | 390×844 | Start Database Expansion reachable after owner scroll (y 570–613; hit-tests itself). REF orb (x 336–354, y 639–650) overlaps the bottom-right corner of the Start Bulk Enrichment card (x 33–342, y 605–648). Start/Save actions not pressed. | Minor overlap (F5) |
| Warehouse | 390×844 | Inventory tab with manual add form; "Load more inventory" control at y 617–660 after scroll, hit-tests itself. Back works. | Pass |
| People and System | 390×844 | Last row action (bottom 614) hit-tests. Operations & Logs panel and Analytics open. Users list showed "No users yet. Tap Refresh to load." in a later snapshot after an earlier populated list. | Pass for geometry; list state unresolved (F6) |
| Audit Log (in-app from Operations & Logs) | 390×844 | Route /admin-audit-log. "Load more" reachable (bottom 824, hit-tests itself). Back returns to the hub. | Pass |
| Admin Inbox (in-app) | 390×844 | Empty state, back arrow and "Refresh inbox" present; no owner; document height 844. | Pass |
| Admin Dashboard (/admin) | 390×844 | Full-screen stack screen with no tab bar; owner at y 52, bottom 792 region. Deep-linked /admin has no history; "Go back" shows a "GO_BACK not handled" toast. | Finding F4 |
| Settings dialog (no value changed, no sign-out, no delete) | 390×844 | `settings-panel` y 32–812 (h 780). `settings-scroll-body` y 86–723, scrollHeight 890 / clientHeight 637, overflow-y auto. Done (y 723–787) and Sign Out (y 723–787) are outside the body. Custom confidence field reachable after body scroll (bottom 650). | Pass |
| Settings dialog, other viewports | 1440×900, 768×1024, 844×390 | Done and Sign Out reported outside the body at each size. At 844×390 the panel is x 142, y 32, 560×326; body y 86–286 (scrollHeight 754 / clientHeight 200); Done and Sign Out at y 286–333. Closed via Done only. | Pass |
| Advanced filters | 844×390 | Dialog fills the viewport (0,0, 844×390). "Close advanced filters" visible at x 790, y 9, 38×38; "Apply filters" visible. Own owner clientHeight 261 / scrollHeight 1875. Saved-filter area reads "No saved filters yet." Closed via the X; no filter applied or saved. | Pass |
| Search, long results (PRE-FIX, original measurement) | 844×390 | Query "breaker" returned 73 matches. Results owner clientHeight 6 px at y 300–306 (scrollHeight 14479) while the "Searched as" hint is visible; 92 px after the hint was dismissed. Tablist y 309–388. Final row not confirmed in a visible viewport. | Finding F1 (pre-fix) |
| Search, long results (POST-FIX, F1 fix) | 844×390 | Query "breaker" (73 matches, no hint shown): search-results-region y 214, h 124, bottom 338 (was h 6); owner clientHeight 124, scrollHeight 3528. Tablist y 341, h 47, bottom 388 (was y 309–388, h 79). Advanced button x 743, y 222, 85×30, reachable. Document 844×390, scrollY 0. | Pass (F1 fixed) |
| Search, plain-language query (POST-FIX) | 844×390 | "20a duplex white" → 200 matches, owner clientHeight 124 (y 214–338). Other plain queries ("thing that turns lights on from two places", "outlet that is waterproof for outdoor patio", "big wire for water heater from the panel") returned 26, 56 and 200 matches. None displayed a "Searched as" hint or "Dismiss translation hint" control in this environment, so the hint-visible geometry was NOT measured. The owner's requested hint measurement is therefore still open. | Hint case not reproduced |
| Search owner end-scroll (POST-FIX) | 844×390 | Query "big wire for water heater from the panel" (200 matches). Owner scrolled to end: scrollTop 3280 / scrollHeight 3404, clientHeight 124. Last rendered row result-card-93845 (list is windowed; 10 rows rendered), hit-test inside that row and inside the owner. Tabs and Advanced filters still reachable. Not all 200 rows traversed. | Pass for end-of-owner reachability; hint case open |
| Mounted resize, search (POST-FIX) | 390×844 → 844×390 | Marker and query survived both resizes. 390×844: frame 390×844, docSW 390, docSH 844, owner clientHeight 546 (y 214–760), tablist y 761–844. 844×390: frame 844×390, docSW 844, docSH 390, owner clientHeight 124, tablist y 341–388. | Pass |
| Wide SQL result table (Admin → Operations & Logs → SQL Query, constant read-only `SELECT 1 AS column_01 … 11 AS column_11, 12 AS final_column`, 1 row) | 390×844 | Document scrollWidth 390 (equal to viewport). Local horizontal owner scrollWidth 1336, clientWidth 277. Before owner scroll, final_column box x 1267–1377 (off the owner). After scrollLeft 1059, final_column x 208–318 inside owner x 49–326 and visible. | Pass (document stays viewport width; local owner scrolls) |
| Wide SQL result table | 844×390 | Document scrollWidth 844 (equal to viewport). Local owner scrollWidth 1336, clientWidth 731, scrollLeft 605 (state persisted). final_column box x 662–772, y 287–302, inViewport true, verified after scrolling the panel into view. Query not re-run; no export clicked. | Pass |
| Search results at 390×844 | 390×844 | Browse by aisle opened as a full-screen list (not a dialog). Aisle owner clientHeight 634 / scrollHeight 1136; last row "Aisle 88" at y 628–665 hit-tests itself after owner scroll. The "+" add-part button (y 680–732) overlaps aisle rows as they scroll beneath it. Back from Browse Aisles works. | Pass; FAB overlap (F5) |
| Map (/map) | 390×844 | SVG 358×245 at (16, 314). Page scrollY 0 and document height 844 before and after a wheel zoom and a mouse drag; SVG outer bounds unchanged, so gestures stay inside the map. Banner: saved anchors do not match the floor plan (content message). Pinch and double-tap not exercised; select/edit icons not pressed. | Pass (gesture containment) |
| Photo ID (/photo) | 390×844 | Own scroll owner (scrollHeight 1009 / clientHeight 760). Camera, Photo Library, Scan Barcode and Identify Part visible. None pressed. REF orb sits near the lower-right of the Identify Part area. | Pass; REF overlap (F5) |
| Help (/help) | 390×844 | Own owner (scrollHeight 2621 / clientHeight 688). "Got it", topic buttons, "Ask a Help question" input left empty; Send disabled. | Pass |
| Electrical Reference overlay (from Help) | 390×844 | Full-screen dialog; header y 0–115; "← Back" at x 91, y 66, 71×32 (in viewport). Closed via Back; returns to Help. Contact and question input not used. | Pass |
| Keyboard focus (signed-in shell) | 844×390 | From the Search tab, 10 Tab presses (no Enter/Space). Order: Photo ID, Map, Admin, Help tabs, then header Refresh, Quick Reference, Settings, search input, Clear recent searches. Every focused element inside the viewport. The tab bar follows the content in DOM order, so the tabs come after the content in tab order. | Pass for visibility; order observation only |

### Signed-in findings

- **F1 (landscape search results band, 844×390). Status: FIXED for the keyword case; hint case not yet reproduced.**
  - *Pre-fix evidence (original pass, kept as recorded):* The web tab bar was a fixed 84 px in `app/(tabs)/_layout.tsx` (`tabBarHeight = isWeb ? 84 : …`), so the short-landscape compaction used on native did not apply on web. With the header, search card and "Searched as" hint above it, the results region got only 6 px (92 px after the hint was dismissed) out of 390 px; tablist y 309–388, h 79. The 73 matches could not be reviewed in landscape phone height. Reproduce: sign in on the dev-domain host, set the viewport to 844×390, search "breaker".
  - *Owner-stated fix (applied before this pass):* on web the short-landscape bar reserves 52 + safeBottom (regular web stays 84); SearchedAsRow is a child of the search ListHeaderComponent on web; web results bottom padding is 16. Native overlay clearance and the 75% cap are unchanged. The Expo bundle returned HTTP 200 after the restart.
  - *Post-fix evidence (844×390, "breaker", 73 matches, no hint):* results region y 214, h 124 (was h 6); owner clientHeight 124; tablist y 341, h 47, bottom 388 (was h 79); Advanced button reachable at y 222; document 844×390, scrollY 0. Mounted resize 390×844 → 844×390 preserved marker, query, and frame.
  - *Open:* the owner asked for a measurement with a real translation hint. Plain-language queries returned match counts but no "Searched as" hint in this environment, so hint-visible bounds and a scroll through the hint to the final row were not measured. Source inspection (`app/(tabs)/index.tsx` ~1597–1613, translationHint inside searchListHeader on web) suggests the hint is now a list-header child, but this is unverified in the browser.
- **F2 (nested button in result cards, console and dev overlay).** Search result cards log React's "`<button>` cannot contain a nested `<button>`" hydration error (the Edit control sits inside the expand-details button). The dev error toast (`#error-toast`) overlays the bottom tab bar at 390×844 and 844×390 and intercepted the Map tab click until closed. The overlay is dev-only; the nested-button markup is a real semantic defect.
- **F3 (direct full loads of admin routes redirect to "/").** On the dev-domain host, full loads of `/admin-inbox`, `/admin-audit-log` and `/admin-map-calibration` redirected to `/` after a 5 s settle. `/admin` stayed. Source: `app/admin-inbox.tsx` and `app/admin-audit-log.tsx` call `shouldRedirectNonAdmin(isLoading, isAdmin)` (`utils/adminGuard.ts`) and `router.replace("/(tabs)")`. Suspected auth-state race on full load; not confirmed. 429 responses occurred on several of these loads. In-app navigation to the same screens works (see table). Evidence: repeated full loads with the same result.
- **F4 (/admin deep link has no history).** `/admin` opened by direct link is a full-screen stack screen; "Go back" fails with a "GO_BACK not handled" toast instead of leaving the screen. In-app entry from the Admin Dashboard works.
- **F5 (REF orb and FAB overlaps, minor).** The REF orb overlaps the bottom-right corner of the Bulk Enrichment card (AI & Enrichment, 390×844), touches the right end of the Choose SVG control (Data Import, 390×844), and sits near the Identify Part area (Photo ID). The Browse Aisles "+" button overlaps aisle rows as they scroll beneath it. Controls remained reachable in each case.
- **F6 (people list state, unresolved).** The People tab showed a populated list in one pass and "No users yet. Tap Refresh to load." in a later snapshot. Not reproduced as a deterministic state; treat as a load-timing question until re-checked.

- **F7 (Map Calibration unreachable for an approved admin, in-app).** Admin → Analytics → Open Admin Dashboard → Map Tools → Open Map Calibration navigates to `/` (the search home). Reproduced twice at 390×844, each time from a fresh /admin. The calibration content never rendered. Source: `components/AuthGate.tsx` (~lines 84–108) redirects approved users to `/(tabs)` for any stack route that is not on its allowlist (`admin`, `admin-inbox`, `admin-audit-log`, `ai-log`, `catalog-review`, `edit-item`). `admin-map-calibration` is registered in `app/_layout.tsx` (~line 130) but is missing from that allowlist, so the screen's own admin check (which would show "Not found" to non-admins) is never reached. Expected: the calibration screen opens for an admin. This is in-app navigation, not the direct-entry race in F3.
- **F8 (minor label mismatch).** In Recently Viewed, each item's control is labeled "View part: <code>", but for an admin it opens the Edit Part dialog (with Save Details), not a read-only view. Labeling only; no action was taken.

## Completion pass (missing-only, same approved admin session, read-only)

Session note: the notebook worker was reset during a batch that exceeded the 45 s execution limit. The dev-domain admin session was re-established with a fresh single-use sign-in ticket through the same approved helper and the same admin account. No users or roles were created or changed. No saves, uploads, camera captures, provider requests, backups, restarts, or SQL runs other than the constant SELECT from the previous pass.

| Area | Viewport | Measurements | Result |
|---|---|---|---|
| Admin Hub (four tiles) | 1440×900, 768×1024, 844×390 (390×844 earlier) | Frame and document width equal the viewport at each size. No inner owner at 1440×900 or 768×1024. At 844×390 the hub owner is 164 px tall, at rest. | Pass |
| Data Import section | 1440×900, 768×1024, 844×390 | Admin owner scrolled to its end. Last control "Choose SVG floor plan file" hit-tests itself at each size. Not clicked (it opens a file chooser). | Pass |
| AI & Enrichment section | 1440×900, 768×1024, 844×390 | Owner 578 px (1440), 702 px (768), 100 px (844×390). "Start database description expansion" (a write action) hit-tests itself at each size after centering. Not clicked. REF orb overlaps the button's right end at 1440×900 (F5). | Pass (F5 overlap) |
| Warehouse section | 1440×900, 768×1024, 844×390 | Last control "Load next inventory page, page 2" hit-tests itself at 1440 and 768 (end-scroll) and at 844×390 (centered; owner 100 px). Not clicked. | Pass |
| People & System section | 1440×900, 768×1024, 844×390 | At 1440 and 768 the last control is an approve action (hit-test only). At 844×390 the 100 px owner's first fully reachable control is "Open Admin Inbox" (scrollTop 40), which hit-tests itself. Not clicked. | Pass |
| Operations & Logs → AI Log | 390×844, 1440×900, 768×1024, 844×390 | Document width equals the viewport at all four sizes. The list owner is measured at each size. End-scroll card hit-test at 768×1024 and first-card hit-test at 844×390 both hit themselves. No card expanded. Back navigation returns to Operations & Logs. | Pass |
| Operations & Logs → Audit Log | 1440×900, 768×1024, 844×390 (390×844 earlier) | Document width equals the viewport. "Load more audit log entries" hit-tests itself at each size. Not clicked. Back returns to Operations & Logs. | Pass |
| Admin Inbox (/admin-inbox) | 390×844, 1440×900, 768×1024, 844×390 | Empty state (0 messages). No inner owner. "Refresh inbox" is inside the viewport and hit-tests itself at each size. Not clicked. The back-arrow probe found no match, so its geometry was not recorded. | Pass (back-arrow probe gap) |
| Admin Dashboard (/admin) | 390×844 | Reached via People & System → Analytics → Open Admin Dashboard. Map Tools lists Open Map Calibration, Open Zone Editor, Open Warehouse Map. | Pass (entry) |
| Map Calibration (Map Tools → Open Map Calibration) | 390×844 | Two in-app attempts landed on `/` (the search home). Calibration content never rendered. No anchor or calibration values were touched. | Finding F7 |
| Edit Part editor (Recently Viewed "View part: HTLWH") | 390×844, 1440×900, 768×1024, 844×390 | Frame and document width equal the viewport at each size. "Close editor" is inside the viewport at each size. The Save Details footer text is inside the viewport and hit-tests the footer at each size. Estimate is visible but not pressed. Closed with Close editor: no save, and the item stays in Recently Viewed. | Pass (read-only open and close) |
| Measurement dialog | — | Not opened. The Estimate control is visible inside the dimensions card, but I did not press it. | Not attempted |
| Catalog review (/catalog-review) | — | Data Import has no existing job list and no review link. The only import control is a PDF chooser that would upload, so no job was opened. | Unreachable without an upload (restriction) |
| Photo, barcode and viewer surfaces | — | Editor photo slots show "No photo" with upload controls. Photo ID camera and barcode scan were not opened (file chooser or camera capture). | Not attempted (capture and upload restriction) |
| Theme retention | 390×844 → 844×390 → Search tab → Admin tab | Header and tab background `rgb(245, 245, 240)`; tile `rgb(255, 255, 255)` at baseline, after resize, and after returning to Admin. The probe on the Search tab read a non-tile element (no tile there), not a theme change. No theme toggle. | Retained |

Console notes added in this pass: "`BackHandler` is not supported on web" (dev error toast, shown during navigation); React warnings for the `ariaLabel` and `xmlnsSvg` props; HTTP 429 on several loads (environmental).

## Not observed (recorded as unobserved)

- Map Calibration (/admin-map-calibration, in-app Map Tools), Zone Editor and Warehouse Map open actions: not reached in this pass.
- Wide scrolling table: observed via the Admin SQL Query result (constant 12-column read-only SELECT, 390×844 and 844×390; see table). Import-preview table (`WebTableViewport`) still not observed; it requires an upload.
- Search translation hint ("Searched as" row and its dismiss control) with the results region: not reproduced in this environment (see F1).
- Map Calibration: attempted; blocked by F7 (in-app navigation lands on `/`). Item editor: opened read-only and closed without saving (see completion table). Measurement dialog: not opened.
- Photo viewers, camera and barcode capture: not started (intentionally, to avoid device or capture actions).
- Item details, editor, and measurement screens: not reached.
- Long forms beyond the Warehouse manual add form, and tall dialogs other than Settings.
- Expo host signed-in pages: unavailable (session is bound to the dev-domain host).
- Keyboard activation (Enter/Space) on signed-in controls: not performed.
- Theme change and theme persistence across reload: not performed; colors not measured.
- Browser zoom: not exercised; CSS zoom, transform and deviceScaleFactor were not substituted.
- Mobile toolbar, on-screen keyboard, and native device behavior: unobserved.
- Contact and AI/Ref messages, approvals, bans, deletes, role changes, enrichment, backup, SQL run, and API restart: intentionally not performed.

## Console notes (not geometry)

- Clerk development-keys warning on every load.
- DOM warning: password field not contained in a form (login/sign-up).
- Admin route redirects: 401 resource responses and a web BackHandler warning.
- Search result nesting: "`<button>` cannot contain a nested `<button>`" (F2).
- HTTP 429 resource responses on several dev-domain loads (cause/provenance unclassified).

## Result

- **Public routes** at 1440×900, 768×1024, 390×844 and 844×390 showed no document overflow and no clipped final actions. The only inner scroll owner was the 844×390 card region on /login and /sign-up, and the Sign In and Apple actions remained reachable through it.
- **Signed-in shell and admin sections** (dev-domain host) showed no document overflow at the four sizes. The tab bar, Admin Hub, Data Import (Choose SVG reachable after owner scroll), Warehouse, People, Audit Log, Admin Inbox, Settings (Done and Sign Out outside the scroll body), Advanced filters, Map pan/zoom containment, Photo ID, Help, Reference overlay, and keyboard focus were observed within the viewport.
- **F1 (844×390 search results band):** pre-fix 6 px / 92 px (kept above). Post-fix, the keyword search gives a 124 px owner with tabs and Advanced reachable, and the mounted resize holds. The hint-visible case, owner's scroll-through-hint measurement, is still unverified (see F1 status).
- **Wide table:** the 12-column constant SELECT keeps the document at viewport width at 390×844 and 844×390; the local grid owner scrolls to final_column (scrollWidth 1336). No overflow defect found.
- **Open navigation defects:** F3 (direct admin-route loads redirect to "/", suspected auth race, unconfirmed) and F4 (/admin deep link "Go back" fails).
- **Minor:** F2 (nested-button markup; dev overlay), F5 (REF orb and FAB overlaps; controls still reachable), F6 (people list state, unresolved).
- **Remaining gaps:** F1 hint-visible case (no hint reproduced; owner's scroll-through-hint measurement not done); Map Calibration content (blocked by F7; the screen itself was not rendered); measurement dialog (not opened); catalog review (no existing job reachable without an upload); import-preview wide table (needs an upload); photo, camera and barcode viewers (capture and upload restriction); browser zoom (unsupported in automation; CSS zoom, transform, and deviceScaleFactor were not substituted); native toolbar and device limits (unsupported); Expo-host signed-in coverage (session is bound to the dev-domain web host, not a production build). Direct-entry admin route race (F3) remains separately unconfirmed. F2 (nested button), F5 (REF/FAB overlaps), and F8 (label) remain open.
- **Completion pass:** admin hub sections at 1440×900, 768×1024 and 844×390; routed tools (AI Log, Audit Log, Admin Inbox, Admin Dashboard, Edit Part editor) through normal navigation; theme retention without toggling. See the completion table.

Follow-up pass (F1 fix verification and wide-table check): no application code, configuration, or data changed. Actions were read-only: search queries, scroll, viewport resizes, one constant read-only SQL SELECT (12 columns), and closing the dev error toast. No backup, restart, save, upload, or validation dispatch. The only file written is this report.
