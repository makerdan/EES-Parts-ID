---
name: Replit pnpm launcher runtime
description: Replit can expose a current Node executable while the packaged pnpm launcher has an older Node interpreter in its shebang.
---

The Node process launched directly from PATH can differ from the Node interpreter
that runs the Replit-provided pnpm executable. Treat the runtime used by
validation child commands as the contract boundary, and do not interpret pnpm's
own engine warning as proof that the child `node` executable is wrong.

**Why:** The workspace exposed Node 24.13.0 on PATH while the pnpm launcher was
packaged with a Node 24.12.0 shebang, producing engine warnings during otherwise
correct validation.

**How to apply:** Keep an explicit runtime check in the validation tier that
compares the active child process with both `package.json` `engines.node` and
`.node-version`; use the diagnostic to distinguish an actual runtime mismatch
from a stale package-manager launcher.

The package engine declaration should be a bounded range that includes the
launcher’s compatible patch, while `.node-version` remains the exact patch
used by validation and GitHub.

**Why:** An exact package engine can make pnpm emit an unsupported-engine warning
for its own older interpreter even when the child `node` process is the pinned
version and all application checks are correct.

**How to apply:** Keep the lower bound within the supported Node major, cap the
range before the next major, and have the runtime checker verify both the range
and the exact `.node-version`/active-process match.

The Replit `nodejs-<major>` module may move to a later patch than the project's
exact `.node-version`, and its install wrapper may report that a major is
installed without providing the requested patch. A pinned root `node`
devDependency can make `pnpm run` resolve that exact binary first.

**Why:** The available Replit module exposed Node 24.22.1 while the repository's
validated patch remained 24.13.0, causing every tier to stop at the runtime
contract before reaching project checks.

**How to apply:** Check the actual child-process version before validation and
keep the user-selected exact pin. If the Replit module lacks that patch, use a
matching root `node` devDependency with platform-binary setup enabled, then
verify `pnpm exec node --version`. When the user selects a new patch, update
`.node-version` and its exact-version contract together; a bounded
`engines.node` range does not change the pin. Do not bypass the runtime gate or
change the pin merely to work around an unavailable patch; report the blocker
if no supported runtime is available.

**Why:** The user selected Node 24.13.0 as the intended pin after a runtime
mismatch blocked validation. A bounded package engine alone does not change
that exact choice.

PATH's `node` can itself be a pnpm-generated shell wrapper that forks the binary
instead of replacing itself. Shell `exec node ...` alone therefore does not
guarantee that signals reach the JavaScript process.

**Why:** A controlled hook interruption killed the wrapper while its JavaScript
child and temporary checkout remained alive.

**How to apply:** For an entrypoint that owns signal cleanup, resolve
`node -p process.execPath` and exec that binary, or supervise the full process
group. Test interruption against the installed launcher, not only a direct
binary fixture.
