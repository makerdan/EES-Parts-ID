# Implementation Plan: Show all saved photos while browsing parts

## Source Spec
- Spec file: `docs/superpowers/specs/2026-11-03-browse-all-saved-part-photos-design.md`
- Approved by user: 2026-11-03

## Pre-plan checklist
- [x] Located the user-approved spec.
- [x] Confirmed the spec contains no placeholders.
- [x] Confirmed this is one implementable unit across browse galleries and their component tests.
- [x] Identified no external services, new packages, environment variables, or database migrations.
- [x] Ordered implementation before regression tests that verify it.
- [x] Named regression tests that detect missing or misordered photo slots.

## Dependencies
- Existing `SearchResult` photo URL fields and `PhotoLightbox` component.
- Existing React Native Testing Library and Jest test setup.
- No new packages, services, environment variables, or migrations.

## Tasks

### T001: Build ordered photo entries for the part card gallery
- **Blocked by**: []
- **Files**: `artifacts/parts-id/components/ResultCard.tsx`
- **Details**: Include available photo slots 1–5 in slot order in the card preview and lightbox. Use each thumbnail URL when present, falling back to its full-size URL for the preview. Build the lightbox from full-size URLs with thumbnail fallback only when needed, without duplicating entries. Opening a slot must set the initial index to that slot's position in the filtered gallery. Preserve existing empty-gallery placeholder behavior.
- **Done when**: Available photo previews render in slot order, and tapping any one opens the ordered lightbox at the corresponding image.

### T002: Show additional photo slots in catalog picker results
- **Blocked by**: []
- **Files**: `artifacts/parts-id/components/CatalogPickerModal.tsx`
- **Details**: Render one preview for each available slot 1–5 using thumbnail-first fallback. Each preview opens the same ordered gallery at its corresponding slot. Give each preview an accessibility label identifying its photo number and catalog.
- **Done when**: Picker results can open and navigate every available photo, and each preview has a slot-specific accessibility label.

### T003: Regression hardening — catch missing, misordered, or inaccessible photo slots
- **Blocked by**: [T001, T002]
- **Files**: `artifacts/parts-id/__tests__/resultCardPhotoSlots.test.tsx`, `artifacts/parts-id/__tests__/catalogPickerPhotoSlots.test.tsx`
- **Details**: Assert that a five-slot part exposes previews and lightbox URIs in slots 1–5 order; tapping a later slot starts at its correct index; missing slots are omitted without index drift; thumbnail-only slots remain previewable; and accessibility labels identify each photo. Cover the catalog picker independently.
- **Done when**: Both focused test files pass with assertions that fail if a slot is omitted, reordered, opened at the wrong index, or given an indistinct accessibility label.

### T004: Run focused validation
- **Blocked by**: [T003]
- **Files**: None
- **Details**: Run the focused parts-id Jest tests for the changed components and any configured validation required for this task. Do not regenerate API code because the schema already contains slots 3–5.
- **Done when**: The focused tests and required validation complete successfully.
