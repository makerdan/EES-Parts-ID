# Current static-validation boundary audit

## Audit scope and identity

- Audited source revision: `a4d0ebeaaebaa406cf61d6dd59fa80f35ec1105a`.
  Inspection date: 2026-11-04. Findings refer to that tree, not a deployment.
- Mode: canonical `.agents/skills/bug-audit/SKILL.md`, proposed-task-tree.
  **Only this report is delivered. No checker, configuration, test, application,
  database, dependency, external policy or release state is repaired.**
- Approved scope: local TypeScript/project-reference, lint/dead-code,
  mock-factory, environment/privacy, configuration, database-mode, bundle-domain,
  browser-dependency and public-repository boundary validation.
- Excluded: application-feature audit, codegen/cache ownership, remote CI mapping,
  dependency upgrades/advisory certification, production access, history
  remediation, deployment and independent verification.
- Local execution admission: `658af046-3981-4a62-bc62-8185bb80929a`, revision 1,
  bound to `fast`; provisioned from the assigned complete draft using retry key
  `2212`. The supported admission check passed both guards before report edits.
  This is local seal/binding evidence, not independent native authorization.
- Adopted contract pins, read from `docs/validation/admission-contracts.json`:
  Failure Gate `018a28086598ffbbb150b60e3d79462a286300e64018a5e9cec20b5a6b293687`;
  Regression Guard `0ed7f26f05283b0a20f74e2e5688dd34881c164da30eb0e42ba93cd5de4700e4`.
  The baseline catalog was readable version 1 with zero records. Historical
  reports are not baseline-ignore authority.

## Proposed task tree — primary outcome

These are proposals, not implemented fixes. Every finding below is **verified
by deterministic source-level trace**, not runtime reproduction. Medium severity
reflects conditional false validation, not an observed production leak or outage.
Nodes are independent; no implementation dependency is implied.

