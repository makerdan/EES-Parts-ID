# Production cold-load baseline

## Scope, admission and evidence status

This is a measurement-only audit of the published Parts ID website. No
application, API, authentication, database, dependency, production configuration
or deployment changes are part of this work. Recommendations are not implemented
speedups.

Execution plan: `.local/tasks/2bcfd242-9ec9-4e3a-96fe-52b1c6283e3e.md`,
revision **1**, bound to **test-fast**. Provision and context/seal checks passed
before the first measurement.

- Failure Gate contract:
  `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`.
- Regression Guard contract:
  `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
- Classification: verification/report-only; self-satisfying evidence checks,
  with no material application behavior change.
- Separate independent verification: not selected.
- Baseline catalog: valid and empty at admission; no ignored failures.

## Target and environment

The deployment service identified `https://eespartsid.replit.app` as the current
public autoscale deployment, with a successful current build. An unauthenticated
GET returned HTTP 200 at `https://eespartsid.replit.app/`, with no redirect,
HTML title **EES Parts ID**, an empty root and hashed Expo web scripts.
A separate, untimed public visual capture showed the Parts ID email/password
sign-in screen. This visual check is not one of the measured navigations.

There is no deployment Git SHA exposed by the metadata used here. The deployed
asset identifiers, rather than local export sizes or workspace revision, identify
the measured payload. No `.replit.dev` preview or development bundle is used as
performance evidence.

Browser: installed **Chromium 152.0.7977.64**, headless Linux, controlled through
the Chrome DevTools Protocol (CDP) using Node's existing WebSocket implementation.
No browser package or dependency was installed. The temporary driver and browser
profiles are ignored local state, not a committed profiling harness.

| Profile | Viewport | Device scale / touch | Network | CPU |
| --- | --- | --- | --- | --- |
| Desktop | 1365 × 900 CSS px | 1 / off | Natural host connection, no artificial throttle | 1× |
| Mobile emulation | 390 × 844 CSS px | 3 / on | CDP: 150 ms latency, 200,000 B/s download, 93,750 B/s upload, cellular4g | 4× slowdown |

Mobile uses an Android 13 / Chrome 152 mobile user-agent string. This is
Chromium emulation on shared host hardware, **not real iOS Safari**, a physical
Android device or a controlled hardware benchmark. Throughput settings are bytes
per second (1.6 Mbit/s down and 0.75 Mbit/s up), not megabytes per second.
The host's physical CPU, upstream connection and edge/origin cache state are
uncontrolled. A browser-cold profile does not prove a cold server.

## Controlled cases and usable-screen definition

For each profile, three independent profile directories supply three paired
triplets, in order **fresh → repeat → reopened**. The desktop triplets precede
the mobile triplets. No unrelated tabs or background builds are launched by the
measurement driver. The single untimed visual check is disclosed above.

| Case | HTTP cache | App storage | Cookies/auth | Browser lifecycle |
| --- | --- | --- | --- | --- |
| Fresh | New profile directory; initially empty; caching enabled | Initially empty local/session storage, IndexedDB and Cache Storage | New anonymous profile | New Chromium process |
| Repeat | Natural cache from the preceding fresh navigation; never disabled or cleared | Retained local storage; same page/tab browsing context | Retained natural anonymous cookies | Same process and profile; navigate to about:blank, then `/`, not a forced reload |
| Reopened | Retained on-disk profile cache; memory cache cannot survive process exit | Retained persisted profile data; new browser session | Natural cookie persistence, no forced session-cookie restoration | Graceful `Browser.close`, await process exit, launch a new Chromium process with the same directory |

Each measured navigation requests `/` and observes the client-selected final
route. Its fixed observation window is **55 seconds from CDP Page.navigate
dispatch**, with CDP calls bounded to eight seconds and a 30-minute overall
exercise limit. There are at most 18 measured navigations and no silent retries.
Readiness not seen within the window is recorded as unavailable/timeout, never
as zero. Timers use the page's navigation-relative `performance.now()` clock;
the observation-window clock starts slightly earlier at driver dispatch.

**Anonymous usable sign-in** means final route `/login`, visible nonzero-sized
email/password fields and Sign In control, all enabled, no visible progressbar,
and an unobstructed hit-test inside the Sign In control. The first positive
100 ms polling sample is followed by two animation frames before recording
readiness. This is an observable visual/enabled-control milestone, not proof of
successful credential submission. No credentials are entered or submitted.
The polling/frame delay makes this a conservative sampled proxy, not an exact
React commit timestamp. It is not `load`, DOMContentLoaded or network idle.

