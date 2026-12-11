---
name: Warehouse corrected-SVG frame
description: Historical calibration and zone coordinates can refer to different frames of the corrected warehouse SVG.
---

The corrected warehouse floor plan has a visible frame around 3592×2457 and internally scales a larger drawing by roughly one half. Historical zone geometry in the development catalog can occupy the larger drawing frame, while three saved anchor pairs can be nearly identical points in the visible frame. A mathematically valid anchor solution is therefore not sufficient evidence that saved zone geometry aligns with the floor plan.

**Why:** A nearly identity anchor matrix projected most saved zone centers beyond the visible SVG, while the original-drawing scale projected all of them into it. Applying the saved anchors unconditionally led to zones appearing down and right of the aisles.

**How to apply:** Preserve stored geometry. When changing calibration or floor-plan loading, check the actual served SVG, zone coverage in its viewBox, and the transform of its drawing group together. Do not generalize a legacy-frame conversion to arbitrary uploads based on dimensions alone; an incompatible plan needs explicit admin feedback rather than an unverified placement.