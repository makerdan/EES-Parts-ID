# Published Zone Editor routing

## Approved approach

Build the existing admin-tools application during Parts ID publishing and serve
its output under `/__mockup/` from the existing Parts ID production web server.
No separate application, artifact, deployment, or development service is added.

## Evidence

The published `/__mockup/zone-editor` URL returns the Parts ID HTML document.
The existing admin-tools application already owns `/zone-editor` under its
`/__mockup` router base, but currently has only development serving configured.
Changing the Map button URL alone cannot make the missing production output
available.

## Production build and routing

- Extend the existing Parts ID production build to build the existing admin-tools
  application with `/__mockup/` as its asset base.
- Place that output inside the existing deployment's static-build directory,
  separate from Expo web and native output.
- Supply the existing Clerk public configuration through the build environment;
  retain the existing admin-tools Clerk provider and admin gate unchanged.
- Resolve `/__mockup` and `/__mockup/*` before the Expo SPA fallback.
- Serve editor assets from their own directory. Client-side editor and sign-in
  routes receive the admin-tools document, not the Expo document.
- Missing editor output or missing static assets must return an explicit error,
  never an unrelated Parts ID page.
- Keep API proxying and native manifests/assets unchanged.

## Compatibility and scope

The Map action retains its current destination and native `Linking.openURL`
behavior. Existing admin-only button visibility and editor authorization are
unchanged. Development routing remains owned by the current sandbox workflow.
Zone editing, saving, map calibration, UI design, validation tiers, and budgets
are outside this fix. Publishing remains a separate user action.

## Regression hardening

Use the production HTTP server boundary to request
`/__mockup/zone-editor`, a nested sign-in route, and editor JavaScript/CSS assets.
Assert that responses come from the admin-tools output, not the Expo fixture.
Assert that missing editor output/assets do not fall through to Expo, and that
neighboring non-editor routes and native manifests retain existing behavior.
Check the build orchestration using the existing test harness or a bounded
fixture so a deployment cannot silently omit the editor build.

Retain the existing Map admin-visibility and native-link suite. Use the required
standard tier for behavior and regression coverage. Report unrelated failures
without hiding them or expanding scope. Authenticated editor operation is not
claimed verified by static serving tests.