**Authenticated usable Search** would require an already-authorized approved
session, approval blockers cleared and visible enabled Search controls without
submitting a search. No such session was available in the accessible browser
environment. No accounts were created, credentials requested, approvals changed,
cookies imported or access controls bypassed. That measurement is **blocked**.

## Collection and privacy boundary

Ephemeral page observers collect paint, largest-contentful-paint and long-task
entries from document initialization. CDP records request/response/finish/cache
events. Resource Timing provides encoded and decoded body sizes where exposed.
Only allowlisted timing data and response headers are retained in the compact
published results. Response bodies, cookie values, request headers, authorization,
query strings/values, inventory records, user identifiers and raw profiles are
not deliverables. Third-party request locations are reduced to categories.

`Content-Encoding`, `Cache-Control`, `ETag`, `Last-Modified`, `Vary`,
`Content-Length`, `Age` and `Content-Type` are the allowed response headers.
Missing headers mean absent in the observed browser-facing response, not absent
from every origin or edge configuration. Browser-facing response behavior does
not establish which layer generated it.

CDP `loadingFinished.encodedDataLength` is actual network transfer accounting,
including response protocol overhead as Chromium reports it. Resource Timing
`encodedBodySize` and `decodedBodySize` are body sizes, not interchangeable with
that transfer count. A cached resource can have nonzero decoded bytes and zero
network transfer. Cross-origin Resource Timing sizes can be hidden without
Timing-Allow-Origin; these are unavailable, not a claim of zero cost.

Long tasks measure main-thread tasks over 50 ms. Their total and longest duration
describe main-thread occupancy, not a sum to add to overlapping downloads.
No stack-level CPU trace is captured, so specific module/function attribution
remains unavailable. `window.Clerk.loaded` first observed true is a polling
proxy for frontend SDK readiness, not an internal initialization event.
Font request completion is not itself a font-gate or paint timestamp.

## Observed results

UTC exercise window: **2026-11-06 02:49:10–03:05:54**, about 16 minutes
44 seconds. First measured dispatch: 02:49:11.380; last: 03:04:59.076.
All 18 navigations completed their fixed window and reached anonymous `/login`.
No navigation was retried. Actual capture windows were 55,005–55,080 ms;
the small overrun is driver/collection overhead, below the 60-second cap.

### Summary: median [minimum–maximum], n = 3 per row

All timing values in this table are **milliseconds**. These are descriptive
observations, not population estimates. No p95 is inferred from three samples.

| Profile / case | Navigation TTFB | FCP | LCP at window end | Usable sign-in |
| --- | ---: | ---: | ---: | ---: |
| Desktop fresh | 421.7 [410.5–1179.8] | 1540 [1444–2244] | 3132 [3080–4032] | 3142.8 [3083–4050.1] |
| Desktop repeat | 116.3 [115.7–128.1] | 1076 [908–1348] | 2372 [2208–2804] | 2375 [2260.6–2829.1] |
| Desktop reopened | 195.3 [175.4–434.8] | 1024 [1020–1204] | 2452 [2360–2544] | 2459 [2353.3–2601.7] |
| Mobile fresh | 575.3 [549.7–646.5] | 25436 [25176–25716] | 35156 [34888–35300] | 35216 [34918.4–35300.2] |
| Mobile repeat | 114.7 [112.9–134.8] | 25512 [25312–25784] | 34100 [33636–34348] | 34115.2 [33644.5–34369.2] |
| Mobile reopened | 181.4 [170.9–198.1] | 25024 [24288–26904] | 33364 [32984–35264] | 33390.2 [33012.1–35291.8] |

Navigation TTFB here is `navigation.responseStart` relative to navigation start,
including connection/setup before request dispatch. The companion CSV also
records `responseStart - requestStart`; for example desktop fresh #1 was
1179.8 ms navigation TTFB but 110.4 ms request-to-first-byte. Do not attribute
that whole initial 1.18 seconds to server processing or an autoscale cold start.
LCP and usability are independent observations and can occur in either order.
The final LCP candidate is observed within the fixed window, without a user
interaction ending LCP observation.

