# Owner-directed Failure Gate package reconciliation

The owner authorized reconciling the supplied December 5 Failure Gate Unified
package with the tracked installed-package contract. This is gate maintenance,
not application execution or a waiver of validation.

## Selected source and operation

- Source selection: `failure-gate-package-selection.json` beside this document.
- Archive SHA-256: `75b289593871efffa150023d087973f9a6f43d1fe631cfc9066b9d7493ed92ce`.
- Package normative identity: `fbabc043ffa91c5c03a5d6b8fbf7f8c533d1f1ec6293f0eba53c5540ebd1fc59`.
- Runtime path-encoded identity: `359d14ed06ca57843124521a8b0ff1893248dfa1f8bece11880daa008e23ed14`.

The maintenance script pins the supplied archive, verifies its file bytes and
normative digest, preserves the exact previous package under its runtime
fingerprint, invokes the validated bundle installer for this package only,
checks installed bytes, then reconciles the independent package inventory and
prospective admission pin. Other packages, original bundle provenance,
historical seals, reservations, results and tier workloads remain unchanged.

Run only under owner-authorized gate maintenance with the validation resource:

```sh
node scripts/serial-lock.mjs --resource validation -- \
  node scripts/reconcile-failure-gate-package.mjs
node scripts/publish-failure-gate.mjs --sync
node scripts/publish-failure-gate.mjs --check
```

This is a source-definition update. Existing tasks keep their original contracts
until a supported amendment; the historical compatibility test exercises the
previous contract, unmodified seals, dispatch, and explicit amendment. The added
observed-run behavior uses the Agent's background tools, not a new scheduler,
runner tier or native approval mechanism.

Maintenance checks are the canonical bundle and installer contracts, admission
and admission-history fixtures, and Failure Gate contracts. Their results are
reported separately from application-tier acceptance. No cross-workspace or
platform-mirror propagation is claimed.
