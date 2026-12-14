---
name: RNTL 14 async fireEvent
description: React Native Testing Library 14 interaction helpers own asynchronous React act scopes.
---

Await every `fireEvent` interaction before starting another interaction, render, wait helper, timer advance, or cleanup.

**Why:** In React Native Testing Library 14, `fireEvent`, `fireEvent.press`, and `fireEvent.changeText` are asynchronous and await an internal `act()` call. Leaving one unawaited creates overlapping React 19 act scopes even when the event handler itself appears synchronous.

Timeout-callback tests should restore spies on `global.setTimeout` before calling `waitFor`; a partial timer spy can make RNTL report an inconsistent fake-timer environment.

In Parts ID mounted SearchScreen tests, React Native hosts are named `rn-view` and `rn-pressable`, not `View` and `Pressable`. Prefer accessibility labels for nested controls because a card-level Pressable's text includes its descendants. For ResultCard Back and Part Details controls, awaited `fireEvent.press` left state unchanged; directly invoke the host `onPress` inside `act` and pass a `stopPropagation` event.

**How to apply:** In React Native tests using this library version, use `await fireEvent.*(...)` directly. Do not wrap those calls in another async `act()`, and await observable asynchronous outcomes only after the event promise settles. Restore timer spies before using `waitFor`.

For the nested ResultCard controls described above, do not wrap `fireEvent` in `act`; invoke the selected host handler directly within `act` only when the interaction helper fails to update the state.