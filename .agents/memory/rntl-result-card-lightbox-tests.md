---
name: ResultCard lightbox test observability
description: Test strategy for ResultCard photo selection when React Native Modal content is not discoverable in the outer component tree.
---

When a ResultCard photo press updates `PhotoLightbox`'s selected URI but the test renderer does not expose the nested Modal image nodes through the ResultCard root, assert the ordered photo data and filtered slot index at the component boundary. Keep actual lightbox navigation coverage in direct PhotoLightbox tests and verify a browse flow with a modal that the test harness can observe.

**Why:** In this workspace's custom React Native renderer, ResultCard and PhotoLightbox rerendered with the selected image, but querying the ResultCard tree returned no `rn-modal` or image nodes. The catalog picker modal did expose its nested lightbox nodes.

**How to apply:** For ResultCard gallery changes, test preview order and labels in the mounted card, test sparse slot-to-index mapping in the shared photo helper, and rely on direct PhotoLightbox navigation tests for previous/next behavior. Do not infer a runtime display failure from the missing nested nodes alone.
