# Resumable-validation definition installation

Owner-directed gate maintenance only. This installs the supplied definition;
it does not adopt or implement optional resumable execution. No application
code, tier membership, test selection, execution budget, live admission record
or task status was changed. No live lease was recovered or worker signalled.

## Identity and preservation

- Before runtime pin:
  `cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135`
- After runtime pin:
  `3dad7eea1fb2e366c7cc9faf06ed463bb0872f448b5c3512ea37ab1fb4b38b0a`
- Before package-relative normative fingerprint:
  `5ea3dd706f5b8ab94ab7d9a2ce95365ed678d8acccb7f64cc7b78e178bd0323b`
- After package-relative normative fingerprint:
  `245b83ec2337539cf64a702f29c79886f70c60431910172090e7be94007f995f`

These are distinct encodings: runtime pins include canonical paths in their
existing order; package pins use sorted relative paths. Both cover every
normative manifest file. The runner already pinned the former three-file
contract, not just SKILL.md; it now includes the fourth reference and rejects
manifest-list or package-fingerprint drift.

The exact former six-file package is retained under
`.agents/history/failure-gate/cc38ffd545b1acadf079202056be2037f5eb1b6af760c1995fcb21f460e41135/`.
The two earlier compatibility mappings are unchanged. The former current pin
is explicitly mapped using its original canonical prefix and three-file list.
New admissions use the new pin; sealed and interrupted historical admissions
retain their original source bytes, paths and identities.

## Instructions and maintenance checks

`replit.md` and `docs/validation/task-admission.md` now identify the new
definition, all applicable normative references, historical compatibility,
and the distinction between installing a definition and adopting resume.
The folder-rename account remains labelled history rather than current policy.
The tracked distribution includes the complete new package and former snapshot.

The supplied archive's seven files were compared byte-for-byte with the
installed package; the old snapshot was taken before replacement.

Maintenance command:
`node scripts/owned-command.mjs 240000 2000 node scripts/test/failure-gate-contract.test.mjs`

Final result: exit 0, **72 contract checks passed**, plus the imported
admission and historical-contract fixture suites. Assertions cover new-reference
pin membership, exact former-contract resolution, unchanged historical seals,
manifest payload integrity, canonical discovery and distribution integrity.
Fixtures use disposable state, not the live admission ledger.

Earlier checks exposed outdated fixture assumptions about the six-file package
and stale distribution bytes; those were updated for the new package. Initial
direct admission-fixture runs also inherited outer enrollment while deleting
their own temporary trees; they now select the existing private fixture boundary,
as the combined suite already did. These were maintenance failures, not tier PASS.

## Read-only resume assessment

Inspected existing observer records, private bound-attempt records and retained
validation summaries. Fixture observer commands, diagnostics and early failures
were not counted as representative successful full-tier duration.

| Tier | Available duration evidence |
|---|---|
| fast | One completed full bound-tier PASS: 681.6 seconds (11.4 minutes). Other full bound attempts failed at 30.4, 34.9 and 611.6 seconds; those do not estimate successful duration. |
| standard | No successful full-tier duration in the inspected private attempts. One full bound attempt failed at 310.8 seconds; another lacks a terminal record. A corresponding observer lost its worker after 626.8 seconds; the service record stopped around 605.8 seconds. Older retained failed summaries ended at 128.3 and 597.0 seconds. A reliable typical successful duration cannot be established. |
| standard-plus | A retained delivery handoff reports a complete bound run, 61/61 steps, 599.1 seconds (10.0 minutes). Single observation, not a distribution. |
| heavy | No complete successful tier duration established. Retained failures include approximately 149.7 seconds at an early boundary and a separate SIGTERM interruption with unconfirmed shared-results release; neither is a typical successful duration. |

Evidence locations: private `.local/validation-attempts/` and
`validation-runs/`; retained `generated-artifacts/validation/` summaries;
`docs/validation/oauth-callback-handoff.md`. Private records were read in place,
not copied into this report or the distribution.

**Recommendation: adopt optional resumable validation in separately authorized
maintenance.** Actual full fast and standard-plus observations reach roughly
10–11 minutes, beyond the 300-second foreground shell window and near or beyond
the observed approximately 606-second service observation boundary. Interrupted
bound standard records demonstrate a real lost-progress problem. This evidence
supports adoption, but does not prove observation expiry caused termination.

The definition installation does not fix stranded ownership, prove cleanup,
or authorize reusing old results. Future adoption must meet the optional
reference's complete fingerprint/file-list, single-flight, checkpoint and
ownership requirements. Current historical resume helpers are not evidence
that this new capability has been accepted. No resume implementation or live
acceptance run was performed. Ordinary task validation remains unresolved.
