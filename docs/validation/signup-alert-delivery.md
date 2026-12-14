# Signup alert repair — delivery evidence

## Bound context

- Native task: #2202, Accept authentic new-user signup alerts.
- Admitted identity: `fae9625f-8b91-49e0-9ecc-376f01f7ba0c`, revision **3**.
- Sealed plan: `.local/tasks/fae9625f-8b91-49e0-9ecc-376f01f7ba0c.md`.
- Bound tier: **standard-plus**, unchanged.
- Classification: material security, compatibility, concurrency and data-integrity
  repair. Separate read-only verification was **not selected**.
- The baseline catalog parsed with **zero records**. No failures were ignored.
- Revision 1 integrated the complete 16-path native source handoff. Revision 2
  explicitly covers the now-reachable concurrent-delivery and fallback-retry
  failures in the original required cases, and the owner's Applet configuration.
  Neither amendment takes over #2203's deadline-test repair.
- Revision 3 records the first broad run's public-fixture classification failure
  and permits one replacement standard-plus run after the source-only fixture
  representation correction. The tier and all checks remain unchanged.

## Source provenance and actual changes

The incoming native description carried a complete patch with SHA-256
`0de0ebc2ac7ee45d7285e40d3742d7c6bcad715e4bed38117f78498d3c79dec8`.
Its base object existed locally; its snapshot object did not. All 16 paths were
integrated from that patch, not reconstructed from an unavailable fork. The
seven new files matched their incoming contents before repair. Migration slot
0054 was unoccupied. Existing Expo and Google-login changes were preserved.
Only the verifier dependency was reconciled through pnpm; no admission ledger
was copied.

The verifier's key decoding, header mapping, timestamp tolerance and signature
algorithm did not need weakening or replacement. The failing request helper
signed JSON text but sent a Buffer under `application/json`. Superagent serialized
that Buffer into different JSON bytes. The helper now sends the signed string.

After requests reached persistence, the retained concurrency and retry-cap cases
exposed two additional failures. All three account transaction phases now acquire
the same PostgreSQL transaction advisory lock before row locks, avoiding opposing
event/user/outbox lock orders across duplicate deliveries. The fallback retry
array is indexed by completed prior attempts rather than `attemptCount - 1`,
so the first failed submission has a finite five-second delay.

The outbound event is `parts_id_new_signup`, matching the owner's reported enabled
Applet. The only outbound payload value is
`Parts ID: a new signup is awaiting approval.` No user identity is sent.
Production request timeout remains **5,000ms**.

## Requirement / case / assertion / result map

| Requirement | Actual guard and assertions | Observed result / disposition |
| --- | --- | --- |
| Diagnose signed bytes, not just helper agreement | `newUserWebhook.test.ts`: local raw-body probe asserts Buffer JSON is not byte-equal and has the serialized-Buffer length; string transport is byte-equal including whitespace and UTF-8 | Passed |
| Independent provider-compatible known answer | Published Svix fixed body, public example key, ID, timestamp and literal signature traverse the real endpoint under a scoped fixed clock; HTTP 200, irrelevant payload causes no event or outbound call | Passed; this fixed vector intentionally does not create an account |
| Independent authentic account creation | Node crypto HMAC with independently decoded fixture key signs noncanonical UTF-8 JSON; real route yields HTTP 200, pending regular user, accepted event/outbox, attempt 1 and one generic Applet call | Passed; complements the fixed published vector without mocking verification |
| Forgery and byte/header/timestamp tampering | Seven independent wire cases: body, message ID, timestamp, forged signature, stale/future timestamps and missing signature. Each asserts HTTP 400 plus zero user/event/outbox writes and zero outbound calls | 7/7 passed |
| Preserve all original account/delivery safety assertions | Original 11 cases retained: pending access, signature/business age rejection, duplicate/concurrent message and account identity, existing approved/banned/admin/bootstrap state, collision isolation, transaction rollback/redelivery, missing-key recovery, irrelevant event, Retry-After/attempt cap, compressed/oversized bodies | 11/11 passed, including all eight originally failing cases |
| Retry state survives first failure without Retry-After | Two new cases for provider rejection and transport failure assert HTTP 503, pending attempt 1, cleared lease, finite five-second retry, no early resubmission, successful due redelivery at attempt 2 | 2/2 passed |
| Preserve exact public route and other auth boundaries | `routeAuthorizationMatrix.integration.test.ts`: only exact POST ingress is public; trailing slash and GET require authentication; full existing matrix assertions remain | 11/11 passed |
| Types and production-file lint | API production/test typechecks after rebuilding DB declarations; changed production TypeScript ESLint; `git diff --check` | Passed. Test files are excluded by the existing lint configuration, not linted evidence |
| Running development API remains available | Managed API workflow restarted once after code/package changes; clean listening log; preview `/api/livez` returned `{"status":"ok"}` | Passed |
| Companion controlled deadline test and broad validation | Applied #2203's exact returned controlled-clock test delta; verified its file hash and unchanged production service; combined focused run includes all four IFTTT cases; revision 3 replacement standard-plus run includes the complete workload | **Passed**, 38/38 focused cases and 61/61 broad steps |
| Live phone delivery | No live IFTTT request, external endpoint setup or production activation performed | **Unverified**, out of this repair's activation scope |

