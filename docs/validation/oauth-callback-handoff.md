# Web OAuth callback delivery

## Context

Task 2175; local admission `93204952-c9a9-4deb-a3b4-c750251ca0f1`,
sealed revision 1, bound to `test-standard-plus`. Material authentication
compatibility repair, normal Regression Guard coverage. Canonical contracts
and their hashes are pinned in the local admission record. Separate independent
review was not selected.

The existing plan remained appropriate: no dependency upgrade, provider-setting
change, administrator notification change, automatic approval, or deployment.
The baseline catalog was empty at admission.

## Requirement-to-delivery map

| Requirement | Delivered assertion | Evidence / disposition |
| --- | --- | --- |
| R1: queryless callbacks reach Clerk | `ssoCallbackResilience.test.tsx`: empty query calls Clerk and its session-completion navigation; delayed readiness starts once, initialization timeout prevents late starts | Passed in bound run below; SDK transfer itself is mocked |
| R2: intermediate and final destinations differ | `oauthButtonsResilience.test.tsx`: Google and Apple, both sign-in and sign-up, use `/sso-callback` for the intermediate URL and `/` for completion | Passed |
| R3: approval remains mandatory | `authGate.test.tsx`: signed-out callback → signed-in/loading app entry → pending, approved, or banned; no premature tabs or redirect loop | Passed; existing `oauthApprovalGate.test.tsx` native coverage also passed |
| R4: bounded recovery | Callback suite covers rejected, expired, cancelled, stalled/no-op results, late navigation after timeout/unmount, existing sessions, and outstanding session requirements | Passed |

## Execution evidence

Registered validation run `KRqkuEzsakMzQnbAzz6yt`: **PASSED**,
`test-standard-plus`, 61/61 steps, 599.1 seconds after lock acquisition.
The log records the matching sealed task and revision before dispatch.
Parts ID: 195 suites / 2,464 assertions passed, including all four owning
suites above. No other tier or protected-map concurrency run was requested.
The supported focused-admission helper is API-only, so the mobile suites ran
within the assigned bound workload rather than an unguarded focused invocation.

Expo restarted successfully and the signed-out login screenshot rendered both
provider buttons. Preview also reported an Expo asset-version advisory and a
floor-plan request failure while the API workflow was not running; neither
constitutes provider-signup evidence.

## Live-provider evidence boundary

Fresh Google signup: **BLOCKED / NOT RUN**.
Fresh Apple signup: **BLOCKED / NOT RUN**.
No isolated authorized provider accounts were supplied for real browser signup.
No real-user accounts, messages, provider credentials, or live Clerk settings
were changed. Component mocks prove the app's callback/navigation contract,
not external-provider issuance, cookies, configuration, or production causality.

## SDK lifecycle finding

Installed Clerk 6.23 reads loaded sign-in/sign-up resources and transfers a
first-time external account to signup. It returns early before initialization.
Its second `customNavigate` argument handles intermediate/recovery paths;
successful `setActive` navigation uses `__internal_navigateOnSetActive`.
The implementation guards both paths, retains the full initialization deadline,
and forces successful callback completion to the approval-gated app entry.
