# Parts ID development preview routing handoff

## Scope and delivery

The obsolete local 8082 / public 3001 exposure was removed using the
schema-validated root configuration replacement. No current workflow, artifact
service, or package startup consumer required that exposure. Its historical
cleanup registration remains untouched. The local 19000 / public 5000 mapping,
including `exposeLocalhost = true`, is preserved. API public 4200 and Canvas
public 80 bindings, artifact manifests, and native transport are unchanged.

Execution admission: local identity `0d194816-911d-4223-81f5-98bbdfc98f51`,
sealed revision 2, bound tier `standard`. Revision 1 admitted routing changes;
revision 2 admits the user's additional dependency-blocker repair. Admission
checks passed before the respective changes.

## Recurrence coverage

| Requirement | Delivered assertion | Observed execution |
| --- | --- | --- |
| R1: obsolete preview destination | `scripts/dev-port-contract.mjs` rejects local 8082 or public 3001 exposure; `scripts/test/replit-config-contract.test.mjs` recreates the original mapping only in isolated input and requires its rejection | Passed in final standard run |
| R2: exposure and metadata drift | The shared contract requires exactly one local 19000 / public 5000 exposure; compares Expo artifact identity, root path, router, service, readiness path, command and environment with workflow settings; preserves localhost transport. Fixtures cover missing, misdirected, duplicate and contradictory exposure/metadata | Passed in final standard run |
| Existing API/Canvas and unrelated configuration protections | Exact port-list contract retains every unrelated mapping; existing service-port, startup and parity assertions remain in place | Passed in final standard run |
| R3: incompatible installed lint dependency | Existing `parts-id-dependency-contract` resolves the actual Expo Hooks graph, imports its Zod 4 formatter, formats a real validation error and loads the plugin | Passed after frozen-lockfile installation |

The existing `replit-config-contract`, `port-authority-contract` and `port-guard`
steps remain in the assigned tier; no workload or tier membership was changed.

## Validation result

Initial registered `test-standard` run
exited 1 at `parts-id-dependency-contract`.
`eslint-plugin-react-hooks` could not import `zod-validation-error/v4`
(`ERR_PACKAGE_PATH_NOT_EXPORTED`). No baseline was ignored. The
documented focused admission route supports API tests, not this dependency check.

After explicit user authorization and admission amendment, `pnpm install
--frozen-lockfile` repaired stale installed links. The committed consumer-scoped
override and lockfile already selected the compatible version; neither required
changes. The amended standard run passed `parts-id-dependency-contract`, then
caught a routing-fixture error: the generic `name = "expo"` replacement changed
the integrated skill rather than the service. The fixture now targets the service
name next to `paths`. No product guard was weakened.

**Final assigned-tier result: PASS.** Completion validation of the corrected
fixture passed all 56 standard steps, including configuration, port authority,
port guard, typecheck, lint and tests. No baseline was ignored.

Evidence:

- Validation run: `sTSAP2QPKUUZR_nR-nl83`.
- Full tier log: `validation-runs/3a24e68f-500b-4234-ab28-dfa34d30e925.log`.
- Routing checks and subsequent workload steps were skipped by fail-fast.
- Amended run: `do8rs3T3zTeBnrwf5WlOZ`; full log:
  `validation-runs/c7980724-a783-479f-8148-57291ceab1e9.log`.
- Final completion run: `EDJyvRAC2BcxXPvw4dO9q`; standard terminal evidence:
  `validation-runs/d6ef24e1-885b-400c-9faf-5a5bee66da71.log`.
- The completion system also dispatched fast, standard-plus and heavy.
  Each exited 2 before workload execution with `ADMISSION BLOCKED: Pending
  completion context is bound to another tier`. Those expected denials made
  the platform's aggregate status FAILED despite the required standard PASS.
  They are not product failures and must not be repaired by widening the tier.
- Completion code review passed. No separate reviewer task was requested.

## Finite public-route observations

On 2026-11-04, after starting only the managed Parts ID Expo workflow:

- `https://<current REPLIT_DEV_DOMAIN>:5000/` returned HTTP 200, HTML media
  type, and the Parts ID title. Its referenced `expo-router/entry.bundle`
  returned HTTP 200 and JavaScript media type with Expo router content.
- `https://<current REPLIT_EXPO_DEV_DOMAIN>/` also returned Parts ID HTML and
  its referenced JavaScript successfully.
- Checks disabled redirects, bounded request times and response sizes, and
  rejected the proxy retry page and its reload timer.
- A supported app-preview browser capture resolved to the Expo domain, not
  public port 3001, but its brief capture was blank. The browser reported no
  exception; visible launch completion is **unverified**, not passed.

API and Canvas workflows were not started or restarted. Their configuration
ownership is preserved, but live endpoint behavior was not exercised.
Saved device links and the host's private link-selection implementation remain
outside application control. No production changes were made.

## Limits and completion reconciliation

Required standard validation passed. Visible browser launch remains unverified;
public route and JavaScript delivery passed. Record native completion using the
existing assigned-tier result rather than dispatching another broad run or
changing admission policy to satisfy the platform's all-tier aggregate.
No new follow-ups were proposed: existing metadata inventory and browser startup
tasks already cover the relevant separate work.
