# Clerk sessions and provider verification

## Scope and tested revision

The owner approved supported Clerk programmatic testing in the development
browser and requested a separate task for live Google authentication. This is
the reduced delivery for task 2192, local admission
`9ecdba45-6f4e-4ae0-be24-6c6dc7282c3d`, sealed revision 2,
bound to `test-standard-plus`. Both admission guards passed. Revision 3
subsequently admitted a same-workload execution-transport retry after the
registered service stopped observing the run; coverage and application scope
did not change.

Application revision tested:
`5f302e4f287044206d5b1d060a7a8bb971d11e81`. This delivery changes no application
code, provider settings, dependencies, schema, or approval policy.
The contemporaneous signup-preview repair was in a separate task/environment;
it is not part of this tested source snapshot.

The browser used the Parts ID root application on this workspace's development
preview and its `/api` development proxy. A fresh isolated browser context and
one uniquely owned temporary Clerk development identity were used. No production
target, personal provider session, external account creation, or inventory write
was used.

**Evidence categories are not interchangeable:**

- **Real Clerk programmatic browser:** actual Clerk client session and real
  development API/database; provider authentication was bypassed.
- **Mocked component:** installed application components with Clerk/router mocks.
  These assertions do not establish actual provider behavior.
- **Live provider:** a completed Google or Apple authentication round trip.
  Neither provider was completed.
- **Source inspection:** an implementation observation, not a functional PASS.

## Observed development-browser lifecycle

The requested executor-led browser pass used Clerk's documented programmatic
sign-in/claim-override facility. The browser's actual Clerk client reported a
signed-in identity, including after reload; this was not merely a mocked
authorization header.

| Case | Observed browser outcome | Actual API outcome | Result |
| --- | --- | --- | --- |
| Signed-out login | Google and Apple actions visible | No authenticated access claimed | PASS, visibility only |
| New programmatic identity | Account Pending Approval; protected content absent | App row created as pending/user; status and inventory GETs return 403 `pending` | PASS |
| Pending reload and direct `/` entry | Session persists; remains pending | Protected inventory denied | PASS |
| Owned row changed to approved/user | Search and tabs accessible | Status and inventory GETs return 200 | PASS |
| Approved reload | Still signed in and approved; Search accessible | Protected reads allowed | PASS |
| Owned row changed to banned/user, then reload | Account Disabled / Access Revoked | Status and inventory GETs return 403 `banned` | PASS |
| Banned direct `/` entry | Remains banned, protected content absent | Protected reads denied | PASS |
| Visible Sign Out, direct `/`, then reload | Returns to login and stays signed out | No remaining signed-in client state | PASS |

Ban observations establish enforcement **after reload**, not immediate revocation
without reload. Login and first-account creation above are programmatic Clerk
operations, not Google or Apple login/signup.

Sanitized browser evidence: `mlcuwt` (login), `f041a2` (pending after reload),
`qsgv8a` (approved Search after reload), `pxa1ga` (banned after reload),
`zxcv3l` (signed out after reload). These are testing-session screenshot references,
not a durable archive or independent verification.

No application defect was reproduced in this lifecycle. Minor style-deprecation
and password-field console advisories did not prevent these checks; they are not
provider failures.

## Cleanup

- The tester deleted only the exact owned application row and verified zero
  matching rows remained; it signed out and closed the isolated context.
- The main executor matched the retained exact owned Clerk ID **and exact
  synthetic email** against the Backend API response using the existing
  development-only server credential. Only that identity was deleted.
- A subsequent Clerk GET returned HTTP 404, confirming absence.
- An initial defensive email-marker check refused deletion without changing
  anything; exact ownership was then handed off and checked. No broad
  prefix-based deletion was used.
- Local ownership/cleanup artifacts are ignored environment-local state.
  No account identifiers, secrets, cookies, session tokens, or callback query
  values are retained in this report.

## Separate provider outcomes

Every row below is **BLOCKED / MANUAL QA NEEDED**, not a failed or successful
provider authentication. Web was available, but no designated external provider
identity was available. No iOS/Android device or simulator tooling was available.
Apple Android remains intentionally unsupported.

| Provider | Platform | Entry | Returning login | First-account completion | Provider return / activation / destination | Reload or relaunch persistence |
| --- | --- | --- | --- | --- | --- | --- |
| Google | Web | Login | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Google | Web | Signup | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Google | iOS | Login | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Google | iOS | Signup | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Google | Android | Login | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Google | Android | Signup | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Apple | Web | Login | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Apple | Web | Signup | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Apple | iOS | Login | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Apple | iOS | Signup | BLOCKED | BLOCKED | BLOCKED | BLOCKED |
| Apple | Android | Neither | NOT OFFERED | NOT OFFERED | NOT OFFERED | NOT OFFERED |

For **each** supported provider/platform/entry row, actual-provider approved,
pending/new, banned, cancellation, provider rejection, stalled authentication,
and retry outcomes are separately **NOT RUN / BLOCKED**. The shared programmatic
account-state results above must not be copied into these provider outcomes.
Actual Apple Hide My Email/private-relay behavior is also **NOT RUN / BLOCKED**.
A synthetic email is not proof of Apple-issued relay behavior.

