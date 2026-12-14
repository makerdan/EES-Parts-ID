# Webhook fixture validation blocker — investigation evidence

## Bound context and scope

- Native task: #2233, Resolve the webhook fixture validation blocker.
- Local admission: `94c1b7ed-280e-4ecf-a84c-d5f8266cf7af`, revision 1,
  bound to `standard-plus`; admission check passed.
- Governing contracts: Failure Gate and Regression Guard revisions pinned by
  `docs/validation/admission-contracts.json`.
- Baseline catalog: valid version 1, zero records. No failure was ignored.
- Work was investigation-only. No scanner, authentication, fixture, baseline,
  production or deployment changes were made. Separate read-only verification
  was not selected.

## Finding and resolution

The current fixture is no longer represented by the direct secret-named literal
assignment that caused the earlier scanner finding. #2202's
`docs/validation/signup-alert-delivery.md` records that its first
standard-plus run failed at `public-repository-boundary`, then the public
provider example was moved into the explicitly sourced `publicProviderExample`
object without changing its values or changing scanner policy. #2202 records a
passing replacement standard-plus run at revision 3, followed by its final
revision-6 standard-plus result of 61/61 steps. Those are historical results for
their respective source snapshots, not evidence that this task's selected run
passed.

Current source review found the following:

- The known-answer case names the official source,
  <https://docs.svix.com/receiving/verifying-payloads/how>, and assigns the
  documented example through an object property rather than embedding it in a
  credential-named string assignment.
- The scanner's generic assignment detector at
  `scripts/test/public-repository-boundary.test.mjs` still rejects an
  unsafe synthetic credential-shaped assignment. Its self-test constructs that
  input from fragments and asserts a finding without printing the matched value.
  No blanket test exclusion, source exemption, allowlist or detector weakening
  was added.
- A current local `scanPaths` invocation over the webhook test returned zero
  findings. This was an exploratory direct invocation, not an admitted
  validation result; see the execution note below.

The official Svix page was fetched directly. A non-printing comparison confirmed
that the fixture's body, message ID, signature and signing key all match the
published example. None of those values was written to this report or displayed
in command output. This verifies the example's public provenance; it does not
certify that every value in the repository is safe or clear public history.

The admitted focused API diagnostic used
`newUserWebhook.test.ts` with the known-answer and independent wire-tampering
cases selected. Result: 1 suite passed, 8 tests passed, 15 skipped by the
selector. The known-answer request returned HTTP 200; seven body/header/time
tampering cases returned HTTP 400 and asserted no database writes or outbound
calls. This preserves the real-route signature check and unsafe-input rejection.

## Completion workload outcome

The one selected completion workload was the registered `test-standard-plus`,
using revision 1's queued completion context. Run `anscScnb5qoMRXCGCQVYH` did
not produce a terminal validation result:

- The validation service initially returned
  `POLL_BUDGET_EXCEEDED` after 600 polls.
- A subsequent status read found the same run as **STOPPED** after 607,098 ms,
  with no terminal tier report and no command exit code.
- No claim is made that `public-repository-boundary`, the API suite, or the
  remaining standard-plus steps passed or failed in this run. Its exact stopping
  step is unknown.
- No second broad run was started and no tier was changed.

The run record and its available log are under
`.local/state/workflow-logs/anscScnb5qoMRXCGCQVYH/`. Partial or stopped logs are
not a substitute for a terminal result.

The completion callback subsequently started the project's four configured
validation commands. Fast, standard and standard-plus reported exit 0; heavy was
stopped. The standard-plus log did not contain this task's sealed identity or
revision, so that result is not substituted for the stopped task-bound run.
Heavy is not this task's bound tier. The callback run's record is
`.local/state/workflow-logs/LX1j4frGZv8bIMf4ThpnL/`. No additional run was
launched.

## Execution limitation and process deviation

The supported focused admission route accepts API test paths, not the
repository-boundary scanner. Before discovering that limit, two exploratory
direct scanner invocations were made after plan admission but without the
documented task-dispatch context: the full scanner command and an imported
`scanPaths` check on the webhook test. They completed without printing fixture
values or historical raw paths, but are not admitted evidence and are not
counted as validation. The admitted focused webhook run and the single selected
completion run used the supported routes.

No implementation repair is indicated by the current source inspection and
non-printing provenance comparison. The historical fixture rejection is
resolved by #2202's source-only representation change; the current selected
completion workload remains **unverified** because its observer stopped without
a terminal report. This investigation does not establish release/history
clearance, production state, or actual exposure.

## Regression Guard handoff

Self-satisfying, as declared for this verification-only investigation. The
existing scanner synthetic unsafe-assignment control and the webhook
known-answer/tampering assertions were inspected. The admitted focused webhook
selection passed the selected cases; the scanner's current full registered
execution was not established by a terminal result. No new recurrence guard is
claimed as delivered.
