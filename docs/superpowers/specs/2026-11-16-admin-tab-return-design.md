# Return to the Admin Hub from the bottom tab

## Goal

When an administrator is inside an Admin section within the Admin tab, tapping
the bottom Admin tab returns to the Admin Hub.

## Current behavior

The bottom Admin tab is the `upload` route. Its Admin Hub and its sections are
different states of the same screen: the hub has no active section, while a
selected section is stored locally. Tapping the already-focused tab currently
does not clear that state.

## Design

Handle a press on the bottom Admin tab by resetting its active Admin section to
the hub state. Preserve current behavior when the Admin tab is not already
focused, and leave section back buttons, bottom-tab layout, authorization and
all other routes unchanged.

## Regression coverage

Add a UI-level regression test that enters an Admin section, presses the bottom
Admin tab, and confirms the Admin Hub is shown again. Keep existing Admin
navigation and access-control tests intact.

## Scope

This is an in-screen navigation change only. No data, API, authentication,
visual redesign, or navigation-stack restructure is included.
