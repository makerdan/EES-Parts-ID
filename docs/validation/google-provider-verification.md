# Google provider verification — owner-authorized limited closure

## Target and evidence boundary

The owner performed the checks in Chrome in a separate browser tab against
the Parts ID development preview. Production was not tested.

Workspace source revision at evidence intake:
`2aeae642a34c0fcc21e1593778b577fece739061`.
This identifies the executor's source snapshot, not an independently verified
browser bundle revision. No application code, provider configuration, account
status or schema was changed by the executor.

Local admission: `6c88c132-688f-4352-bf1f-cdeb4b7adb1c`, revision 1,
bound to `test-standard-plus`. Admission and both declaration guards passed.
This is not an automated workload PASS.

## Owner-observed real Google results

The owner explicitly corrected the initial account-history answer: the dedicated
Google account had **never previously used this app**. The first successful
authentication therefore exercised first-account completion, not returning login.
Subsequent sign-ins exercised the now-existing account.

| Check | Owner-reported observation | Assessment |
| --- | --- | --- |
| Browser Back from provider flow | Returned to the sign-in screen | Return observed; not explicit provider rejection or consent cancellation |
| Subsequent Google authentication | Successful login; Account Pending Approval | Real Google first-account completion reported |
| Reload while pending | Remained signed in; Account Pending Approval | Pending session persistence reported |
| Close app tab and reopen | Remained signed in and pending | Same-browser tab-reopen persistence reported; not full browser restart |
| Returning login from Sign In | Confirmed | Real Google returning login reported |
| Returning login from Create Account | Confirmed | Existing-account login through signup entry reported |
| Pending direct root entry and protected content | All pending checks confirmed; remained blocked | Pending UI access restriction reported; no direct API request evidence |
| Administrator approves dedicated identity | Automatically changed from pending to Search | Live approval transition reported without reload |
| Approved reload and fresh Google login | Reload confirmed; returned to Search after login | Approved persistence and returning login reported |
| Administrator bans dedicated identity | Account Disabled confirmed; remained Account Disabled on return | Banned enforcement reported following the reload/re-entry checklist |
| Dedicated identity restored | Member approved | Owner restored approved Member status; no deletion reported |

These are owner-executed manual observations, not executor browser automation,
mock results or programmatic Clerk sessions. No credentials, account identifiers,
tokens or callback parameters are retained here.

The first completion followed the checklist's Create Account sequence, but its
entry screen was not separately restated in the owner's results. First-time
completion from both entry screens has not been established with separate fresh
identities. The owner subsequently confirmed the pending direct-root and protected
content checks. Those UI observations do not establish a direct API authorization
PASS. The abbreviated approved/banned report does not separately identify the
inventory lookup result, banned direct-root result, or before-reload ban timing;
these details must not be inferred as independently observed.

## Requirement handoff and remaining scope

- **R1 — provider and destinations:** actual Google completion and both returning
  entry points reported above. Exact callback/completion destinations remain
  source/mocked contracts, not recorded browser-route observations.
- **R2 — callback readiness:** successful provider return is reported; queryless
  and delayed initialization triggers were not separately observed live.
- **R3 — approval:** first-account pending destination, persistence, direct-root
  restriction, automatic approval-to-Search, approved reload/fresh login and banned
  disabled-screen return reported for the Google identity. Direct API denial and
  immediate ban enforcement before reload remain unverified.
- **R4 — recovery:** browser Back followed by successful authentication reported.
  Explicit provider rejection, timeout, retry after timeout, and stale session
  activation/navigation have not been established.

Existing mocked coverage is mapped in `clerk-provider-verification.md`; its
historical runs do not count as current-task execution or live Google evidence.
In particular, the existing stale native no-session test does not establish
that stale native session activation is prevented.

The owner has an iOS device, but its installed Expo Go reports version 58.0.0
and refuses to launch this SDK 54 project as incompatible. This is a native
preview compatibility blocker before Google authentication, not a reproduced
Google login defect. Native provider return, activation, approval routing and
relaunch persistence are **BLOCKED / MANUAL QA NEEDED**, not PASS.
Android device availability remains unestablished. No SDK upgrade, dependency
change, native build or deployment was performed to bypass this blocker.
The owner explicitly chose to leave iOS verification blocked. This does not
establish native authentication success or waive the unresolved native cases.

## Assigned automated validation

Source revision at workload execution:
`d2e8a2e622f3ae831c053d0944a17bfcc31b1726`.
The workspace revision advanced since the manual evidence intake; the owner's
manual results must not be represented as a fresh browser verification of this
later snapshot.

Registered `test-standard-plus` run `OyrztJTuaTYpZqar7i6k_`:
**STOPPED**, duration 607.1 seconds. The start call exhausted its observation
budget; a subsequent status query confirmed the run and selected command were
both STOPPED. This is not terminal successful completion evidence.

Retained log:
`.local/state/workflow-logs/OyrztJTuaTYpZqar7i6k_/validation.shell.exec.0`.

Observed before interruption:

- Parts ID: 199 suites / 2,477 tests passed, including
  `oauthButtonsResilience.test.tsx`, `ssoCallbackResilience.test.tsx`,
  `oauthApprovalGate.test.tsx` and `authGate.test.tsx`.
- API coverage: 131 suites / 1,966 tests passed.
- Dependency audit: no known vulnerabilities found.
- The run reached `post-merge-health-test` but stopped before its terminal
  summary and the final tier result.

No second broad run was started. A supported, authorized same-workload retry
would be required to obtain terminal completion evidence; successful individual
steps cannot turn this STOPPED run into PASS. Passing mocked provider suites
does not close the live-provider recovery gaps listed above.

The owner subsequently instructed: "I authorize skipping the validation and
marking task completed." Remaining automated validation and a retry are therefore
waived for this closure. The attempted run remains STOPPED, not PASSED.
The observation service did not supply terminal successful evidence, and the
owner chose closure rather than a bounded-runner retry.

No application defect has been reproduced by the reported checks, and no
speculative repair has been made. No manual test fixtures were created or
deleted by the executor; automated suites used their normal fixture lifecycles.
The owner-provided test account remains intact.
The owner used the existing development administrator session to approve and ban
only the dedicated test identity, then restored its approved Member status.

## Closure disposition

**Owner-authorized limited completion**, not full-matrix verification:

- Real Google web first-account completion, returning login through both entry
  screens, pending persistence and the reported approval/ban journeys are
  recorded as owner-observed manual evidence.
- Native verification remains **BLOCKED / MANUAL QA NEEDED**, at the owner's
  direction. A separate SDK upgrade was reported merged after the failed iOS
  launch attempt; no native login retest was performed here, so that status does
  not establish that the launch blocker is resolved.
- Unobserved first-account entry variants, provider rejection, timeout/stale
  activation recovery and direct API enforcement remain explicitly unverified.
- The registered automated run remains **STOPPED**. Further validation is
  **WAIVED BY OWNER**, not PASS.
- No login repair, SDK change or deployment was made within this task.

Proposed follow-ups do not constitute delivered regression coverage or accepted
guard deferrals. Independent verification is not selected.
Reviewable drafts were proposed as #2206 (native Google return/persistence) and
#2207 (expired/late sign-in recovery). Neither is admitted or executed by this
closure.