| Profile / case | Known JS transfer bytes, median [range] | Long-task count, median [range] | Long-task total ms, median [range] | Longest task ms, median [range] |
| --- | ---: | ---: | ---: | ---: |
| Desktop fresh | 4866936 [4866643–4867687] | 2 [2–2] | 147 [144–155] | 76 [73–85] |
| Desktop repeat | 4507129 [4506410–4507403] | 2 [2–3] | 187 [175–259] | 90 [90–101] |
| Desktop reopened | 4507776 [4507238–4508126] | 2 [2–3] | 165 [151–253] | 83 [77–95] |
| Mobile fresh | 4866239 [4863985–4867109] | 13 [11–15] | 2319 [1617–2345] | 589 [418–626] |
| Mobile repeat | 4507799 [4506358–4509012] | 11 [9–13] | 1725 [1524–2238] | 533 [453–596] |
| Mobile reopened | 4506833 [4506707–4508031] | 11 [10–11] | 1751 [1602–1821] | 495 [459–570] |

**JavaScript count and byte boundaries:** Every navigation has **13 completed
script Resource Timing entries** in the 55-second startup window: six hashed
Expo assets, six same-origin API-category script responses and one cross-origin
analytics script. All 13 started before usable sign-in except mobile fresh,
where 11 started before it and two after it. The initial HTML directly names
three Expo scripts plus analytics; route/runtime scripts are discovered later.
There are 15 CDP Script record IDs, including two nonterminal wrapper records
around script redirects. Those two have no completed-byte evidence and are not
invented additional completed downloads.

Known JS transfer above is the sum of observed CDP completed Script transfers,
including the analytics script when downloaded. It is a **measured subtotal**:
the two nonterminal wrapper records have no byte accounting, so a fully
reconciled redirect-hop total is unavailable. Zero bytes are not assigned to
unknown records. The same-origin completed scripts expose **4,852,417 encoded
body bytes and 5,720,766 decoded body bytes** per navigation, including
cache-served bodies. Analytics body sizes are hidden by cross-origin Resource
Timing and excluded from those body sums; full all-origin decoded bytes are
unavailable. Those facts explain why warm transferred bytes are lower while
decoded sizes remain constant.

### Individual observations and compact records

Each row below is a real observation; D = desktop, M = mobile. Times are ms.
Transfer, encoded/decoded sizes, per-row Clerk proxy, long-task totals/maxima,
font/map transfer, cache events, storage booleans, UTC and actual windows are in
[the sanitized compact results](production-cold-load-results.csv).
[The companion timeline](production-cold-load-timeline.csv) preserves per-row
common-bundle, font and map intervals. `NA` means no such request observed,
not zero-duration work.

| ID | Case | TTFB | FCP | LCP | Usable |
| --- | --- | ---: | ---: | ---: | ---: |
| D1 | Fresh | 1179.8 | 2244 | 4032 | 4050.1 |
| D1 | Repeat | 116.3 | 1348 | 2804 | 2829.1 |
| D1 | Reopened | 434.8 | 1204 | 2452 | 2459 |
| D2 | Fresh | 421.7 | 1444 | 3132 | 3142.8 |
| D2 | Repeat | 128.1 | 908 | 2208 | 2260.6 |
| D2 | Reopened | 195.3 | 1024 | 2360 | 2353.3 |
| D3 | Fresh | 410.5 | 1540 | 3080 | 3083 |
| D3 | Repeat | 115.7 | 1076 | 2372 | 2375 |
| D3 | Reopened | 175.4 | 1020 | 2544 | 2601.7 |
| M1 | Fresh | 549.7 | 25716 | 35300 | 35300.2 |
| M1 | Repeat | 112.9 | 25784 | 34100 | 34115.2 |
| M1 | Reopened | 170.9 | 24288 | 32984 | 33012.1 |
| M2 | Fresh | 575.3 | 25176 | 34888 | 34918.4 |
| M2 | Repeat | 114.7 | 25512 | 34348 | 34369.2 |
| M2 | Reopened | 181.4 | 26904 | 35264 | 35291.8 |
| M3 | Fresh | 646.5 | 25436 | 35156 | 35216 |
| M3 | Repeat | 134.8 | 25312 | 33636 | 33644.5 |
| M3 | Reopened | 198.1 | 25024 | 33364 | 33390.2 |

## Payload identity and real response behavior

The following six actual same-origin Expo resources were stable across all 18
observations. Prefix for every filename: `/_expo/static/js/web/`.

