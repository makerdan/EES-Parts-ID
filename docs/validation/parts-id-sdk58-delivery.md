# Parts ID SDK 58 delivery evidence

## Revision and scope

- Task 2199, admitted local identity `f5eb6c1c-a528-4266-8ca1-2d946f59994a`,
  sealed plan revision 5, bound tier **standard** (Clerk client approval,
  approved port-assertion correction/retry, and owned compiler-boundary repair).
- Implementation baseline: `5efdfa16`; dependency checkpoint: `2e8ad341`;
  implementation checkpoints: `9385d1b9`, `0fe5c300`. Later compiler-boundary and
  port-contract refinements are the tested working tree, not the baseline checkout.
- Tested source fingerprint:
  `99a9dcac0a2e0dec86d7e436ce3d8be917bb5a6a7ad327cac9afc22e0973d6e1`.
  This hashes sorted changed paths against `5efdfa16`, each followed by NUL,
  the file's SHA-256 (or `DELETED`) and LF, excluding `docs/**`, `.agents/**`
  and `replit.md`. The final documentation/memory update does not change it.
- Selected stable target: **Expo 58.0.23**, rechecked from the registry during
  execution on 2026-11-04 UTC. No SDK 59 or prerelease packages were selected.
- User approved the necessary Clerk Expo client upgrade to **4.15.0** because
  its Expo peer range includes SDK 58 (`>=54 <59`); the previous client did not.
  No provider replacement, server auth, schema, notification implementation,
  paid build, native project regeneration, or production publication occurred.

## Official compatibility sources