## Actual execution evidence

All focused test commands used `DATABASE_ENV=test` and exported the admitted
`TASK_PLAN_FILE`, `TASK_LOCAL_ID` and matching `TASK_PLAN_REVISION`.

1. Revision 1 baseline: admitted focused `newUserWebhook.test.ts` run returned
   **8 failed, 3 passed, 11 total**. This reproduced the source handoff failure.
2. Revision 1, after wire repair and independent guards: focused webhook plus
   route-matrix suites returned **2 failed, 30 passed, 32 total**. Failures were
   the original concurrent delivery and fallback retry/attempt-cap cases.
3. Revision 2, after those explicitly admitted repairs:

   ```sh
   DATABASE_ENV=test node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- \
     --runTestsByPath src/__tests__/newUserWebhook.test.ts \
     __tests__/routeAuthorizationMatrix.integration.test.ts
   ```

   Returned **2 suites passed; 34 tests passed; zero failed** (3.567 seconds).
   The webhook suite has 23 cases and the route matrix has 11.
   Full observed output:
   `/tmp/shell-exec-output/55WCEH965HX2980XJRG5G.txt`.
   This temporary log is execution evidence, not durable source transport.
4. `pnpm exec tsc --build lib/db` followed by
   `pnpm --filter @workspace/api-server run typecheck` exited zero, including
   production, test and description-expansion test configurations. An initial
   direct API typecheck required this normal dependency declaration rebuild.
5. Production-file ESLint reported zero errors. Its three ignored-test-file
   warnings are explicitly not evidence those tests were linted.

## Supported companion handoff history

Task #2203's native description now contains the complete combined 16-path patch
against base `4f1810c023d562958aedd4707b0a984e29e76e9a`. Exact UTF-8 patch SHA-256:
`c74eefa1912f4461e80bc82094a95e54f305876ab181ed357c056ed1731a567f`.
`git apply --numstat` parsed all 16 paths. Local transport copies are
`.local/tasks/task-2203-combined-source-handoff.md` and
`.local/tasks/task-2203-combined-source.patch`; the native description carries
the complete bytes, so it does not depend on shared local files.

The handoff includes the original deadline test, the corrected service event,
and all webhook/schema/auth fixes. It contains no real secrets or admission
ledger. It asks #2203 to return its exact controlled-clock test delta and results
through a supported native description. Updating a description does not resume
a waiting task or synchronize live fork files.

The earlier blocker was resolved when #2203 returned its exact source delta
through this task's native description and was merged. Applying that delta
produced the exact repaired-test SHA-256
`d695525163f439f6332c4b774fcbe74dc946e41848b84f0ef93d2b341fa9086c`.
The production service still has Git blob
`a8adbbf58d898c062c45b88ac5120596cebd79b6`. Its 5,000ms deadline was not changed.

## Final combined execution and disposition

1. Imported only the returned deadline-test delta, not its admission ledger.
2. First revision 2 completion-selected `test-standard-plus` run
   `1-VLAKUWjrH_5jmvYlAdW` **failed** at `public-repository-boundary`.
   The scanner classified the literal assignment of a published Svix example
   signing key as credential-shaped. Downstream broad steps did not execute.
   This failure is retained; it was not ignored or declared pre-existing.