| Filename | Encoded = decoded body bytes |
| --- | ---: |
| `__expo-metro-runtime-8c088df87a31e4e6accd81c554ec290d.js` | 3751 |
| `__common-d0a7cd37b7a093ee932d53d6143d720b.js` | 3270581 |
| `entry-f562c7031ef5d5e7d050fb86c4b18ce7.js` | 1118884 |
| `_layout-e03aa3242fe5842beb1ef48f38122d29.js` | 94667 |
| `_layout-c971e2a6793ed9b62a81260f3ee39b82.js` | 6133 |
| `login-94f56a6fd0fd6eedc23fd12784dd6696.js` | 8278 |

The common and entry files alone contain **4,389,465 uncompressed body bytes**;
all six contain **4,502,294**. These are deployed response measurements, not
old export-directory sizes.

Actual font URLs use prefix
`/assets/__node_modules/.pnpm/@expo-google-fonts+inter@0.4.2/node_modules/@expo-google-fonts/inter/`:

| Suffix | Encoded = decoded body bytes |
| --- | ---: |
| `400Regular/Inter_400Regular.51b6ad87261f18b6433ec52871ddfabc.ttf` | 342408 |
| `500Medium/Inter_500Medium.137ab18bace28dd0bd83eb3b8ed2bc54.ttf` | 342892 |
| `600SemiBold/Inter_600SemiBold.a5f35888d2da465de352e0dcfaf33324.ttf` | 343632 |
| `700Bold/Inter_700Bold.6e237de4f1f413afa2fcc45c77ac343a.ttf` | 344072 |

Four fonts total **1,373,004 body bytes**, downloaded again on all 18 visits
(actual transfer 1,374,421–1,375,250 bytes per visit). All four report loaded at
window end; the embedded feather font reports unloaded and has no separate
network request. No font-gate completion timestamp was instrumented.

The browser-facing responses below were captured during the measured GETs, not
inferred from source or HEAD alone. “Absent” refers to these responses.
HTTP/2 was observed for the same-origin resources.

| Representative response | Content-Encoding | Cache-Control | Validators | Observed repeat/reopened behavior |
| --- | --- | --- | --- | --- |
| `/` HTML, 1571 body bytes | Absent | `private` on first fresh sample; absent on subsequent desktop D1 samples | ETag and Last-Modified absent | 200 network response, not disk/304 |
| Common bundle, 3,270,581 body bytes | Absent | Absent | Both absent | 200 network response; ~3.274 MB transfer each |
| Entry, 1,118,884 body bytes | Absent | Absent | Both absent | 200 network response; ~1.120 MB transfer each |
| Layout chunk `e03aa…`, 94,667 body bytes | Absent | Absent | Both absent | 200 network response |
| Inter Regular, 342,408 body bytes | Absent | Absent | Both absent | 200 network response, ~343 KB transfer |
| API-category representative script, 325,074 decoded / 83,785 encoded body bytes | `br` | `private, max-age=31536000, s-maxage=31536000, immutable` | Weak ETag present; Last-Modified absent | Disk cache, zero observed transfer |
| Analytics script | `gzip` | `public, max-age=86400, must-revalidate` | Weak ETag and Last-Modified present | Disk cache, zero observed transfer; decoded body size hidden |
| Floor-plan metadata | Absent | `public, max-age=300, s-maxage=300, stale-while-revalidate=60` | Weak ETag present | No request observed on repeat/reopened |
| Floor-plan SVG, 1,776,942 body bytes | Absent | `public, max-age=60` | Weak ETag present | No request observed on repeat/reopened |

The representative compressed proxy script has `Vary: Accept-Encoding` and
Content-Length 83,785. Analytics has `Vary: Accept-Encoding`. The same-origin
Expo/font examples have neither an observed Content-Length nor Vary header;
their body sizes above come from Resource Timing. The source static-file
server sets content types without explicit compression/cache/validator handling,
which is consistent with these static-asset observations. It does not prove the
exact deployed source revision or whether an edge could alter headers. HTML
`private` is not assigned to the source server by this audit. Edge and source
timings cannot be separated from these browser records.

Every fresh visit recorded zero disk-cache responses. Every repeat and reopened
visit recorded **seven** disk responses (six API-category scripts and analytics),
with zero observed transfer for those responses. No memory-only served-from-cache
event or wire 304 was observed. Do not generalize that to “the site has no
cache”: some scripts do reuse disk cache, while the six Expo scripts and four
fonts download again. Browser cache was enabled throughout.

