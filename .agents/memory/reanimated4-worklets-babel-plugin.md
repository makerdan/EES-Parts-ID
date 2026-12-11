---
name: Worklets transform ownership across Expo SDK upgrades
description: Older presets needed an explicit Worklets plugin; newer Expo presets own the transform. Inspect the installed preset before applying historical fixes.
---

## Rule
Reanimated needs the Worklets transform, but an explicit Babel plugin is not
universally required. Check the **installed** Expo preset before applying the
historical SDK 54 workaround. SDK 58's preset includes Worklets support.

```js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", ...]],
    plugins: ["react-native-worklets/plugin"],  // MUST be last
  };
};
```

**Why:** Reanimated 4 moved worklet transforms into `react-native-worklets`. Without this plugin, callbacks passed to `useAnimatedProps`/`useAnimatedStyle` are NOT transformed into worklets — they have no `__closure` or `__workletHash`. On web, Reanimated's `useAnimatedStyle` checks `isWorkletFunction(updater)` and, in `__DEV__` mode, throws a `ReanimatedError` when neither worklet transform nor an explicit deps array is present. This throw happens mid-hook-call, corrupting React's internal hook counter. On the error-boundary recovery render, React sees mismatched hook calls and throws "Invalid hook call" — attributed to the nearest ancestor component.

**How to apply:** On an SDK upgrade inspect preset transform ownership and avoid
duplicating its plugin. If the preset does not own the transform, explicitly
configure the Worklets plugin last. The example above describes that older case,
not a universal configuration requirement.

A worklet without captures can omit `__closure`; use a probe with an explicit
captured value when checking capture metadata. Babel's location/source metadata
also needs a real source file, not an invented filename.

**Why:** A valid newer-preset transform looked disabled when checked using a
capture-free probe; a nonexistent probe filename failed inside source metadata
generation rather than in the transform being tested.

**iOS vs web:** iOS is unaffected because the JSI native worklet runtime gracefully runs untransformed functions on the JS thread. Web has no JSI fallback.

**Belt-and-suspenders:** Also add `"use no memo"` to any sub-components in the same file that use Reanimated hooks (`useSharedValue`, `useAnimatedProps`, `useAnimatedStyle`) to prevent React Compiler interference.
