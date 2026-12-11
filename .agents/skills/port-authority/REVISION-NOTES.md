# Revision notes

## standing-quiescent-recovery

Adds a pre-authorized recovery route for retained leases of the bundled lock. Before
this revision the lock blocked every unfinished or previous-boot lease and offered no
supported recovery command, so agents stopped and asked the owner even when the
lease's processes had provably ended with an earlier boot.

- Runtime: new `scripts/recover-lock.mjs`. Recovers only on proven quiescence: a
  previous-boot lease, or a this-boot lease whose owner, watchdog, process group and
  observed incarnations are gone. Blocks on live contenders, live mutex owners,
  interrupted same-boot launches, corrupt leases and nested leases. Moves state to
  `lock-recovery/` with `recovery.json`; never deletes, edits or signals.
  `validation-lock.mjs` and all other runtime modules are unchanged.
- Instructions: SKILL.md grants standing owner authorization for this route only;
  runtime contract C09 and its recovery table; symptom guidance for the lease errors.
- Tests: new `tests/recovery.test.mjs` (14 cases). Existing core and hardening suites
  pass unchanged (90 cases).

Age-only unlink, process reclaim and corrupt-state recovery remain prohibited or
owner-directed. Recovery does not turn an interrupted run into a pass.

## replit-environment-not-production

Fixes a false production denial. `REPLIT_ENVIRONMENT` describes the Replit platform and
is `production` in ordinary development workspaces; Replit marks a published deployment
with `REPLIT_DEPLOYMENT=1`. The guard previously treated `REPLIT_ENVIRONMENT=production`
as production, so core inventory and every lease were denied in development workspaces.

- Runtime: only `NODE_ENV=production` or `REPLIT_DEPLOYMENT=1` denies, identically in
  core and advanced profiles. Both still deny inside a development workspace.
- Removed the advanced development-workspace exception, its context file
  (`PORT_AUTHORITY_DEV_CONTEXT_FILE`), its incident log and `developmentRecord` from
  `attestRuntime`. It existed only to override the false marker.
- Reclaim unchanged in substance: host attestation is checked before the grant and
  before every signal batch; missing, revoked, expired or mismatched attestation blocks.
- Tests: `REPLIT_ENVIRONMENT=production` alone admits inventory, leases and attested
  reclaim; hard markers deny with it present; attestation failure matrix; attestation
  expiry before SIGKILL; deterministic budget-before-launch check. Dev-context-only
  cases were removed.
- Docs: SKILL.md, runtime contract, advanced controls, README and manifest updated.

Denials recorded only because of `REPLIT_ENVIRONMENT=production` were package false
positives. Other recorded blockers are unaffected.

## capability-scoped-adoption (previous)

Capability-scoped instruction revision based on ConduitCount's canonical package.
Added an explicit control-selection matrix, host alternatives without weakened
outcomes, draft/execution separation, per-control acceptance and complete safety-
package identity. Runtime modules and executable tests are byte-identical to B0.
Frontmatter identity and description are unchanged. Advanced reclaim requirements,
production denial, exact ownership, finite cleanup, uncertain-state retention and
two consecutive activation runs are retained.

ConduitCount merged #35 and #179 informed the distinction between staged descriptors,
passing suites and actual activation. Its recorded production and containment
blockers were not resolved by that wording-only revision. No host scripts ran here.

Review: C1 capability matrix; C2 execution wording; P1 reviewed no-op preserving
safety distinctions; P2 draft boundary; P3 control-specific reporting; A1 identity
and migration handoff; A2 explicit unchanged-engine/blocker limits.
See the kit's review record, exact B0 package and diffs. Old reports are historical,
not newly reproduced acceptance. No shared-library publication or project change.