HTML fetched before and after the matrix had identical SHA-256:
`02009340b72a526d81f9032b4d57c7e8940df82801d8f95431b77c7500005c8d`.
Stable HTML, script IDs and body sizes give no indication of a payload change
during this window; they cannot prove no backend/third-party change occurred.

## Startup timeline and attribution

Representative intervals below use navigation-relative milliseconds from
Resource Timing. They overlap; **do not add their durations**.

| Observation / phase | D1 fresh | M1 fresh | M1 repeat | M1 reopened |
| --- | --- | --- | --- | --- |
| Navigation first byte | 1179.8 | 549.7 | 112.9 | 170.9 |
| Common bundle | 1191.2–1773.1 | 635.3–23420 | 204.2–23660.4 | 255–22393.4 |
| Entry bundle | 1191.3–1666.2 | 635.5–12499 | 205.3–12025.7 | 255–11645.8 |
| Four font requests, combined envelope | 2215.2–2500.7 | 25588.1–32643.8 | 25644.3–32709.8 | 24217.4–31350.4 |
| FCP | 2244 | 25716 | 25784 | 24288 |
| First compressed API-category script resource | 2507.6–2939.4 | 32733.1–33474.6 | 32767.3–32930.6 | 31404.4–31572.2 |
| Clerk loaded polling proxy | 3719 | 34788.9 | 33730.2 | 32592.2 |
| Usable sign-in | 4050.1 | 35300.2 | 34115.2 | 33012.1 |
| Floor-plan metadata | 2511.6–3374 | 32882.3–34150.5 | No request | No request |
| Floor-plan SVG | 3376.7–3908.9 | 34168.3–44718.7 | No request | No request |
| Approval `/api/auth/status` | Not observed | Not observed | Not observed | Not observed |
| Inventory requests/sync | Not observed | Not observed | Not observed | Not observed |

The map metadata end / SVG start on M1 are rounded page-relative values;
the CSV preserves the combined envelope, not a claimed internal prefetch event.
The network records show the **fresh** map request in all six fresh profiles,
but none in the 12 repeat/reopened cases. This is consistent with persisted
floor-plan reuse, not proof of its internal storage-read time or a guarantee
that cache invalidation always works.

**Observed contribution:** the mobile common bundle occupies roughly the first
23 seconds of transfer, alongside the entry bundle. First paint follows bundle
download and long tasks. Fonts then occupy about seven more seconds; Clerk's
loaded proxy appears after their completion, and usable sign-in follows.
That sequencing supports download/font-gate investigation before blaming
approval or inventory work, which was not observed anonymously.

**Main thread:** on M1 fresh, long tasks included 626 ms starting at 23,552.7,
368 ms at 25,109.7, and 176 ms at 44,745.8. The last is after usable sign-in and
near SVG completion; it is not attributed to SVG parsing without a stack trace.
Observed total long-task time is 1.617–2.345 seconds for mobile fresh, far less
than the roughly 35-second readiness wait. This does not measure all CPU work
(short tasks are excluded), but it does not support treating long-task totals
as the entire delay.

**Unknown internal events:** exact font gate, React provider mount, Clerk start,
approval-state transitions and inventory cache hydration are not instrumented.
Sanitized `/api/[other]` records deliberately lose exact endpoint/module names,
so their individual environment/client response intervals cannot be uniquely
attributed. `window.Clerk.loaded` is the direct observable readiness proxy.
The source font-then-Clerk order is a hypothesis consistent with the timeline,
not a causal experiment on the deployed app.

The existing website naturally issued analytics requests and startup requests,
including HEAD connectivity checks (some cancelled). The measurement observer
did not transmit telemetry or submit a search/login/upload. No analytics payload,
request body or response data body was collected. These natural site requests
are not synthetic writes added by a profiling system.

## Session and evidence-completeness handoff

Same-process repeat and genuinely reopened processes were both obtained for
every triplet; process exit was awaited before relaunch. Disk-cache reuse after
relaunch independently confirms that the profile was not replaced with an empty
one. No reload is labeled a new session.

All 18 final snapshots had `Clerk.session` absent, the settings local-storage
key present, three local-storage keys total, zero session-storage keys and no
local-storage key matching inventory/Fuse. No login existed to test survival.
No approved inventory cache was available to test survival; IndexedDB/Cache
Storage contents were not enumerated or validated. Settings presence alone does
not prove the settings value survived (the app can recreate defaults).
Absence of repeated floor-plan requests is a reuse proxy, not full app-storage
integrity verification. Raw cookies were never exported.

