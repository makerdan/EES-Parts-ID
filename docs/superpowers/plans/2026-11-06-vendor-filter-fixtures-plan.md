# Implementation Plan: Vendor-filter fixtures

## Source Spec
- Spec: `docs/superpowers/specs/2026-11-06-vendor-filter-fixtures-design.md`
- Approved by user: 2026-11-06, “Approve written design.”
- Checklist complete: approved spec exists; no placeholders; one implementable
  unit; dependencies enumerated; tasks ordered without cycles; specific
  regression hardening included.

## Dependencies
Existing pnpm/Jest, Drizzle, vendor table and HTTP search integration harness;
existing disposable PostgreSQL helper and locally installed PostgreSQL binaries;
existing task admission and standard runner. Test database settings come only
from the disposable helper. No package, migration, service, production credential,
schema or workload changes are needed.

## Tasks

### T001: Own the suite's required vendor mappings
- **Blocked by**: []
- **Files**: `artifacts/api-server/__tests__/vendorFilterResolution.integration.test.ts`
- **Details**: After supported local admission, insert the twelve required
  code/alias mappings before any search. Track only returned IDs. Reuse existing
  compatible mappings without mutation. Check the actual resolver over current
  rows and reject incompatible mappings explicitly. Delete only owned IDs,
  removing ownership after successful deletion; partial setup remains cleanable.
- **Done when**: All twelve real HTTP presence assertions succeed on a fresh
  disposable database, without removing any of the existing 37 assertions.

### T002: Regression hardening — lookup cleanup preserves non-owned mappings
- **Blocked by**: [T001]
- **Files**: same owning integration suite
- **Details**: Exercise setup and cleanup with a pre-existing compatible required
  mapping and an unrelated decoy. Assert their exact rows remain unchanged and
  inserted mapping IDs disappear. Restore owned mappings before HTTP cases.
  Track and clean separately inserted controls, never adopting existing rows.
- **Done when**: Ownership assertions and all original HTTP assertions pass in
  the supported focused suite. Missing fixture setup is caught by the existing
  twelve presence assertions (retained clean-database red evidence).

### T003: Validate and record delivery
- **Blocked by**: [T002]
- **Files**: existing `docs/validation/current-standard-verification.md`
- **Details**: Use the admitted focused route on a disposable database, followed
  by one monitored locked standard run on another disposable database. Retain
  source/revision, package artifacts and cleanup outcomes. Record unexpected
  failures without waivers or unrelated fixes. Update the requirement map.
- **Done when**: Report truthfully states terminal required results and remaining
  gaps. No duplicate broad completion run or native status change is implied.

## Preflight disposition
Current implementation lacks vendor lookup setup; resolver ordering is already
deterministic. Retain the real resolver, HTTP assertions, existing admission,
runner and disposable-target protections. Simplify test setup to locally owned
minimum lookup rows rather than broad seed/reorder operations. Light-compatible;
no consequential contract amendment is needed. Existing baseline catalog is
valid and empty. Prior full and focused failures are retained in the existing
verification report; no ignored baseline is authorized.

## Planned requirement map
| Label | Required outcome | Detecting check | Initial disposition |
|---|---|---|---|
| R1 | Fresh DB supports all twelve vendor-name searches | Existing target presence, exclusion and result-code cases | Awaiting implementation |
| R2 | Setup/cleanup never edits or removes non-owned vendor rows | Exact required-row and decoy snapshots; owned IDs absent | Awaiting implementation |

Separate read-only review: not selected.
