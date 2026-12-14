---
name: Workspace compiler peer leakage
description: Package-local TypeScript executables can change through auto-installed peers despite an unchanged root compiler.
---

When introducing a different compiler version in one workspace package, inspect
the executable selected inside siblings as well as their resolved module version.
An unchanged sibling that relies on implicit peer installation may need a direct
development dependency on its existing compiler.

**Why:** During the mobile SDK upgrade, the root compiler and the API's
`require("typescript")` still resolved to the older version, but pnpm's API-local
`tsc` shim selected the newer compiler through auto-installed peers. A direct
development dependency preserved the API's existing toolchain without changing
server configuration or suppressing new compiler diagnostics.

**How to apply:** Check package-local `which tsc` and `tsc --version`, not merely
the root manifest or `require` resolution. Keep deliberate mixed compiler
versions scoped; do not silence deprecations in an otherwise unchanged package
just to accommodate accidental executable leakage.