3. The public example value and known-answer signature are unchanged, now held
   in an explicitly sourced `publicProviderExample` test-data object. No scanner
   rule, allowlist or suppression was changed.
4. The exact boundary command then passed, and the admitted combined focused
   command returned **3 suites, 38/38 tests passed** in 5.264 seconds:

   ```sh
   DATABASE_ENV=test node scripts/task-admission.mjs focused "$TASK_PLAN_FILE" -- \
     --runTestsByPath src/__tests__/iftttNewUserDelivery.test.ts \
     src/__tests__/newUserWebhook.test.ts \
     __tests__/routeAuthorizationMatrix.integration.test.ts
   ```

5. Supported revision 3 amendment documented this repair and one replacement
   completion run at the unchanged standard-plus tier. The checked seal and
   completion context were passed through the normal selection route.
6. Replacement registered `test-standard-plus` run
   **`yIKhWBudW4XHlBj4T9P3l` PASSED**, exit 0, **61/61 steps**,
   597.622 seconds. The full workload includes auth, API tests, coverage, schema,
   security audit and post-merge checks. No deadline case or other check was
   excluded. Full observed log:
   `.local/state/workflow-logs/yIKhWBudW4XHlBj4T9P3l/validation.shell.exec.0`.
   Among its recorded results: 199 suites / 2,478 tests passed in the main test
   phase; coverage phases passed 124 suites / 1,897 tests and 133 suites /
   1,994 tests; post-merge regression checks passed 111/111.

**Implementation and required combined validation are complete for #2202.**
Native task closure is performed separately by the completion callback.
The parent #2173 still owns its remaining end-to-end activation requirements;
this delivery does not claim the parent's completion, a production deployment,
a live IFTTT request, or phone receipt. No additional follow-up duplicates those
existing downstream responsibilities.

## Completion sync and local install reconciliation

Completion sync preserved both memory-index additions and the exact merged
deadline-test fingerprint. The first post-sync completion attempt ran its
configured four validation commands and failed all four at
`parts-id-dependency-contract`; its code review passed. Run:
`_ohcmFQBUdEVxywDLYBtC`.

The merged manifest and lockfile specified Expo 58 and NetInfo 12.0.1, but the
local installed Expo package was still 54.0.37, whose matrix expected NetInfo
11.4.1. `pnpm install --frozen-lockfile` reconciled the local installation
without changing the manifest or lockfile. The exact dependency-contract
command then passed against the installed SDK 58 matrix. API and mobile
workflows restarted cleanly. These post-sync results are separate from the
earlier revision-bound 61/61 pass; completion validation is retried through the
required completion callback, not by manually launching another bound broad run.

The next completion validation, `kPHudo6ntchR1GdYvx1P_`, also **failed**;
code review again passed. All four configured commands now stopped at `lint`.
The merged Expo 58 lint configuration loads `eslint-plugin-react-hooks` 7.1.1,
whose resolved `zod-validation-error` 3.5.4 package does not export the required
`/v4` entry point. This is a different, newly reachable dependency compatibility
failure after correcting the stale installation, not a webhook assertion
failure. No scanner, lint rule or test was suppressed.

**Current task status: incomplete, blocked on post-sync lint dependency
compatibility.** The earlier 61/61 revision-bound pass and 38/38 focused results
remain historical evidence for that source tree, not a claim that the synced
tree passes. Correcting the shared mobile lint dependency resolution is outside
the narrowly admitted signup repair and requires an approved scope amendment
or delivery from the task owning that dependency change. No further completion
retry is launched while that mismatch remains.

## Owner-approved compatibility repair

The owner selected **Fix dependency compatibility**. Supported revision **4**
added this narrow dependency repair and its recurrence guard while retaining
the standard-plus tier and all validation rules.

- Added the consumer-scoped override
  `eslint-plugin-react-hooks@7>zod-validation-error: ^4.0.2`.
- Used pnpm lockfile generation and frozen installation; only the Hooks 7
  dependency snapshot moved from validation-error 3.5.4 to 4.0.2. Existing
  consumers of 3.5.4 remain unchanged. Expo/native versions and compiler
  declarations were not changed.
- Extended `scripts/test/parts-id-dependency-contract.test.mjs` to resolve from
  Expo's installed lint graph, load the Hooks plugin and `/v4` formatter, and
  format a real Zod 4 validation failure. The exact contract passed.
