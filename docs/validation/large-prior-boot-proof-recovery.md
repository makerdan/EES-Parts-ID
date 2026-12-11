# Oversized prior-boot proof recovery

## Scope and authorization

The owner authorized a targeted recovery repair after the supported
`serial-lock.mjs --owner-recover` command refused with `unbounded evidence`.
This is owner-directed gate maintenance, separate from the admitted advanced
filter application work. No admission, binding, baseline, validation workload,
deadline or historical evidence is rewritten.

## Design

An individual interrupted standard run can accumulate more than 128 proof
entries. The observed lease contained 219 files and 62 directories, so limiting
the snapshot to that lease's own directory did not resolve the failure.

Keep ordinary recovery's 128-entry/40,000-byte content snapshots unchanged.
Only a validated prior-boot lease with absent recorded owner and worker PIDs
may fall back to a compact SHA-256 fingerprint. It includes every file's path
and content hash and every directory path, in deterministic order. This scan
retains private-file checks, maximum depth 16, maximum 4,096 total entries and
maximum 4 MiB of file content. Larger, unsafe or unreadable evidence still blocks.

The claim and pre-move recheck use the same evidence representation. The
existing guarded quarantine moves the entire proof tree unchanged; its receipt
does not embed large proof contents. Small snapshots and existing historical
receipts remain compatible. Same-boot recovery cannot use the larger scan.

## Regression Guard

**Covers:** Legitimate nested proof history blocks prior-boot recovery; a compact
fingerprint misses changed bytes; recovery discards evidence or changes ordinary
recovery's limits.

**Test location:** `scripts/test-port-authority.mjs`, “previous-boot owners with
absent PIDs recover by quarantine without termination proof.”

**What it checks:** A real recovery fixture adds 220 private 300-byte records
inside the active lease's own proof directory. Ordinary snapshots reject it;
the compact fingerprint changes after a byte mutation. The supported recovery
command quarantines the original lease and all nested records byte-for-byte,
retains `validationPass: false`, reconciles a repeated request, and allows a
successor. Existing same-boot/live-owner/corrupt-state denial cases remain.

## Evidence

`node scripts/test-port-authority.mjs` passed all 113 maintenance checks,
including the large active-lease proof case and existing denial cases.
The tracked maintenance job exited 0. Distribution consistency also passed.
The subsequent admitted standard run is recorded in the advanced-filter
delivery handoff. Fixture success alone is not a product validation pass or
permission to clear an unrelated lock.
