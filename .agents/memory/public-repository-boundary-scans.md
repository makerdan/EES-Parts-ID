---
name: Public repository boundary scans
description: Durable implementation constraints for repository privacy guards
---

Repository-boundary scanners should distinguish real credential/data exposure
from test controls, generated bundles, package metadata, and source identifiers
such as storage keys. The scanner’s own file commonly contains deliberately
unsafe negative-control strings, so its live-tree content must be excluded
while its path remains checked. Reachable-history path listings can exceed
Node’s default child-process buffer and need an explicit bounded buffer.

**Why:** A broad regex produced false positives in normal tests, cache-key
constants, dependency metadata, and the scanner itself; the first complete
history listing also failed before producing a result.

**How to apply:** Keep checks narrowly focused on known credential formats,
synthetic test allowlists, and prohibited path classes. Use clearly synthetic
`test-*` values in credential-shaped fixtures because test files are still
scanned. Report historical private paths for owner-led purge rather than
treating current-tree deletion as history remediation.

Versioned package patch names that combine a package name, version number and
`.patch` extension can resemble email addresses to a simple detector. Confirm the
match is a filename or package reference, then phrase it without the email-shaped
token rather than weakening the scanner or suppressing the finding.

**Why:** A public-repository scan flagged a package patch filename as a
non-synthetic email even though the document contained no email address.

**How to apply:** Preserve the boundary scan, verify the matched text is a
package/version token, and use a readable package-plus-version description in
prose when the literal filename is not essential.

Release validation must also prove that the checkout contains the complete
history/ref set being claimed and that provider protection evidence is bound to
the exact revision under review; path-only history results and dated prose
markers are not release proof.

**Why:** A shallow CI checkout can make `rev-list --all` appear clean while
omitting older objects, and a checked-in protection snapshot can remain marked
verified after the repository revision changes.

**How to apply:** Fail closed on shallow/incomplete history before reporting
cleanliness, and compare repository, target SHA, policy, and permission context
when consuming retained provider evidence.

Git-command shims in history tests must buffer stdin once and forward it intact,
recognize both `git -C <repo>` and repository-cwd invocations, and allow large
stdout to drain before exiting. Otherwise tests can silently enumerate an empty
history, miss ref-enumeration failures, or truncate over-bound fixtures.

**Why:** A stream can only be consumed once, and immediate process exit can
truncate output larger than the pipe buffer; both behaviors made negative
controls fail for the wrong reason.

**How to apply:** When wrapping Git for `--stdin` or large-output cases, preserve
the original bytes, identify the target repository independently of invocation
style, and set the child exit code without bypassing stream flushing.