# Standard-only completion selection repair

## Authorization and boundary

The owner explicitly selected “Fix standard-only completion” after the
completion callback launched all four tiers and standard rejected changed
inputs. This is owner-directed Failure Gate maintenance outside live application
admission. It does not edit task identities, consumed reservations, sealed
revisions, bindings, original results or tier workloads. Task 2459 retains
admitted revision 3 and the standard tier.

Classification: material validation-selection and evidence-integrity repair.
The governing canonical Failure Gate and Regression Guard package revisions
remain unchanged. No unrelated heavy-tier failure is owned or waived.

## Implementation

- Root configuration now marks only `test-standard` as automatic validation.
  All four tier commands/workflows are retained, and the Project button still
  runs only fast. The complete TOML was applied through the schema validator.
- The configuration contract requires exactly one canonical completion target.
  It rejects none, all four, and a non-tier target while proving every original
  tier remains independently selectable.
- The runner records diagnostic source identities before dispatch. An input
  change reports bounded path/change-kind entries and retains them privately.
  It attributes the failure to the actual active step rather than the former
  catch-all database-setup label.
- Full source-mode/content, dependency, environment and tool fingerprints remain
  enforced. No skipped checks, added ignored baseline or weaker fingerprint.

## Input-change findings and limits

The failed historical run retained only an aggregate applicability digest, so
its exact changed path cannot be reconstructed. Its raw log shows an integrity
rejection after compiler execution, not a compiler error or database setup
failure. The owned worker sets a private `077` umask, while codegen recreates
generated source. A source's read/write modes can therefore change after a
fresh checkout without appearing in Git's content diff. This is a concrete
possible mechanism, not proof that it caused that historical run.

New deterministic fixtures reproduce both content and permission-only changes.
Each must still fail, name the source and actual `test` step, and never report
a tier PASS. Finish all source/report/package writers before the next complete
standard run; retain the new diagnostics if another mutation occurs.

## Requirement-to-delivery map

| Requirement | Guard and detecting assertion | Status |
| --- | --- | --- |
| Only one automatic tier executes | `scripts/test/replit-config-contract.test.mjs`: zero/multiple/non-tier targets reject; all four individual selections work | Maintenance checks passed; live registry lists only standard |
| Content mutations remain failures and become diagnosable | `scripts/test/helpers/validation-attempt-fixtures.mjs`: mutate `fixture.mjs`, require content-change diagnostic and actual failed step | Maintenance checks passed |
| File permission mutations remain failures | Same fixture: switch source from `0644` to `0600`, require mode-change diagnostic and no PASS | Maintenance checks passed |
| No false database failure attribution | Same fixtures reject `FAILED at step "disposable-database-setup"` for mutations during tests | Maintenance checks passed |

## Observed maintenance acceptance

The first configuration check found that the port checker separately required
every tier to be automatic. That requirement was reconciled with the single
completion-target invariant; port mappings, development services, Project gate
selection and all original tier commands remain checked.

The final serialized maintenance run passed both
`node scripts/test/replit-config-contract.test.mjs` and
`node scripts/test/validation-runtime-contract.test.mjs`. The latter executed
real disposable-runner content/mode-drift fixtures, retention/recovery,
evidence-integrity, observer deadlines and publication-timing controls.
Synthetic FAILED/PENDING observer lines are expected negative controls;
the maintenance process's terminal exit was zero.

The live validation-command query returned exactly one command:
`test-standard` → `pnpm run test-standard:observed`. This establishes current
configuration activation, not the full application tier's result. The four
workloads are unchanged; no contract pin or live application seal was replaced.
The tracked distribution was refreshed through its publisher.

Maintenance checks and full assigned-tier results remain separate. No independent
verification was selected. Native completion remains pending the stable full
standard run.

## Subsequent live observation

The next completion selected only the standard command. Its observed run
`4c938a4e-dfed-4f8d-ab89-fd028621c7f2` failed at `tsc`, not at a misleading
database setup label. The new drift evidence named precisely two mode changes:
`lib/api-client-react/src/generated/api.ts` and
`lib/api-zod/src/generated/api.ts`. Compiler commands had completed successfully.
Both files were observed at mode `0600` after generation. This establishes the
actual changed input class for this run, unlike the older aggregate-only evidence.
It does not retroactively identify the older run's paths or establish a tier PASS.

Retain the generated files in their naturally produced modes for the next fresh
run. Do not chmod sources to conceal mutations, exclude generated sources, or
relax permission checks. If another change occurs, retain its evidence and
investigate it rather than accepting an unstable target.