- **T-001 — [IMPLEMENTATION] Catch class-identity omissions through public package barrels**
  - **Finding ID/status:** STATIC-F-001 — verified.
  - **Bug Audit category / severity:** Type safety — Medium.
  - **Evidence:** [`check-mock-factories.ts:97-118`](../../scripts/src/check-mock-factories.ts#L97)
    resolves the public `@workspace/api-client-react` target to its source
    index. [`:130-172`](../../scripts/src/check-mock-factories.ts#L130)
    collects local class declarations and local named exports but never follows
    `export *` or an export declaration's module specifier.
    [`api-client-react/src/index.ts:1`](../../lib/api-client-react/src/index.ts#L1)
    re-exports `custom-fetch`, whose source exports `TimeoutError`, `ApiError`
    and `ResponseParseError`.
    [`deleteButtonAdminGate.test.tsx:30-35`](../../artifacts/parts-id/__tests__/deleteButtonAdminGate.test.tsx#L30)
    is an actual scanned factory mocking that public barrel without
    `requireActual`. `scanFile` skips it at
    [`:274-275`](../../scripts/src/check-mock-factories.ts#L274)
    because the barrel's detected class set is empty.
  - **Invariant / failure scenario:** The check's declared purpose at
    `:5-12` is to reject factories replacing class-exporting real modules
    without preserving class identity. A public barrel is already a reachable
    input; adding an error-path assertion to a consuming test can encounter an
    omitted error class while this guard continues to pass.
  - **Existing guard / uncertainty:** `validation-parsers.test.ts` asserts
    direct class detection in `custom-fetch` and a subpath violation, not
    re-export traversal. This proves a scanner false negative; it does **not**
    establish that the cited application test currently executes an erroneous
    `instanceof` branch. Whether each partial factory needs remediation requires
    the future implementation's consumer trace.
  - **Acceptance criteria:** Recognize classes exported through real barrels,
    with cycle-safe traversal, named aliases and negative non-class controls.
    Preserve intentional third-party exclusions. Diagnose newly detected
    identity-sensitive mocks rather than blindly replacing every mock.
    Add regression assertions for direct, single-hop, multi-hop and cyclic
    re-exports at the scanner boundary.
  - **Verification method:** Under a newly admitted repair plan, run
    `scripts/test/validation-parsers.test.ts` via its registered
    `validation-parser-tests` step and `lint-mocks`; a barrel exposing a class
    with an incomplete factory must produce a violation, while a non-class
    barrel and a correctly preserving factory do not. Select and seal an
    adequate tier before execution.
  - **Existing-task check:** Current-task searches found no live equivalent.
    Historical re-export suggestions are not proof of implementation. Published
    reviewable draft: **#2225 (Catch mocked error class omissions)**; no
    implementation admission or authorization is claimed.

- **T-002 — [IMPLEMENTATION] Prevent environment documentation checks from silently missing dynamic reads**
  - **Finding ID/status:** STATIC-F-002 — verified.
  - **Bug Audit category / severity:** Error handling — Medium.
  - **Evidence:** [`check-env-vars.ts:156-167`](../../scripts/src/check-env-vars.ts#L156)
    uses a literal-access regex requiring a closing bracket immediately after
    a quoted name, plus a dynamic-access regex which explicitly excludes a
    quote as the first character of an expression. Consequently a valid
    in-scope expression such as `process.env["KEY_" + suffix]` matches neither.
    `collectCodeVars` and `collectDynamicEnvAccesses` at `:175-203` inspect only
    those regex matches; `checkEnvVars` at `:239-255` has no second parser.
    The `:160-164` policy expressly says **every dynamic access** is reported.
  - **Invariant / failure scenario:** A server-only source file using a
    quoted-prefix computed environment key silently escapes both documentation
    reconciliation and the dynamic-access error. Conversely, comments/string
    examples containing `process.env[...]` can be treated as executable reads
    because both collectors search raw source text. This can incorrectly block
    validation or encourage documenting non-runtime names.
  - **Existing guard / uncertainty:** The
    [`static-validation-boundaries.test.mjs:47-65`](../../scripts/test/static-validation-boundaries.test.mjs#L47)
    fixture checks `process.env[providerKey]`, not a quoted-prefix expression
    or inert comment/string. Actual server roots are reachable through
    `collectServerSourceRoots`; no current production use of the bypass is
    asserted. This is a deterministic checker counterexample, not evidence of
    a missing live credential.
  - **Acceptance criteria:** Parse supported executable JS/TS access syntax or
    reject unsupported dynamic syntax explicitly; handle quoted-prefix
    expressions, multiline access and optional chaining deliberately. Do not
    report comments or strings as live reads. Preserve fail-closed missing-root
    and malformed-manifest behavior. Keep diagnostics value-free rather than
    logging arbitrary computed-expression source.
  - **Verification method:** Add isolated scanner fixtures asserting the
    quoted-prefix dynamic access is rejected and inert examples are ignored.
    Run them in the registered `static-validation-boundaries` workload and the
    actual `env-check` under an admitted repair plan, with only synthetic inputs.
  - **Existing-task check:** No live matching environment-parser repair was
    returned by focused searches. The previously merged dynamic-read task
    covers bare identifiers, not this path. Published reviewable draft:
    **#2226 (Catch missed environment reads)**; not execution-admitted.

- **T-003 — [IMPLEMENTATION] Reject browser evidence that has no usable source list**
  - **Finding ID/status:** STATIC-F-003 — verified.
  - **Bug Audit category / severity:** Security — Medium.
  - **Evidence:** [`check-browser-bundle.mjs:32-63`](../../artifacts/parts-id/scripts/check-browser-bundle.mjs#L32)
    requires at least one `.map` file but only JSON-parses its content.
    `for (const source of map.sources ?? [])` at `:48` converts an absent or
    null source list into an empty successful scan. A file containing `{}` or
    `{"sources":null}` therefore yields an empty forbidden-source map.
    `runPartsIdBrowserBundleCheck` at `:120-146` interprets that as a passed
    emitted-browser dependency check after a zero-status export.
  - **Invariant / failure scenario:** The guard claims to resolve and inspect
    the real emitted client graph. A producer/schema change returning
    parseable but source-less maps gives no module evidence, yet reports the
    same clean result as a complete clean graph. This weakens the second
    boundary intended to detect resolver-only leaks beyond declared manifests.
  - **Existing guard / uncertainty:** The
    [`browser-bundle-dependency-contract.test.mjs`](../../scripts/test/browser-bundle-dependency-contract.test.mjs)
    checks forbidden workspace paths, SQLite/WASM, missing maps and invalid
    JSON; all synthetic valid maps have a `sources` array. Missing fields,
    empty lists and indexed-map sections are not asserted. No current Expo
    export is claimed to emit this malformed shape. The manifest graph and
    client import restrictions still provide separate protection.
  - **Acceptance criteria:** Validate the supported map schema and require
    usable source evidence. Reject absent/null/empty or wrongly typed lists
    when they cannot prove coverage. Support indexed maps explicitly or reject
    them clearly. Include negative fixtures, not just corrupt-JSON controls;
    preserve real fresh export and forbidden-source detection.
  - **Verification method:** Under an admitted repair plan, exercise
    `findForbiddenBundleSources` with missing/null/empty lists and indexed maps,
    assert failure or complete recursive inspection, then run registered
    `browser-bundle-contract` and the real `browser-bundle-dependency-contract`.
    No live server-only module needs to be introduced.
  - **Existing-task check:** #2033 (Tier 3: Reduce the first browser bundle check
    wait without reusing stale output) is a timing proposal, not this schema
    failure. Do not combine it with or duplicate that optimization. Published
    reviewable draft: **#2227 (Reject incomplete browser safety evidence)**;
    not execution-admitted.

- **T-004 — [IMPLEMENTATION] Make the light-mode guard inspect all declared UI source files**
  - **Finding ID/status:** STATIC-F-004 — verified.
  - **Bug Audit category / severity:** Error handling — Low.
  - **Evidence:** [`check-light-mode-config.sh:58-76`](../../scripts/check-light-mode-config.sh#L58)
    intends to examine `.ts` and `.tsx`, but its `find` expression is
    `-name "*.ts" -o -name "*.tsx" -print0`.
    `find` precedence makes that `.ts OR (.tsx AND print0)`; `.ts` matches
    never execute `print0`, so the loop receives only `.tsx` paths.
    The script's `:15-20` invariant explicitly includes UI component/screen
    files outside hooks.
  - **Invariant / failure scenario:** A `.ts` component helper or route under
    either declared UI root imports and uses React Native's `useColorScheme`.
    The new call can bypass the explicit in-app theme preference, and this
    registered guard does not inspect it.
  - **Existing guard / uncertainty:** The current default really is
    `themeMode: "light"` in
    [`AppContext.tsx:89`](../../artifacts/parts-id/contexts/AppContext.tsx#L89).
    No present user-visible theme failure is claimed. The raw whole-file grep
    can also match a harmless string plus an unrelated React Native import;
    its default-settings grep is not scoped to the default object. Those are
    additional source-level limits, not claims of a current incorrect default.
    No dedicated file-discovery assertion was found in the inspected tests.
  - **Acceptance criteria:** Inspect both extensions deliberately; retain the
    test/hook exclusions and add synthetic `.ts` and `.tsx` negative controls.
    Scope default/import assertions to executable declarations so harmless
    text cannot substitute for the real setting.
  - **Verification method:** An isolated fixture UI tree with a prohibited
    import in each extension must fail; actual light defaults and permitted
    hooks/tests must pass. Run the registered `light-mode-config` step under an
    admitted repair plan with its new regression contract included.
  - **Existing-task check:** Focused searches returned no live equivalent;
    earlier light-mode proposals are not current delivery evidence. This
    lower-impact node remains report-only if only three native suggestions
    are published.

- **T-005 — [INVESTIGATION] Resolve the webhook fixture rejection through its existing owner**
  - **Finding ID/status:** STATIC-F-005 — unverified root cause; the failed
    validation outcome itself was observed.
  - **Bug Audit category / severity:** Security — Medium, provisional.
  - **Evidence:** The single selected fast run stopped at
    `public-repository-boundary`, identifying a credential-shaped assignment in
    [`newUserWebhook.test.ts:201`](../../artifacts/api-server/src/__tests__/newUserWebhook.test.ts#L201).
    Redacted inspection shows an environment signing-secret assignment in a
    known-answer test; comments at `:195-196` describe public synthetic fixture
    data. The scanner's literal-assignment rule at
    [`public-repository-boundary.test.mjs:633-650`](../../scripts/test/public-repository-boundary.test.mjs#L633)
    does not distinguish this use from a secret accidentally embedded in source.
    Neither the value nor the signature was copied into this report.
  - **Failure scenario / uncertainty:** Fast validation cannot reach the
    subsequent static checks. The fixture comment and existing task description
    are evidence of intended provenance, not independent proof that the value is
    public/non-sensitive. No real exposure or scanner bug is confirmed; the
    rejection may be correct enforcement of the synthetic-value policy.
  - **Acceptance criteria:** Existing #2202 (Accept authentic new-user signup
    alerts), which explicitly owns this signed-wire fixture, resolves provenance
    safely and preserves the known-answer signature assertion and scanner
    protections. Determine whether the fixture representation or a narrowly
    reviewed scanner contract needs repair; do not introduce blanket test
    exclusions or silently baseline-ignore the failure.
  - **Verification method:** The existing owner records redacted provenance
    and exercises the boundary with the approved fixture plus a deliberately
    unsafe synthetic control under its own admitted workload. A subsequent
    authorized completion run must reach later steps. No second run or repair
    is authorized by this report.
  - **Existing-task link:** #2202 is active and owns
    `artifacts/api-server/src/__tests__/newUserWebhook.test.ts`; #2173 is its
    parent feature. No duplicate implementation or investigation task is created.

## Current check and package boundary map

Membership comes from
[`scripts/validation-steps.mjs:197-297`](../../scripts/validation-steps.mjs#L197),
not the historical reports. `fast` has 44 steps; larger tiers inherit FAST.
The registered command inventory returned `test-fast` → `pnpm run test-fast`,
`test-standard` → `pnpm run test-standard:observed`, plus standard-plus/heavy.
No remote-workflow activation or required-check claim is made.

### Package inputs and intentional exclusions

Read-only `buildGraph(process.cwd())` discovery against the current literal and
single-segment workspace globs returned **13 packages**: three artifacts, nine
libraries, and `scripts`. Both `lib/integrations/*` and the mobile `modules/*`
pattern are configured but currently add no further package manifests.

| Package/project inputs | Actual inclusion and exclusions |
| --- | --- |
| API Server | Fast package `typecheck` runs main, test and description-expansion test projects. Main project excludes test sources; the separate test projects provide their own declared subsets, not an inferred blanket guarantee. ESLint + Knip runs in fast lint. |
| Parts ID | Fast recursive package `typecheck` includes TS/TSX and Expo declarations; package ESLint + dead-exports runs in fast lint. Browser guard and bundle-domain guard are separate steps. Native compiler/runtime behavior is not certified by a web bundle. |
| Canvas | Fast package typecheck, ESLint and dead-exports. Explicitly excluded **only** from production-client dependency/bundle roots by package name and design kind; this is intentional development-only policy, not general validation omission. Vitest tests are not Jest mock-scanner inputs. |
| `db`, `api-client-react`, `api-zod`, `api-spec`, `zone-validation`, `integrations-gemini-ai`, `integrations-openai-ai-server`, `integrations-openai-ai-react`, `integrations-poe-server` | All nine are root TS references. `api-spec` also has its explicit fast `api-spec-typecheck` step. Root `lint:libs` runs ESLint over `lib/` and the workspace dead-code dispatcher. Each has inline Knip policy. Generated client/Zod inputs remain deliberate ESLint/Knip exclusions where declared; codegen drift is outside this audit. |
| `scripts` | Fast package typecheck covers `src`; it does not typecheck every `.mjs`, shell file or `test/*.ts`. Parser fixtures execute via `test:parsers`. Dead-code policy explicitly excludes command-entrypoint tooling with documented covered-path classes; the policy is validated, not a claim that each excluded file executes in fast. |

[`check-dead-exports.mjs`](../../scripts/check-dead-exports.mjs) discovers
workspace package directories, rejects missing per-package policy, supports an
explicit scripts exclusion, attributes Knip output and propagates nonzero status.
Its glob parser differs from the dependency graph's parser: it handles `**`,
segment wildcards and ordered `!` exclusions; the graph only implements literal
segments and `*`, rejects `**`, and has no explicit `!` exclusion semantics.
**Current configured globs fit both implementations.** This is a supported-format
and future-discovery limit, not verified current package omission. Neither
dispatcher is a general YAML parser; inline comments/flow-style package lists
must not be assumed supported merely because pnpm accepts them.

[`lib/.eslintrc.cjs`](../../lib/.eslintrc.cjs) deliberately excludes generated
trees, `__tests__`, `__mocks__`, dist and dependencies. Tests may still be
typechecked/executed elsewhere; lint exclusion does not imply every excluded
source is unchecked, nor that it is fully covered.

### Checker inputs, defaults and detecting assertions

| Boundary | Inputs, registration and current guard evidence |
| --- | --- |
| TS references / JSONC | Fast `tsconfig-check`: recursively walks `lib`, skipping node_modules/dist/coverage/.git; root references or explicit opt-out account for discovered tsconfigs. TypeScript JSONC parsing safely preserves URLs and rejects malformed root JSONC. Missing root/lib throws. It is not a package-manifest completeness/schema validator: a package with no tsconfig is not discovered, and opt-outs are raw-text markers. Parser fixtures assert URL preservation and malformed input; static-boundary fixtures assert nested unreferenced-project detection. Root `tsc --build` remains separate evidence of compilation. |
| Mock factories | Fast `lint-mocks` and `validation-parser-tests`: fixed API/Parts ID test roots plus `lib`; `.test.ts(x)` only. AST call parsing avoids historical comment/string false positives. Workspace resolution uses a fixed nine-name source map, not workspace discovery; third-party/unresolved targets and read failures are skipped. Aliases like `@/` are not resolved. Any `jest.requireActual` call in a factory suppresses checking without validating its target or returned exports. This is a limited heuristic, not proof of identity preservation. STATIC-F-001 demonstrates a concrete public-barrel false negative. |
| Environment documentation | **Standard only** `env-check`: API `src`, recursively discovered `serverOnly: true` libraries' `src`, and the privacy checker if present. TS/TSX/JS/JSX/MJS/CJS extensions; node_modules/dist excluded. Missing declared roots and malformed manifests fail. `.env.example` is read, not live secret values. Static names are reconciled; undocumented and dynamic access fail, obsolete names warn. Expo-public/platform/contract-only exceptions are explicit. Server artifacts other than the fixed API root would require reviewed coverage. STATIC-F-002 covers raw-regex gaps. |
| Privacy configuration | **Standard only** `privacy-check` and `privacy-check-contract`. Local check intentionally exits zero after presence-only messages. NODE_ENV=production or deployment marker activates mandatory nonblank CORS; no privacy key produces a warning, with unique reporting disabled. This is not a secret scanner, CORS-origin semantic validator or production probe. Production fixture tests assert absent-CORS failure, key fallback and no synthetic secret echo. They are inspected, not executed by fast. |
| Runtime database modes | `lib/db/src/runtimeDataBoundary.ts` has no DB import, requires explicit development/test/production, rejects application-mode mismatch, requires test target for tests, forbids production seeds/schema sync. `lib/db/src/index.ts:15` checks before pool use; API `src/index.ts:41-50` validates before dynamic DB/app imports. Standard `production-database-target` explicitly sets production modes and runs the import-free assertion; it proves the mode contract, **not** target URL identity, connectivity or production configuration. No production access was performed. |
| Client reachability | Fast lint first runs `check-db-reachability.mjs`. Current client is Parts ID; API is server kind and Canvas is explicitly development-only. DB baseline plus four `serverOnly` libraries form forbidden targets. Dependencies/devDependencies/peerDependencies and workspace/link/file edges are traversed. Missing DB/no clients/unknown artifact kinds fail. Optional dependencies, source imports and third-party resolution are not a complete manifest graph; actual emitted-bundle inspection is the complementary layer, not redundant proof. Self-tests exist for roots/flags/deep chains, but the fast command does not use `--self-test`. |
| Browser bundles | Fast `browser-bundle-dependency-contract` dispatches every mobile/web artifact's required check script; failed or unlaunchable child fails the aggregate. Parts ID performs a fresh temporary Expo web export, checks map sources for forbidden workspace directories and native SQLite/WASM, then removes temporary output. `browser-bundle-contract` asserts real inventory, synthetic mobile/web dispatch, missing scripts/maps, corrupt JSON, clean/forbidden sources and failed-child propagation. STATIC-F-003 is the parseable-schema gap. A web smoke pass is not native platform startup coverage. |
| Bundle domains | Fast `bundle-domain-check` invokes Parts ID's standalone check over `static-build/web`, or explicit scan-root override. Missing root/no JS/empty JS fails. Every `.js` is checked for literal `*.replit.dev`; optional expected-domain inclusion is checked only if provided. This is intentionally not a rebuild/freshness proof, full URL semantic validator, source-map scan or all-artifact policy. The fresh browser export above is a different temporary tree. |
| Configuration | Fast gate/replit-config contracts parse tracked TOML, compare module/workflow/port/post-merge structure and negative fixtures. This does not inspect an inaccessible active-platform configuration or authenticate remote policy. `light-mode-config` checks app JSON, source default and UI import patterns; STATIC-F-004 identifies its file-discovery gap. Port resource/lifecycle execution is owned by the separate runtime audit. |
| Public repository / secret-shaped data | Fast `public-repository-boundary` executes its self-tests, then scans existing tracked paths/content, approved public CSV shape, completeness/history and redacted categories. It is heuristic, not comprehensive credential detection or publish certification. Details below. |

## Public-source and release boundary

Current [`public-repository-boundary.test.mjs`](../../scripts/test/public-repository-boundary.test.mjs)
does **not** retain the older report's scanner-source bypass, generic generated
bundle exemption or matched-value diagnostics:

- `scanPaths` at `:1640-1649` checks path, approved public-data schema and content
  for each supplied path. Source scanning does not special-case the scanner.
  Negative-control strings are assembled from synthetic fragments.
- `contentFindingRecords` at `:605-670` emits kind/path only. Known key formats,
  generic assignments, connection credential shapes and non-synthetic emails
  are heuristics with explicit synthetic/public-publishable exceptions.
  Package metadata omits the email heuristic to avoid package-name false
  positives, but not all credential rules. NUL-containing binary inputs skip
  text inspection; this is not a binary secret scanner.
- `publicDataFindings` at `:554-603` allowlists files and CSV columns, then
  validates row field types. No public layout/database contents were dumped by
  this audit.
- `historyCompleteness` at `:760-810` checks shallow state, head/ref classes,
  required refs/commit, replace refs and partial-clone promises.
  `historyObjects` at `:812-894` checks enumeration/metadata completeness and
  count bounds. `scanHistoryContents` at `:1001-1057` enforces content budgets
  and checks batch consistency; over-budget/truncated evidence cannot claim a
  complete content scan.
- Self-tests include shallow/complete disposable repositories, per-ref-class
  history evidence, failure/size/missing-metadata controls, redaction, generated
  inputs and release/synchronization fixtures. Presence of those assertions is
  not an observed execution result until the tier reaches the step.
- **Important intentional distinction:** local main `:2155-2195` rejects
  tracked violations and incomplete scans, but reports historical category/
  protected-content counts without making those counts fail ordinary fast
  validation. A local pass is therefore **not historical clearance**.
  Dedicated release/synchronization checks and current complete public-ref
  evidence are required for that separate claim.
- No remote ref inventory, public visibility, retained provider history,
  protection settings, current release record or production secret state was
  independently inspected. No historical paths, blob values or live credentials
  are printed in this report. No safe-to-publish certification is offered.

The older reports in `docs/bug-audit-static-validation-tooling.md`,
`docs/bug-audit-runtime-domain-guards.md` and
`docs/bug-audit-public-release-validation.md` were used as leads only. Current
source disconfirms the old missing API-spec typecheck, shallow lib traversal,
JSONC stripping, workspace-subpath resolver omission, dead-code package omission
and privacy-checker env-root omission. Do not reopen those as new findings.

## Checks actually performed and limits

- Read-only source/control-flow inspection of all boundaries above, owning
  fixture assertions, manifests, current registered membership and supported
  admission routes. Read-only package graph inventory returned 13 packages.
- Local provisioning and `task-admission check` passed; no baseline exceptions,
  fabricated IDs, tier escalation, repair, new tests or scanner replacement.
- Completion validation: **FAILED**. The one selected registered command,
  `test-fast` (`pnpm run test-fast`), ran under the sealed task context at
  revision 1, solo with no queue wait. Run ID:
  `xvor6EddzIsFTZdWuXUpx`; duration 51.5 seconds; exit 1.
  The tier's terminal report records **22 passed, 1 failed, 21 skipped** out of
  44. Failure: `public-repository-boundary` on the tracked webhook fixture
  assignment described in STATIC-F-005. The scanner's self-tests returned
  before this tracked-tree assertion; real-checkout history/ref fetching and
  content scanning were **not reached**.
- Retrievable terminal evidence:
  `.local/state/workflow-logs/xvor6EddzIsFTZdWuXUpx/validation.shell.exec.0`.
  It is environment-local evidence, not a newly committed log artifact. The
  report preserves the command, task context, counts and failure boundary if
  that local log is later unavailable.
- The subsequent dependency/dead-code/config contracts, compilation, lint,
  browser export/contracts, mock/parser/reference/static-boundary checks,
  port checks, bundle-domain and light-mode steps were **not run** because
  the tier fails fast. In particular, inspected parser/static-boundary assertions
  are not reported as passing tests. Findings STATIC-F-001–004 remain
  source-verified, not runtime reproductions.
- No baseline exception applies; the empty baseline catalog remains unchanged.
  The failure was not ignored, retried or represented as pre-existing provenance.
  No second broad tier was run. Report inspection is delivered; completion
  validation is failed, not PASS.
- This report was a new untracked document when the workload ran; its final
  result annotations and native-draft links were added afterward. Consequently
  the failed run does not establish a tracked-content scan of this report.
  No source/configuration/test changes occurred between inspection and the run.
  Final whitespace and documentation-only change checks are separate from the
  failed tier, not substitutes for it.
- Three follow-up drafts passed both read-only declaration guards before the
  one publication call. An initial draft check rejected a missing required
  `Do not escalate` field; that field was corrected before publication. No
  follow-up ID, seal or tier binding was minted by these structural checks.
- Skipped: standard-only environment/privacy/production-mode checks, application
  tests, advisory/network security scans, production DB or API probes, native
  builds, remote CI mapping, public release/history certification. Their
  absence is a coverage limit, not a pass.
- Applicable Bug Audit passes: type safety, error handling, security,
  dead/unreachable validation coverage, configuration/data-boundary integrity,
  and bounded scanner processing. React lifecycle/payment/auth journeys and
  application performance were gated out. No dependency advisory finding is
  inferred from package version strings.

## Regression Guard requirement-to-delivery handoff

Scope is verification-only and the sealed declaration is self-satisfying.
No new runtime change or regression test is delivered; independent verification
was not selected.

| Label | Planned verification / actual assertion inspected | Delivery and gap |
| --- | --- | --- |
| R1 | `static-validation-boundaries.test.mjs:23-26,57-66`: nested unreferenced tsconfig, undocumented JS env name, MJS inclusion and dynamic identifier access | Inspected only; skipped after fail-fast. Quoted-prefix and inert-text cases remain uncovered as STATIC-F-002. |
| R2 | `public-repository-boundary.test.mjs` self-tests and tracked/history entry points: reject unsafe tracked content, incomplete history and malformed metadata; redact synthetic matched values | Self-tests returned, then tracked-tree assertion failed on STATIC-F-005. Real-checkout history was not reached. No new release evidence or history remediation delivered. |
| R3 | Required report-only delivery | This document is the sole tracked change. Historical reports retained. All four verified findings have category/status/severity, current source path, reachable input, invariant, guards, uncertainty, acceptance and verification in the tree. |

Follow-up implementation requires its own ordinary authorization, complete
unadmitted draft, local admission and adequate bound workload. This audit does
not authorize any fix.
