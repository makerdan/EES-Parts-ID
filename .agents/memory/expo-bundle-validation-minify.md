---
name: Expo bundle validation minification tradeoff
description: Browser export validation gets faster on warm Metro runs with minification, but the first run can take longer.
---

For the Parts ID browser-boundary check, Expo's default minification preserved usable source maps and reduced the warm export wall time from about 18 seconds to about 14 seconds in a writable workspace. A cold run grew from about 32 seconds to about 38 seconds. Do not assume this optimization improves first-run performance.

**Why:** Metro's warm cache reduced the bundle phase substantially with minification, while the first minified build paid extra transformation cost. The source-map scan still ran on each newly exported bundle and found the same forbidden workspace sources in fixtures.

**How to apply:** Compare cold and warm timings separately when changing Expo browser validation. Never replace the real export with unverified cached output to improve cold performance.