| Requirement label | Actual evidence / detecting check | Disposition and missing evidence |
| --- | --- | --- |
| R1 Live target / deployed identity | Deployment metadata, final 200 HTML, six stable hashed assets, pre/post HTML digest | Observed; deployed Git/build revision unavailable |
| R2 Six-case matrix, three observations each | 18 rows in results/timeline CSVs; graceful close and different new process per reopened case | Observed; HTTP/app caches independently controlled by fresh profiles vs retained profile; origin/edge coldness unknown |
| R3 Visible enabled usability, TTFB/FCP/LCP | Each row has a non-null usability sample, paint entries and navigation timing | Anonymous observed, zero readiness timeouts; polling/frame milestone is a proxy, not successful authentication |
| R4 JavaScript and headers/cache evidence | Body-size table, actual browser response headers, per-row transfer and disk/304 counts | Completed-resource evidence observed; two wrapper records lack terminal bytes; third-party decoded body unavailable |
| R5 Main-thread / startup attribution | Long-task counts/total/max, representative timestamped long tasks and common/font/map intervals | Observed at task/resource layer; full trace stacks and internal gate timestamps unavailable |
| R6 Authenticated Search, login/inventory survival | No existing approved session, no auth/status or inventory request, signed-in false in every row | **Blocked**, not a successful Search or login-survival measurement; inventory persistence unverified, not zero-cost |
| R7 Real repeat/new-session cache distinction | Seven disk responses per retained-profile visit; static JS/fonts still network 200; no wire 304 or memory-only event | Observed within these visits; not a universal cache-policy proof |
| R8 Privacy-safe reproducibility | Allowlisted CSV columns/header summaries; no raw profiles/HAR/traces, tokens, queries, data bodies or private screenshots committed | Delivered; temporary browser data remains ignored local state |
| R9 Fixed budgets / deployment drift | 18 navigations, 55-second windows, 1004-second exercise, same payload IDs | Within caps; no retries/timeouts; no detected static payload change; backend/third-party drift cannot be excluded |
| R10 Assigned static validation | Revision-1 task-context `test-fast`, workload in `scripts/validation-steps.mjs` | Three terminal attempts recorded in Validation below; none is a speed/performance PASS |

Missing evidence above is explicitly non-passing for that measurement. It is not
replaced by preview/local build timings, guessed zeros, or claims that emulation
proves device performance. These limitations were anticipated within the
report-only scope; no production optimization has been performed.

## Prioritized recommendations, not implemented fixes

Rank reflects the measured anonymous critical path. Expected benefit is a
direction and exposed work, **not an achieved or promised speedup**.

| Rank | Recommendation | Measured contribution / expected benefit | Confidence | Trade-offs / missing evidence |
| --- | --- | --- | --- | --- |
| 1 | Establish delivery compression and explicit safe caching for hashed static JS/fonts | Six Expo scripts repeatedly transfer 4.502 MB of raw bodies; fonts add 1.373 MB every visit. Common+entry precede first paint and dominate the constrained download interval. Compression targets first-visit transfer; immutable hashed-asset caching targets repeat/reopened transfer. | High that these bytes repeat uncompressed; benefit size unmeasured | Verify exact deployed serving layer, immutable filename guarantees, Vary and cache invalidation; do not apply immutable policy to HTML, auth or private API data. Compression ratio and post-change timing need measurement. |
| 2 | Reduce the code needed before anonymous sign-in, based on a real bundle/CPU analysis | Common+entry alone are 4.389 MB; mobile common completion at ~22.4–24.8 seconds precedes first paint. Smaller entry graph could reduce download and parse work. | High for payload contribution, medium for any particular split | App already has multiple chunks; “enable splitting” alone is not a demonstrated fix. Inspect source maps/import graph before selecting map/Excel/PDF or other modules; avoid auth/startup routing regressions and excessive serial chunks. |
| 3 | Reduce or decouple blocking font work | Four TTFs total 1.373 MB; mobile font envelope ~7.1 seconds after bundle execution, before observed Clerk readiness. System-font readiness, fewer weights or suitable web formats may reduce that interval. | High for timing/bytes, medium for selected change | Preserve layout/accessibility/brand and native loading behavior; font-gate causality is source-consistent but not experimentally isolated. Compare formats/subsetting and text shift before choosing. |
| 4 | Consider deferring anonymous floor-plan prefetch | Fresh profiles fetch a 1.777 MB SVG; M1 finishes at 44.7 seconds, after usable sign-in at 35.3 seconds. Could reduce irrelevant first-visit bandwidth and later main-thread work. | High for download, low/medium for readiness benefit | It overlaps Clerk and post-sign-in time; cannot claim its full duration delays sign-in. Deferral can slow first Map use or offline readiness. Persisted profiles already avoid it here. |
| 5 | Inspect auth initialization only after the large static phases | Clerk proxy becomes ready after fonts; M1 fresh font end 32.64 seconds, loaded proxy 34.79 seconds, usable 35.30 seconds. Some compressed scripts already cache correctly. | Medium for phase order, low for provider-specific optimization | Exact environment/client events were redacted to broad categories; no provider fault or approval bottleneck is established. Preserve session/security semantics and obtain authorized Search evidence before changing approval/inventory scheduling. |

