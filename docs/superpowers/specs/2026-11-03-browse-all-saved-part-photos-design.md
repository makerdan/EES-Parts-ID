# Show all saved photos while browsing parts

## Goal

Make every saved photo slot discoverable while browsing search results and catalog picker results. Keep current behavior for parts with only one or two photos and skip missing slots without changing the order of the remaining photos.

## Design

Use the existing photo lightbox and add each available photo in slot order (1–5) to its URI list. Tapping any preview opens the same ordered list at the tapped photo, so users can navigate the entire gallery. In the part card preview and catalog picker, render one preview for each available slot, using that slot's thumbnail URL when present and its full-size URL otherwise.

Use slot-numbered accessibility labels that identify the part catalog. Keep existing descriptive copy for slots 1 and 2 where it is already present; slots 3–5 use their photo numbers. Do not change the API schema: fields for full-size and thumbnail URLs for slots 3–5 are already defined.

## Error handling and compatibility

If a slot has neither a thumbnail nor a full-size URL, omit its preview and lightbox entry. Build full-size lightbox entries independently from thumbnails so a thumbnail-only slot remains visible but does not create a duplicate image. Preserve the existing placeholder when no browse preview is available.

## Verification and regression coverage

Extend the React Native component tests to prove:

- All five populated slots render in slot order and open a lightbox containing the ordered full-size photos.
- Tapping a later slot starts the lightbox at that photo.
- Missing slots are skipped without shifting a selected photo to the wrong full-size image.
- Thumbnail-only slots can be previewed.
- Accessibility labels distinguish each slot and identify its catalog.
- Catalog picker results expose the available additional previews and open the corresponding ordered gallery.

Run the focused component tests and the configured validation for this task.
