---
name: Glob and minimatch major compatibility
description: Preserve consumer API compatibility when overriding glob and minimatch to safer major versions.
---

Global safe-major overrides for `glob` and `minimatch` can change CommonJS exports from callable functions to objects with named functions. A transitive consumer may still rely on the old shape even when the new packages satisfy its declared range after an override.

**Why:** An older `test-exclude` release wrapped `require("glob")` with `util.promisify` and called `minimatch` directly. The workspace's safer major resolutions changed those exports and caused API-server coverage suites to fail during instrumentation, before the tests loaded.

**How to apply:** When raising global `glob` or `minimatch` floors, inspect legacy consumers in the resolved graph and update them to a maintained release that uses the named exports. Run the owning package's coverage command in addition to `pnpm audit`; a clean audit alone does not prove API compatibility.
