# Implementation Plan: Return to the Admin Hub from the bottom tab

## Source Spec
- Spec file: `docs/superpowers/specs/2026-11-16-admin-tab-return-design.md`
- Approved by user: 2026-11-16

## Dependencies
- Existing Expo Router tab navigation and React Native test setup.
- No new packages, services, environment variables, or migrations.

## Tasks

### T001: Reset the Admin section on bottom-tab press
- **Blocked by**: []
- **Files**: `artifacts/parts-id/app/(tabs)/upload.tsx`
- **Details**: Subscribe to the Admin route's `tabPress` event. When a section is
  active, call the existing section-selection path with `null` so the existing
  persistence behavior is preserved. Clean up the listener on unmount.
- **Done when**: Pressing the selected bottom Admin tab while a section is open
  returns to the Admin Hub without changing other tabs or authorization.

### T002: Regression hardening — catch Admin tab presses that leave a section open
- **Blocked by**: [T001]
- **Files**: `artifacts/parts-id/__tests__/adminNavRows.test.tsx`
- **Details**: Expose a test tab-press listener through the navigation mock,
  enter an Admin section, invoke the listener, and assert the Admin Hub is shown.
- **Done when**: The focused Admin navigation test passes and fails if the tab
  press no longer resets the active section.
