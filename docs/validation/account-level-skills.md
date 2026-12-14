# Canonical custom sources and account mirror status

## Current project decision

The owner authorized source-projection retirement and explicitly approved the
necessary canonical-contract and validation amendments. This document replaces
the former active projection contract; its prior text remains in Git history.
The dated clean-room design and implementation plans remain unchanged historical
records, not instructions to recreate the pipeline.

Custom skills are selected directly from `.agents/skills/<skill-id>/`, including
their required references. Runtime mirrors, copied definitions, catalog listings,
and generated projections do not replace that selected source. This does not
alter the use of default platform skills supplied only under `.local/skills`.

The all-skills sync command, projection installation, invocation loader, recovery
API, and projection-only tests are retired. No account-source metadata, projection
refresh, manifest, lock, or mirror-parity check is required for ordinary direct
canonical selection. Do not create a replacement distribution service or gate.

No application code or managed-service startup imports the retired loader.
The separate read-only mirror-status CLI is retained; it neither loads skills
nor refreshes source copies. Its existing validation slot now runs only the
surviving status and privacy contract, under `skill-mirror-status-contract`.

The current executable mapping is reflected in `github-actions-coverage.md`.
The revision-bound `ci-validation-parity.md` report is preserved unchanged as
historical evidence; it was not refreshed or promoted to a current CI claim by
this retirement. A future parity analysis must use its supported evidence route.

## Retained optional read-only command

```sh
pnpm account-skill:status -- --skill <skill-id>
```

For this command, `ACCOUNT_SKILLS_SOURCE` explicitly selects the authoritative
account/platform source. A non-empty opaque `.account-revision` and valid
recursive regular-file inventory are required. SHA-256 compares sorted relative
file paths and bytes; symlinks and malformed source entries are rejected. Do not
infer authority from timestamps, a runtime copy, or a local fallback.

The mirror root defaults to `.local/custom_skills`; `ACCOUNT_SKILLS_MIRROR_ROOT`
can select a platform-provided root. The `.account-skill-metadata.json` sidecar
has format `1`, `skillId`, `sourceRevision`, and `fingerprint`. The command
compares metadata, exact file/directory sets, and file contents.

| Outcome | Exit | Meaning |
|---|---:|---|
| `pass` | 0 | Canonical metadata and complete mirrored contents match |
| `mismatch` | 1 | Metadata or mirrored contents do not match |
| `unavailable-source` | 2 | Authoritative account source or revision is unavailable/invalid |
| `missing-mirror` | 3 | Mirror or its metadata sidecar is absent |

Malformed JSON, permission-denied or linked metadata, and a directory at the
sidecar path produce `invalid-mirror-metadata`; invalid mirrored contents produce
`mirror-contents-mismatch`. Missing authority or metadata is unknown, not passing.
Output is bounded JSON and never exposes private contents, source paths,
credentials, mirror values, or raw filesystem errors.

Status must not mutate the source, workspace, historical projection state,
mirror, or platform sidecars. Repository automation must not edit
`.local/custom_skills` directly or fabricate platform provisioning metadata.
Publication and provisioning issues belong to the account/platform owner;
repository implementation defects belong to the repository maintainer.

## Preserved boundaries and recovery limits

Legacy projection paths, locks, staging directories, and backups remain excluded
from Git, and the public-repository boundary still rejects force-added generated
account content. Retirement is not permission to publish private skills or to
delete uncertain state. No legacy projection state was found during the scoped
retirement inspection; no account sources or platform mirrors were changed.

No source-projection rollback, repair, refresh, or cleanup service remains active.
If legacy state is later discovered, preserve it and request scoped disposition.
Historical design records remain under `docs/superpowers/`; supported rollback
is an explicitly authorized source-history restoration, not automatic resumption.