- The dependency-security contract passed, and the source diff has no whitespace
  errors. The mobile workflow restarted after package relinking.

`pnpm --filter @workspace/parts-id run lint` now successfully loads the plugin
but **fails with 191 errors and 4 warnings** in existing mobile source under the
SDK 58 React Hooks/compiler rules, including `react-hooks/set-state-in-effect`.
Observed output: `/tmp/shell-exec-output/YXU800O81TW3QT9J3GI0O.txt`.
The wrapper shell's later successful security command does not convert the lint
failure into a pass: pnpm reported lint exit 1 explicitly.

**Current status remains incomplete.** The approved package compatibility
repair is delivered, but completion still requires the newly reachable mobile
lint violations to be addressed without disabling rules or ignoring failures.
No further full completion validation is started while this known blocker
remains. App-wide lifecycle/render cleanup requires additional approved scope.

## Owner-approved app-wide lint repair — sealed revision 5

The owner subsequently approved **“Fix app-wide lint violations.”** Revision 5
records that expansion without changing the standard-plus binding, lint
severities, authentication policy, webhook verification or production deadlines.
The preceding incomplete statuses describe the earlier attempts, not the scoped
results below.

The repair separates prop/account-driven UI resets from external work, owns
native animation and gesture objects in stable state, publishes retained
callbacks after commit, makes rendered data reactive, and preserves request
generation, abort, polling and save-baseline ownership. Real asynchronous
request results and failures publish through Promise continuations. No rule was
disabled and no signature verifier was mocked permissively.

### Actual scoped results

- Mobile lint, including its dead-export scan: **PASS, zero errors/warnings**.
- Mobile `tsc --noEmit`: **PASS**.
- API Server and Canvas lint: **PASS**.
- Shared-library lint/dead-export scan: **PASS with the Canvas configuration
  context `PORT=5000 BASE_PATH=/__mockup`**. An initial invocation without that
  context returned zero but printed a Vite configuration-load error; that output
  is not evidence of a clean Canvas scan. The corrected invocation completed
  without that diagnostic. No check or configuration was disabled.
- Focused mobile run: **24 suites, 232 tests passed**, including edit/save and
  unsaved-change handling, modal photo slots, barcode permissions, bulk shelf
  flow, PDF reset/unload, help, approval polling, reference errors, admin
  dashboard/inbox/audit/AI/enrichment/import/edit flows, auth gates and result
  cards. The first command attempted an unsupported `--runInBand` combination
  with the wrapper's fixed worker setting and executed no tests; the corrected
  command used the existing wrapper unchanged.
- New delivered assertions in `committedLifecycle.test.tsx`: callbacks are not
  invoked during render, retain identity and see the latest committed values;
  suspended renders cannot publish callback values; clock timers update,
  replace and clean up under Strict Mode; PDF external-store snapshot versions
  change on append/clear and subscriptions unsubscribe.
- `usePersistedCollapse.test.ts` now proves obsolete reads across **A → B → A**
  cannot publish either the wrong value or premature readiness.
- The mobile workflow restarted and Metro bundled successfully. One public
  browser startup check initially observed a blank page, then observed the
  Parts ID login form, Email/Password, Sign In and Create Account after waiting.
  There was no page exception or remaining active request. The unchanged root
  font and Clerk-loaded gates precede the modified application state; the check
  did not establish which gate accounted for the delay. It did not sign in,
  create accounts, change data or send notifications.

Evidence: `.local/mobile-focused-results.log`,
`.local/mobile-lint.txt`, `.local/mobile-typecheck.txt`,
`.local/full-lint-results.log`, `.local/shared-lint-results.log`, and the native
completion result. Scoped results do not replace completion validation.

The original signed-wire/account/outbox/provider assertions and the companion
controlled deadline test remain present. The historical 38/38 focused API and
61/61 standard-plus results above are not represented as validation of this
newer mobile tree. No baseline failures are ignored. External activation and
actual phone delivery remain unverified and outside this repair.

## Revision 5 completion outcome — not complete

Native completion run `_ldydPW0ARQkkCZSabPZM` did **not** pass:

- `pnpm run test-fast`: **PASS**.
- Completion code review: **PASS**.
- `pnpm run test-standard:observed`: **FAIL at test**.
- `pnpm run test-standard-plus`: **FAIL at test** after lint, typecheck,
  dependency, public-boundary, codegen, auth-boundary and other preceding
  checks passed. Its API group passed **133 files / 1,994 assertions** and
  Canvas passed **21 files / 291 assertions**. The mobile group failed.
  Later schema, coverage, security and health steps were not run because the
  tier stopped at the failed test step; they are not reported as passing.
- `pnpm run test-heavy`: **rejected, exit 2**, because the pending completion
  context was bound to standard-plus. No tier was switched or weakened.

The mobile failures were isolated to admin section restoration, fake-timer
teardown in the map-to-search suite, and translated-search navigation tests.
Focused corrections now prove the first two suites pass: the storage mock
responds by its real key rather than effect order, and the mounted screen is
unmounted before draining fake timers. The search helper mock also now matches
its synchronous `resolveOfflineFallback` contract instead of returning a
Promise where a result object is required.

The correction run executed **42 tests: 40 passed, 2 translated-search tests
still timed out**. A subsequent asynchronous mutation-mock experiment did not
resolve the timeout and was removed; no production search behavior was changed
to accommodate a test. These timeouts remain unresolved. Evidence:
`.local/mobile-correction-results.log` and
`.local/search-correction-results.log`.

No further broad retry is authorized by revision 5. Continuing requires a
supported approved amendment for the remaining diagnosis and one additional
bound standard-plus run. Completion must also account honestly for the native
four-tier fan-out being incompatible with this single-tier binding; a task-locked
selected-tier result cannot be described as a passing heavy run.

## Revision 6 — owner-approved remaining repair and bounded rerun

The owner approved “Approve fixes and bounded rerun.” Supported amendment retained
the same local identity, bound standard-plus, and published sealed revision 6.
No registered validation was removed or modified.

The remaining translated-search timeout was a navigation-fixture lifecycle error:
its `useFocusEffect` mock invoked callbacks inline on every render. A focus reload
now publishes visible inventory state, so that mock created an endless
load/render/load loop. The fixture now invokes callbacks from a committed effect,
respects callback identity, unregisters callbacks and invokes cleanup on teardown.
Production search code, request deadlines and signature verification are unchanged.

Focused evidence `.local/mobile-revision6-results.log`:
**3 suites / 42 tests passed**, including all translated-search refresh,
same-query/filter preservation, retained-results, admin-only action and
Warehouse navigation assertions, plus persisted admin section restoration and
map-to-search transitions. No assertion was deleted or replaced with a permissive
transport/security mock.

The single authorized broad run uses
`node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"` with revision 6 and
`DATABASE_ENV=test`; its log is `.local/signup-revision6-standard-plus.log`.
Startup confirmed exactly `test-standard-plus`, 61 steps, and the matching sealed
task identity/revision/tier. This is the selected-tier run, not another native
four-tier fan-out. Only its terminal result counts as passing evidence.

### Revision 6 terminal result

**PASS: standard-plus, 61/61 steps, exit 0.**

- Run: `5758b283-1efc-4274-8545-ddd665ce71fb`.
- Durable status:
  `validation-runs/5758b283-1efc-4274-8545-ddd665ce71fb.json`.
- Full output: `.local/signup-revision6-standard-plus.log` and the matching
  validation-run log.
- Runner confirmed the sealed task identity, revision **6**, and bound tier
  **standard-plus** before executing the 61 steps.
- Full mobile tests: **200 suites / 2,483 tests passed**.
- Full API tests: **133 suites / 1,994 tests passed** across the two API groups;
  the coverage run independently passed **133 suites / 1,994 tests**.
- Type checks, complete lint, browser-boundary, codegen, public-boundary,
  auth-boundary, schema, full-text-search, API coverage, security-audit and
  post-merge-health-test steps all passed. No step was suppressed.

This terminal result closes the mobile failures described under revision 5.
The historical native four-tier completion attempt remains failed; no heavy
run is claimed. Completion should use the audited exception for that incompatible
fan-out, citing this successful task-locked execution of the complete selected
tier, rather than launch another broad run or remove registered checks.

The original authenticated signed-wire, negative-signature, account-state,
collision, deduplication, transaction rollback, retry and controlled-deadline
coverage remains intact. Live Clerk configuration, deployment, external IFTTT
activation and actual phone delivery are still outside this repair and are not
claimed as verified.
