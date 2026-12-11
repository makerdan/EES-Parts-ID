# Preserved Failure Gate definitions

These exact pre-cutover packages are historical records, not active Agent skills.
The admission policy explicitly maps supported historical runtime fingerprints
to the existing Unified handler. The handler verifies these source bytes and the
task's exact local snapshots before historical execution; unknown mappings deny.

Do not repair old manifests, rewrite their contents, use them for new admission,
or remove them while a sealed plan or unmigrated executor depends on them.
The current source selection is `.agents/skills/failure-gate-unified/`.
The original canonical paths remain part of historical fingerprints and snapshots.