- [SDK 55](https://expo.dev/changelog/sdk-55), [56](https://expo.dev/changelog/sdk-56),
  [57](https://expo.dev/changelog/sdk-57), [58](https://expo.dev/changelog/sdk-58).
- [SDK 58 requirements](https://docs.expo.dev/versions/v58.0.0/):
  React Native 0.88, React 19.3, Node >=22.13, **iOS >=16.4**, Xcode >=26.4
  for local native builds. Xcode is not installed or needed for the bundle checks.
- [Router 57 to 58 migration](https://docs.expo.dev/router/migrate/sdk-57-to-58/).
- Native pins come from the installed `expo@58.0.23/bundledNativeModules.json`,
  not inferred independent majors.
- [Clerk versioning](https://clerk.com/docs/guides/development/upgrading/versioning):
  the new Expo client supports the existing backend API boundary. Existing
  signal-based login/signup, token cache and approval routing APIs are retained.

## Requirement-to-delivery map

### R1 — Supported dependency graph

Delivered: `artifacts/parts-id/package.json`, workspace React/DOM/type catalogs,
`pnpm-lock.yaml`, `scripts/test/parts-id-dependency-contract.test.mjs`.
The contract checks the official installed native matrix, stable SDK 58,
shared React, the CLI and Clerk peer ranges. Negative controls reject SDK 54,
RN 0.81.5 and Worklets 0.5.1.

Observed:

- `pnpm install --frozen-lockfile`: passed.
- `CI=1 pnpm --filter @workspace/parts-id exec expo install --check`:
  **Dependencies are up to date**, including Jest 30 and TypeScript 6.
- `CI=1 pnpm dlx expo-doctor@latest` from Parts ID: **20/20 passed** after
  moving the removed splash config field to the supported splash-screen plugin.
- Existing dependency security overrides and the image-size patch remain.
  Exact package/version exceptions to the 24-hour release age policy admit the
  selected same-day Expo/Clerk releases without disabling the global age policy.

### R2 — Startup, auth, camera and navigation

Delivered: removal of obsolete ambient replacement declarations, an upstream
API compile contract in `types/sdk58-api-contract.tsx`, upstream ref types,
current appearance/status-bar/style APIs, legacy filesystem photo reading,
and Router `usePreventRemove` for dirty edits and active PDF uploads.

Observed:

- Parts ID typecheck (including shared library build): passed.
- Focused existing package test command: **7 suites / 61 tests passed**:
  `authGate`, `measurePartScreenCameraPermission`, `editItemUnsavedChangesGuard`,
  `catalogPdfUploadBeforeUnload`, `shelfCatalogEntryPhotoRetry`,
  `verifyWebBundleContentHashes`, `searchEditKeywordFlow`.
- iOS production JavaScript export: passed.
- Actual running Metro iOS **development** manifest reports
  `runtimeVersion=exposdk:58.0.0`; its launch JavaScript request returned
  HTTP 200, 19,807,388 bytes. This is bundle evidence only.
- Web browser pass: login and signup render after a short cold-load blank
  interval; malformed login displays “Identifier is invalid.”
- Signup submission encountered a third-party human-verification challenge;
  its script reported a TrustedHTML/CSP error and the spinner remained. No
  account was created or challenge bypassed. Successful signup is **unverified**,
  not passed. A signup-stall regression task already exists; no duplicate is
  implied by this observation.
- No authenticated browser fixture was available; browser approval routing,
  discard/keep and upload-leave flows remain **unverified in a real browser**.
  Their detecting automated tests passed as listed above.

### R3 — Web and shared workspace

Delivered: explicit `web.output=single` to preserve SPA hosting, supported
Router type generation, TypeScript 6 explicit global types, and SDK 58 Metro
chunk metadata reference rewriting. No old native SQLite/WASM implementation
is imported by the web storage boundary.

Observed:

- Production browser export plus source-map dependency scan: passed; no
  server-only workspace dependency or native SQLite/WASM leakage.
- Separate production browser export without maps plus the existing
  `verifyWebBundleContentHashes` guard: passed.
- Serializer tests now assert rewritten `metadata.requires` and nested
  `metadata.paths`, preserving async metadata and rejecting stale references.
- Parts ID lint and dead-export checks passed (zero errors; four hook warnings).
- The full mobile run exercised 199 suites / 2,478 tests. 2,477 passed and the
  sole failure was an obsolete assertion requiring a literal Worklets plugin in
  Babel config. That assertion now compiles a capturing worklet using the real
  installed preset on iOS/web and checks a disabled-transform negative control.
  The affected suite subsequently passed **15/15 tests**.
- A direct TypeScript 5.9 API development dependency preserves that package's
  unchanged compiler while Parts ID uses SDK 58's TypeScript 6. The dependency
  guard rejects missing or upgraded API pins and checks the installed compiler.
  After this repair, `pnpm run typecheck` passed across all workspace packages.
  Frozen-lockfile installation passed again with the compiler boundary in place.
- The final full mobile run passed **199/199 suites and 2,478/2,478 tests**.
- Shared full standard validation **passed 56/56 steps**; see gate status.

### R4 — Expo Go / development-build boundaries

The installed application has no notification module or live push integration.
No native-only Clerk passkey, biometric or native sign-in package was added.
The existing JS-based login path and optional feature availability are retained.
Native-only opt-in APIs are not enabled by this upgrade. Remote push delivery
requiring a development build is not established by Expo Go compatibility.

No tracked iOS native source exists; the ignored local `ios` output was not
deleted, regenerated or represented as maintained native source.
The SDK 58 preset supplies the Worklets transform, so the redundant explicit
plugin was removed. Existing large-component React Compiler opt-outs remain
the project's supported build/performance policy, not ambient API shims.

## Standard gate status

The initial admitted standard invocation ran with the revision-2 execution
context. It stopped at `dependency-security-contract` before application tests:
the old check demanded that `decode-uri-component` still have a resolution,
even though the SDK upgrade removed the transitive consumer.

The affected check now accepts absence while enforcing the same safe minimum
on every present resolution. A new negative control proves that 0.5.0 is
rejected; 0.5.1 is accepted. The corrected contract passes.

The user approved a standard retry and it ran under revision 3. SDK dependency,
security, dead-code and patch checks passed. The retry stopped at
`replit-config-contract`: the managed Expo workflow added `exposeLocalhost: true`
to the existing `19000 -> 5000` port entry, and the old deep-equality assertion
rejects that additional flag. No port numbers changed.

The user approved the narrow assertion correction and another standard attempt.
Revision 4's corrected port assertion passed, including negative controls for a
changed mapping and unsupported flags. It then exposed TypeScript 6 leakage into
the API's package-local `tsc` through an implicit peer dependency. The API's
compiler is now explicitly retained at its existing TypeScript 5.9; no server
source or TypeScript configuration was changed, and the shared typecheck passes.

The repaired standard attempt under revision 5 **passed**:

```text
node scripts/run-locked-tier.mjs "$TASK_PLAN_FILE"
TASK_LOCAL_ID=f5eb6c1c-a528-4266-8ca1-2d946f59994a
TASK_PLAN_REVISION=5
TASK_PLAN_FILE=.local/tasks/f5eb6c1c-a528-4266-8ca1-2d946f59994a.md

[run-tier] tier standard PASSED (56/56 steps).
queue-wait before start: 0.0s (solo)
tier execution after lock: 408.7s
execution budget after lock: 1800.0s
```

Run reference: background execution `asSorqpF`, exit 0, console log
`/tmp/expo58-standard-compiler-repair.log` (temporary raw output).
The durable result is recorded here against the source fingerprint above:

| Coverage | Terminal result |
| --- | --- |
| Mobile | 199 suites; 2,478 tests passed |
| API | 122 suites; 1,870 tests passed |
| Canvas | 9 suites; 96 tests passed |
| Protected-map authorization | 1 suite; 30 tests passed |
| Shared typecheck, lint, security/patch/dependency/config contracts | Passed |
| Browser export/import-boundary and proxy smoke checks | Passed |
| Remaining standard contracts | Passed; no failed or skipped steps |

No failure was ignored as pre-existing; all three earlier stopped attempts and
their corrections are retained above. No higher tier or second browser-testing
pass was run. The completion pipeline currently registers fast, standard,
standard-plus and heavy commands; its automatic all-tier fan-out is not an
authorized substitute for this admitted single-tier result.

## Real iOS acceptance — unavailable, not passed

No iPhone, iOS simulator, or matching Expo Go binary is accessible in this
environment. The release announcement says App Store rollout may lag the SDK
release; current availability of the installed user's client was not observed.

Reproduce when a device/client is available:

1. Use an iPhone on **iOS 16.4+**. In Expo Go verify that the client supports
   **SDK 58**. If unavailable on that device, do not treat an SDK mismatch as an
   application test pass or downgrade the application to SDK 54.
2. Start the existing Parts ID Expo workflow and open its Expo Go QR/link in
   that matching client. Confirm the manifest targets `exposdk:58.0.0`.
3. Confirm startup has no SDK mismatch, missing native module or Worklets error.
4. Exercise signed-out login and approval routing for approved/pending accounts;
   part search/details; camera permission denial/recovery and photo selection;
   warehouse pan/pinch; restart/offline local storage; supported document and
   spreadsheet import/export with non-production fixtures.
5. On an edited part, attempt to leave, keep editing, then discard. During an
   active PDF upload, attempt to leave and check Stay/Leave behavior. Verify
   saved edits survive a fresh lookup. Do not alter real inventory for a smoke test.
6. Record device OS, Expo Go version, observed steps and failures separately from
   the bundle/check outputs. Push delivery remains a development-build concern.