There is no evidence here to prioritize an anonymous inventory synchronization
optimization or an API database optimization: those authenticated flows were not
measured. No automatic optimization tasks are created, as required by the
assignment's out-of-scope boundary.

## Reproducible rerun procedure

1. Use an environment with the existing Chromium binary and Node WebSocket
   support. Record browser version, UTC start/end, physical execution environment
   if known and current deployment metadata. Fetch `/` once, record the final
   URL/title, script identifiers and a digest of the HTML. Do not rebuild,
   republish or benchmark the development preview.
2. Plan exactly six triplets, three for desktop then three for mobile, with new,
   private profile directories per triplet. Bound the entire driver to 1800
   seconds and each measured navigation to less than 60 seconds. No retries
   inside the 18-navigation budget. Keep raw profiles/traces/HAR ignored and
   private; publish only sanitized summaries.
3. Launch the installed Chromium with `--headless=new --no-sandbox
   --disable-dev-shm-usage --disable-background-networking --no-first-run
   --no-default-browser-check --remote-debugging-port=0
   --user-data-dir=<private-triplet-directory> about:blank`.
   Connect to the page target's CDP WebSocket. Enable Network, Page and Runtime;
   call `Network.setCacheDisabled` with `cacheDisabled: false`. Do not clear
   caches between the retained-profile cases.
4. Apply `Emulation.setDeviceMetricsOverride` with the table's width, height,
   deviceScaleFactor and mobile flag. Apply `Emulation.setCPUThrottlingRate`
   (1 or 4). For mobile also enable touch, set the documented mobile UA and call
   `Network.emulateNetworkConditions` with `offline: false`, `latency: 150`,
   `downloadThroughput: 200000`, `uploadThroughput: 93750`,
   `connectionType: "cellular4g"`. These are configured CDP limits, not a
   guarantee that each individual measured request adds exactly 150 ms.
5. Before navigating, install a `Page.addScriptToEvaluateOnNewDocument` observer:
   `PerformanceObserver.observe({type, buffered: true})` for `paint`,
   `largest-contentful-paint` and `longtask`. Retain only startTime/duration and
   paint name; do not retain LCP element/text. Poll the usable-control criteria
   above every 100 ms and record `performance.now()` after two animation frames
   following the first passing sample. Separately poll `window.Clerk?.loaded`.
   Do not set app state, submit forms or transmit the observations.
6. Subscribe to CDP `requestWillBeSent`, `responseReceived`,
   `responseReceivedExtraInfo`, `requestServedFromCache`, `loadingFinished` and
   `loadingFailed`. Preserve only method, resource category, timestamp, safe
   asset pathname, status, cache flags, protocol, encodedDataLength and the
   header allowlist. Reconcile redirect wrappers separately from completed
   resources; unknown transfer/decoded fields stay unavailable.
7. Navigate to `/`, wait the fixed 55-second observation window from dispatch,
   then collect navigation timing, script/font/resource timings, final route,
   observers and booleans for signed-in/settings/inventory-key presence. Keep
   local-storage values, cookie contents and inventory data out of the result.
   Record failed/unavailable milestones and observer support explicitly.
8. For repeat, navigate to `about:blank`, wait 250 ms and navigate to `/` in the
   same browser/profile. For reopened, issue `Browser.close`, await process exit,
   and launch a genuinely new Chromium process on the same profile directory.
   Reapply CDP settings/observers and navigate to `/`. Repeat with two more fresh
   triplets, then the three mobile triplets.
