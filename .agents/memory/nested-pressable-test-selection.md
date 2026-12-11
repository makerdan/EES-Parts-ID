---
name: Nested Pressable test selection
description: Avoid pressing an ancestor result card when a test intends to open a nested detail section.
---

In mounted result-card tests, scope the query to the intended card and select a nested control by its accessibility label. A text-based search for a nested label can match the outer result-card Pressable first because that parent contains all descendant text.

**Why:** The Search → Edit Part mounted test initially matched the outer result card when looking for “Part Details.” The card therefore never opened its nested inventory section, even though the updated OP/OQ summary was already visible. In this custom React Native test harness, `fireEvent.press` on the nested Part Details Pressable did not toggle the section; invoking that exact `onPress` inside `act` did.

**How to apply:** For nested result-card interactions, locate the `result-card-<id>` subtree, query the inner Pressable by `accessibilityLabel`, and assert that it reached the expanded state before checking its scoped inventory values. If `fireEvent.press` leaves the state unchanged in this harness, use the exact handler inside `act` rather than broadening the selector.
