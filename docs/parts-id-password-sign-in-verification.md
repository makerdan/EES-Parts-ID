# Parts ID password sign-in verification

## Result

The Parts ID login screen now displays recovery guidance whenever Clerk's
password sign-in resolves without a completed sign-in. It has specific guidance
for `needs_second_factor`, `needs_client_trust`, and `needs_new_password`, and a
safe actionable message for all other incomplete or unknown statuses.

## Evidence

- Installed `@clerk/expo` version: `4.15.0`.
- Its resolved Clerk sign-in contract lists `needs_identifier`,
  `needs_first_factor`, `needs_second_factor`, `needs_client_trust`,
  `needs_new_password`, `needs_protect_check`, and `complete`.
- The Replit-managed Clerk status check reported `managed` and
  `dashboardAccess: authorized`.
- This workspace does not expose the active instance's enabled sign-in factors
  for read-only inspection. No designated disposable test identity was
  available, so no live sign-in attempts were made.

## Regression coverage

`artifacts/parts-id/__tests__/authScreensResilience.test.tsx` uses controlled
Clerk mock statuses to confirm that each known incomplete status and an
unrecognized status shows recovery guidance and does not finalize. It also
checks that `complete` finalizes; the existing end-to-end retry test continues
to confirm that completion navigates, while thrown password and finalization
errors remain visibly covered.

These are mocked/component-test results only; they do not establish which
factors are enabled in the live Clerk instance or verify a live sign-in.

## Manual verification still required

In the Parts ID Clerk dashboard, inspect the active environment's email/password
and multi-factor/device-trust configuration without changing it. If an
incomplete password state is enabled, use only a designated disposable test
identity to confirm the login screen shows the corresponding recovery guidance.
Do not test with an existing user's account.

## Standard-plus validation

`pnpm run test-standard-plus` passed all 62/62 steps. The `test` step, including
Parts ID, passed; `api-server-coverage` and `security-audit` also passed.
`pnpm audit --audit-level=low` also reports no known vulnerabilities.

To clear the 9 advisories found in the preceding run, the workspace now resolves
`cross-spawn` 7.1.2, `glob` 14.0.7, `http-proxy-middleware` 4.2.2,
`minimatch` 11.0.10, `terser` 5.51.4, and `ws` 8.23.1. The dependency security
contract now checks these patched floors and rejects the previous vulnerable
versions.

The focused password sign-in suites passed 21/21. The repaired admin header
fixture suite passed 31/31, and the keyboard-submit plus React Native
mock-contract suites passed 8/8.

## Tested revision and remaining manual check

`pnpm run test-standard-plus` passed all 62/62 steps on the app and dependency
tree now recorded at commit `beaf3b3d958972b465bb267fb3e433a4447ae800`.
Afterward, `scripts/publish-failure-gate.mjs --sync` refreshed the packaged
validation archive, and `scripts/publish-failure-gate.mjs --check` verified its
110 entries.

A standard-plus rerun after that archive refresh did not start: the validation
lock was retained from an earlier failed completion run, and the serial-lock
guard refused to reclaim it because owned-work status was unknown. The recorded
owner and worker processes were absent, but the worker state was left in
`cleaning` with exit code 1. The rerun was stopped without editing or overriding
the lock. The 62/62 result above is the completed task-tier run; the post-refresh
rerun is blocked, not a pass.

No Clerk settings were changed and no live sign-in was attempted. The
workspace's authorized managed-Clerk status did not expose enabled factors;
read-only factor inspection and a designated disposable identity remain
necessary to establish which incomplete states are reachable and verify their
live behavior.
