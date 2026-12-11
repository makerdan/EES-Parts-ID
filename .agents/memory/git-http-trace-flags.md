---
name: Git HTTP trace flags
description: Avoid verbose request diagnostics during authenticated Git operations
---

During an authenticated Git push, setting `GIT_CURL_VERBOSE=0` and `GIT_TRACE=0`
still produced verbose HTTP diagnostics. Unset trace environment variables
instead of assuming the string `"0"` disables them.

**Why:** Verbose HTTP output creates needless exposure risk when credentials
are in use, even if Git ordinarily redacts authorization headers.

**How to apply:** For authenticated fetches and pushes, remove inherited Git
trace variables from the child environment and do not print full HTTP logs.