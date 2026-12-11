---
name: KeyboardDoneInput platform tests
description: Testing iOS-only behavior in the Parts ID keyboard input wrapper.
---

In the Parts ID Jest harness, changing `Platform.OS` inside a test did not reliably make `KeyboardDoneInput` render its iOS accessory branch, even when loading the component after the change. A test that only sees the input is not evidence that the Done accessory was removed.

**Why:** Runtime platform reassignment did not control the platform value used by the wrapper's imported module.

**How to apply:** If testing the iOS-only accessory branch, establish a controlled React Native platform mock before loading `KeyboardDoneInput`. Test submit callback forwarding and the screen's search-input props independently when that mock is unavailable.