9. Do not sign in unless an already available authorized approved-user session
   is accessible. Do not create users, import credentials or change approvals.
   Label authenticated Search/cache survival blocked when unavailable. Inspect
   persisted inventory metadata only if safe and authorized; do not infer a
   cache survived merely because a default settings key reappears.
10. Fetch HTML again and compare identifiers/digest. Publish individual values
    plus median/min/max per three-sample case. Keep network transfer, encoded
    body and decoded body columns separate, distinguish zero cache transfer
    from unavailable cross-origin fields, and explain overlapping phases.
    Delete temporary raw profiles according to the environment's private-data
    retention policy; never commit them. Do not add a permanent harness or
    telemetry service for this audit.

## Validation

Only the revision-1 bound `test-fast` workload is selected. Its actual current
definition contains static/configuration/contract checks, library/artifact
typechecks, lint and browser-bundle checks. It does not establish loading speed.
The supported task-context route is:

```sh
export TASK_PLAN_FILE=.local/tasks/2bcfd242-9ec9-4e3a-96fe-52b1c6283e3e.md
export TASK_LOCAL_ID=2bcfd242-9ec9-4e3a-96fe-52b1c6283e3e
export TASK_PLAN_REVISION=1
node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"
```

**Three terminal `test-fast` attempts failed** on the same task ID, revision 1,
bound tier and supported `node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"`
route:

| Attempt | Context | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Initial task run on the original task base; validation lock wait 0.2s, execution 12.7s | **FAILED** at `ci-validation-parity-contract`: 9 passed / 1 failed / 35 skipped | `.local/state/cold-load-private/test-fast.log` |
| 2 | User-requested retry; same source/base; lock wait 0.2s, execution 7.7s | **FAILED** at the same `ci-validation-parity-contract`: 9 passed / 1 failed / 35 skipped | `.local/state/cold-load-private/test-fast-retry.log` |
| 3 | Required validation after task changes synchronized with main; lock wait 0.1s, execution 48.6s | **FAILED** at `validation-runtime-contract`: 14 passed / 1 failed / 30 skipped | `.local/state/cold-load-private/test-fast-rebased.log` |

Attempts 1 and 2 hit the previously described external-worker
`run_timeout_report` missing-executable failure. The newer main branch fixed
that specific failure: attempt 3 passed `ci-validation-parity-contract`, then
failed later in `scripts/test/validation-runtime-contract.test.mjs:1512`:

```text
Error: ENOENT: no such file or directory, open
'/tmp/test-all-complete-results-B9tTkj/report-pids'
```

The test expected a timeout fixture to create `report-pids`, but that file was
absent when its assertion read it. The fixture directory had already been
cleaned by the time of read-only inspection. The task changes only report
documentation, not this test or its fixture. No baseline record exists for this
failure and no isolated retry was made; the fast tier stopped at this failure,
so its remaining 30 steps were skipped. The failure remains **FAILED**, not
ignored or passed.

The failing assertion is in
`scripts/test/ci-validation-parity-contract.test.mjs:225`, the bounded
`test-all` fixture's expected zero exit. Its component fixture results passed,
but aggregate report execution failed:

```text
owned-worker: FileNotFoundError: [Errno 2] No such file or directory: 'run_timeout_report'
[test-all] ERROR: cleanup unconfirmed; retained runtime state
```

Read-only source inspection shows `scripts/test-all.sh` defines
`run_timeout_report` as a shell function, then supplies that name to
`run_owned`, which dispatches through an external Node owned-command process.
The source code and fixture are unchanged by this report-only task. This is
strong evidence of an unrelated existing validation-runner defect, not a
production load failure; it is **not an active ignored baseline**, and the
failed workload remains failed. No baseline exception was invented.

The admission route's only focused command is for API Jest suites, not arbitrary
shell-contract retries. No unsupported isolated retry was used and no passing
retry or pre-existing test receipt is claimed. The plan forbids a second broad
completion run and forbids runner changes; neither was performed. Typechecks,
lint and later checks were skipped by fail-fast, not passed.

**Delivery state:** the anonymous measurement/report evidence is delivered;
authenticated scope has the explicit session blockers above. Overall task
acceptance remains **BLOCKED by failed static validation on the synchronized
base**, not PASS. The previous reporter-dispatch failure is resolved on that
base; the new `report-pids` fixture failure needs investigation in the existing
validation-runtime maintenance scope. No broader tier, automatic optimization
tasks, production fixes or performance-regression budget were added.
