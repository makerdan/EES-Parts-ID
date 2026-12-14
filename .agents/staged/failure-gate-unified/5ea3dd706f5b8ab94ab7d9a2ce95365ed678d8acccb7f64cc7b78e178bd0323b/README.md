# Inactive owner-selected Failure Gate package

`package/` contains all six files from the supplied archive's `main/` directory,
byte-for-byte, including its original manifest and provenance notes.

**PRESERVED SOURCE COPY — NOT AN ACTIVE DISCOVERY PATH.** This directory is
outside `.agents/skills/` and is not selected by the admission runtime or Agent
instructions. Do not use this path to admit or execute tasks.

The exact same six-file package is now installed canonically at
`.agents/skills/failure-gate/`, with main-only runtime acceptance recorded in the
handoff. The prior local definition is preserved under `.agents/history/`;
the existing admission route now supports its original sealed contract.
This source copy preserves supplied provenance, not a second active authority.

See [the migration handoff](../../../../docs/validation/failure-gate-migration.md)
for exact fingerprints, findings, preservation boundaries and the completed
main cutover. Isolated migration and acceptance remain pending.
