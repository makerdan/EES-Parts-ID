# Signup preview diagnosis

## Outcome

The supplied screenshot shows the complete initial signup form. The earlier
missing-form report remains **unverified**, not repaired or disproved for every
preview state. No application, test, configuration, account or provider changes
were made.

## Target and evidence

- The user supplied a development web origin (the standard `spock.replit.dev`
  host, not its `.expo.` sibling) with pathname `/sign-up`. No query parameters
  or account details were collected.
- The supplied 1024×494 image shows Parts ID's lightning logo, Create Account
  heading and “Request access to Parts ID & warehouse lookup” subtitle. This
  identifies the visible screen as the Parts ID signup surface, not Canvas.
- In vertical order the image shows the Email label and “Enter your email”
  input, Password label and “Choose a password” input, “Create Account →”
  action, provider divider, Google and Apple actions, approval note and
  “Already have an account? Sign in” footer.
- The whole card, including its top and bottom, fits within the supplied image.
  No visible overlay covers the inputs or submit action. Neither is clipped in
  this capture. The image dimensions are not proof of CSS viewport size,
  browser zoom, device pixel ratio or scroll offset.
- The submit action appears pale while both fields are empty. Current source
  explicitly disables it and applies opacity 0.6 when loading or either field
  is empty. This is consistent with the image, not proof of its runtime state.
- The screenshot is available in the local uploaded assets. It is not copied
  into tracked source. Its original filename is not treated as a capture
  timestamp or build identifier.

## Runtime limits

In this isolated task workspace all three managed app services reported
`not_started`. HTTP probes could not connect to local ports 19000, 8081 or 3001.
The standard development proxy's `/login` returned HTTP 502; the screenshot
tool's Expo-origin `/login` navigation also failed before rendering.

Services were not started or restarted. Consequently no live browser traversal,
DOM/computed-style inspection, ancestor clipping inspection, focus/hit-testing,
scroll-offset measurement or served-bundle fingerprint was obtained. There
were no running workflow logs to correlate with the user's earlier state.
The task workspace's availability is a reproduction limitation, not an
explanation for the earlier partially rendered form.

## Source correlation

- `artifacts/parts-id/app/sign-up.tsx` renders Email, Password and Create Account
  before `OAuthButtons` and the footer in its initial branch. It can instead
  render a verification-code branch, but that branch has neither the provider
  actions nor the signup footer shown here.
- `artifacts/parts-id/app/login.tsx` likewise renders both credential fields
  and Sign In before provider actions and its Sign up link.
- `KeyboardDoneInput` returns a normal React Native `TextInput` on web.
- Both entry screens use a flex-growing, centered ScrollView content container.
  `DismissKeyboard` adds only a flex View on web.
- `AuthGate` exempts signed-out login/signup routes; its loading/error UI is a
  full-screen overlay, not a source path for selectively removing credential
  fields while retaining the provider section.
- The screenshot's text and element order agree with the current signup source.
  That agreement identifies the screen but cannot establish exact served
  revision or rule out an earlier stale/different bundle.

These are source expectations, not live DOM measurements. No evidence establishes
a Clerk setting, CAPTCHA, restored session, CSS rule, scroll position, cache or
bundle defect as the cause.

## Finding and repair handoff

**F-001:** Reported missing signup fields/action. Provisional High impact if
reproduced; verification status **unverified**, with live reproduction blocked
by unavailable services. The newly supplied image does not exhibit the defect.

**Triggering condition:** Unknown. The reported sequence is Login → Sign up →
provider actions and footer only → Sign in → opposite footer only. The supplied
signup image instead shows all required controls; it does not record that
transition or the earlier failing state.

**Owning boundary:** Not yet established. The symptom would need to be localized
to the served application/version, route transition or web layout before a
repair is selected. No provider-side or input-component repair is justified.

**Smallest corrective change:** None supported by current evidence. Keep the
application unchanged. If the symptom recurs, capture only the failing preview
with its path and whether the heading is also missing. With an accessible
preview, inspect the same login-to-signup transition, record the actual CSS
viewport and scroll offsets, and check input/button DOM presence, computed
visibility, bounding rectangles, clipping ancestors and hit targets. Compare
served source provenance only if it differs from the expected route.

## R1 regression handoff — planned, not delivered

Requirement R1: Email, Password and Create Account remain visible or reachable
after following Sign up, with a return to Sign in preserving login reachability.

At the eventual responsible layer, plan the following detecting assertions:

1. In a signed-out browser, open `/login`, follow the actual Sign up footer link,
   and assert pathname `/sign-up`, both native HTML inputs and the Create
   Account action exist. Do not mistake the heading for the submit action.
2. At the failing viewport, assert inputs have nonzero rectangles and are
   visible/focusable after scrolling their own container. Assert the submit
   action is reachable and not covered. Repeat back to `/login` and then
   signup to detect transition-only failures.
3. Include short landscape (844×390) and portrait (390×844), plus the exact
   failing viewport once known. Check scroll-to-top and bottom reachability,
   not just a screenshot of one scroll position.
4. Assert an initially empty form may have a disabled action; its presence
   must not depend on enabled state. Any future enabled-state test should use
   non-submitted dummy values only, with no verification messages or account
   creation.
5. Add an owning-layer component assertion if a conditional-rendering defect
   is established, but do not claim a mocked component test proves browser
   visibility or clipping.

No executable recurrence coverage is delivered by this read-only investigation.
Existing first-signup-step coverage and provider-login work remain separate;
no duplicate follow-up or speculative implementation task is proposed.

## Validation and scope

Local admission selected the report-only `test-fast` workload at sealed revision
1 and passed its plan checks. Registered validation run
`JBjBTya3F4KPkodlsrxDO` finished **PASSED**: its only command was `test-fast`,
exit code 0, in approximately 161 seconds. That static workload cannot prove
the browser journey works or that signup succeeds. No credentials were entered,
no providers were clicked, and no verification requests were sent.