Live Google completion is retained in proposed task **2194**, at the owner's
request. Live Apple/private-relay completion is retained in proposed task
**2195**. These are unadmitted reviewable drafts, not completed checks or
authorization to execute. Both include provider-specific regression obligations.

## Requirement-to-delivery map

| Requirement | Existing actual cases / assertions | Evidence and remaining limits |
| --- | --- | --- |
| R1: correct provider and destinations | `oauthButtonsResilience.test.tsx`: four web combinations (Google/Apple × sign-in/sign-up) assert `oauth_google`/`oauth_apple`, `/sso-callback`, distinct final `/`, and no native SSO call | Mocked launch contract only; no actual redirect to either provider observed |
| R2: queryless/delayed callbacks | `ssoCallbackResilience.test.tsx`: separately named Google/Apple queryless completion; delayed readiness calls Clerk once; initialization deadline prevents late starts; active session skips callback reprocessing | Clerk callback/session completion is mocked; real provider return remains blocked |
| R3: approval routing | `authGate.test.tsx`: callback → signed-in/loading entry → pending/approved/banned destinations without premature tabs; `oauthApprovalGate.test.tsx`: Google/Apple native session activation and signup routing cases | Real programmatic browser/API cases above supplement mocks; they do not test a provider-issued identity or relay |
| R4: recovery and stale attempts | `oauthButtonsResilience.test.tsx`: shared loading, timeout, rejection toast, stale no-session settlement leaves newer attempt loading; callback suite: cancellation, rejection, no-op timeout, late navigation after timeout/unmount, outstanding session tasks | Mocked recovery coverage; existing stale native test resolves **without a session**, so it does not prove stale native session activation/navigation is prevented |

The last R4 limitation is important: source inspection shows native activation
and navigation in `runOAuth`, while the attempt-token ownership checks surround
loading/error handling. This is a **code-inspected risk**, not a reproduced
device/provider failure in this task; no speculative application repair was
made. Follow-up provider drafts explicitly require stale activation/navigation
assertions at that owning boundary. Apple Android exclusion is source-inspected,
not device-verified.

The API's legacy email-based row reconciliation also means this record does not
claim approval is exclusively keyed by Clerk ID. Neither real Apple relay nor
cross-identity email reconciliation was exercised or changed.

## Assigned automated validation

`test-standard-plus` is the sole selected workload. It includes the four owning
component suites above, application tests, static checks, schema/FTS checks,
API coverage, dependency security audit, and post-merge health checks.
No second broad tier or protected-map concurrency workload is authorized.

Registered run `irWD43wc6V-3FI9WOBhEl`: **STOPPED**, after 613.5 seconds.
The initial observation call returned `POLL_BUDGET_EXCEEDED`; a later status
read confirmed STOPPED. This is not a successful terminal workload result.
The retained log is
`.local/state/workflow-logs/irWD43wc6V-3FI9WOBhEl/validation.shell.exec.0`.

Observed before interruption:

- Parts ID: 199 suites / 2,477 tests passed, including all four owning suites.
- API-spec: 3 suites / 86 tests passed.
- Protected-map authorization: 1 suite / 30 tests passed (the ordinary assigned
  authorization step, not the excluded heavy concurrency workload).
- The other application test legs passed; API coverage reported 131 suites /
  1,966 tests passed.
- Schema/FTS checks and dependency audit passed; audit reported no known
  vulnerabilities.
- The run was interrupted during its final `post-merge-health-test` step;
  no final tier report was produced. There was no observed application-test
  failure to classify as pre-existing.

After the user's instruction to continue, supported amendment revision 3 allowed
one retry of the **same** workload via the bounded task-locked runner in a
tracked background shell. No second registered run or other tier was started.

**Task-locked retry: PASS**, exit 0, **61/61 steps**, 645.7 seconds after
lock acquisition, against sealed revision 3. The runner retained its normal
2,700-second execution budget; no filters, omissions, or weaker checks were used.
The final `post-merge-health-test` passed with 111 assertions and zero failures.
Parts ID again passed 199 suites / 2,477 tests, including all four owning suites;
API coverage again passed 131 suites / 1,966 tests, and the audit again found
no known vulnerabilities. The complete retry log is retained locally at
`.local/state/clerk-provider-standard-plus.log`.

The stopped registered run remains **STOPPED**. The retry establishes the
assigned workload's terminal result, not a PASSED result in the registered
validation service. Completion must disclose this transport limitation and
must not launch another broad validation or silently turn the earlier status
into success.

An additional screenshot attempt through the separate Expo preview hostname
captured a blank initial viewport. It is **not** a successful visual check of that
hostname; the real-session browser evidence above used the development proxy
and showed the expected login and protected screens. The proxy login also
returned HTTP 200. This record makes no claim of equivalent behavior on all
preview hostnames.

## Delivery assessment

Owner-approved reduced delivery: **PASS**, with the registered-service
transport limitation above. Programmatic browser lifecycle: **PASS**.
Fixture cleanup: **PASS**. Assigned task-locked standard-plus workload:
**PASS (61/61)**; registered observation: **STOPPED**.
Real Google authentication: **BLOCKED**. Real Apple authentication/private relay:
**BLOCKED**. Native device checks: **BLOCKED**.
Independent verification was not selected.

The owner-approved reduced delivery does not claim that either external provider
is verified. The original live-provider matrix remains unresolved in the
separate drafts regardless of the automated workload result.
