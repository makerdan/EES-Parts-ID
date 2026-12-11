# Implementation Plan: Published Zone Editor routing

## Source Spec
- Spec: `docs/superpowers/specs/2026-12-04-zone-editor-production-routing-design.md`
- Approved by user: 2026-12-04.
- Pre-plan checks: approved spec exists; no placeholders; one routing/build fix;
  dependencies and ordered acceptance criteria are recorded below.

## Dependencies
- Existing Parts ID Node production server, pnpm, and sandbox Vite build.
- Existing Clerk public key/proxy build configuration; no new secrets or auth.
- Existing FGU admission and standard validation; no database migration.

## Tasks

### T001: Admit the approved implementation
- **Blocked by**: []
- **Files**: `.local/tasks/fix-desktop-zone-editor-navigation.md`
- **Details**: Provision with the task's existing retry key, export exact context,
  and check the sealed revision before implementation or workloads.
- **Done when**: Local admission and declaration checks succeed for standard.

### T002: Package and serve the existing admin tools
- **Blocked by**: [T001]
- **Files**: `artifacts/parts-id/scripts/build.js`,
  `artifacts/parts-id/scripts/build-admin-tools.js`,
  `artifacts/parts-id/server/serve.js`,
  `artifacts/parts-id/server/admin-tools-static.js`
- **Details**: Build sandbox into a dedicated static-build subdirectory using its
  existing Vite base and public Clerk config. Await build completion before
  publishing metadata. Serve `/__mockup` and descendants before Expo fallback;
  guard filesystem containment, missing assets and missing output. Retain the
  existing API proxy, native manifests, development routing and admin gates.
- **Done when**: Editor routes return admin-tools content and assets, never Expo.

### T003: Regression hardening — detect wrong-app production fallback
- **Blocked by**: [T002]
- **Files**: `artifacts/parts-id/__tests__/zoneEditorProductionRouting.test.ts`,
  `artifacts/parts-id/__tests__/zoneEditorAdminGuard.test.tsx`
- **Details**: Exercise the real HTTP server with separate Expo/editor fixtures.
  Check editor/deep-link/assets, absent output/assets, neighboring routes and
  native manifests. Test build orchestration and failure propagation. Retain
  Map admin/native assertions unchanged unless test setup needs adjustment.
- **Done when**: Focused tests pass and the required standard tier has a recorded
  terminal outcome. Failed or unverified checks are reported honestly.

### T004: Deliver bounded evidence
- **Blocked by**: [T003]
- **Files**: `.local/task-delivery/2486/handoff.md`
- **Details**: Record requirement mapping, admission, focused and tier outcomes,
  and deployment limits. No automatic publication or unrelated calibration repair.
- **Done when**: Results and remaining gaps are reported, with native completion
  used only when the governing completion requirements are satisfied.
