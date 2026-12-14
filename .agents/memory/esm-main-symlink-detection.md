---
name: ESM main-module detection through symlinks
description: Why CLI entry checks must compare real paths when a module can be reached through a symlinked directory.
---

Compare `realpathSync(process.argv[1])` with `realpathSync(fileURLToPath(import.meta.url))` in ESM CLI entry checks. Node resolves `import.meta.url` to the real path, so a plain `resolve(argv[1])` comparison is false through a symlink and the CLI body silently never runs (exit 0, no output).

**Why:** A skipped entrypoint looks like a successful check.

**How to apply:** Any shell wrapper that delegates to a Node CLI should also require a positive success marker before treating exit 0 as a decision.
