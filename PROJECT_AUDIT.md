# MH Orbs — Project Audit

## Current product source

GitHub `main` now treats the existing Svelte 5/Vite application as canonical. The root `index.html` mounts `src/main.js`, and Vite keeps the GitHub Pages project base `/Business-and-Finance-Club/`. The app uses JavaScript, CSS, Lucide, and the existing Supabase integration; no backend/schema work was made.

The default build remains fail-closed: unless `VITE_MH_ORBS_AUTH_ENABLED` is exactly `true`, `src/App.svelte` mounts `PublicAccessShell.svelte`. The public shell does not load auth, Supabase, member records, or financial data. It preserves all eight product areas—Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio—with truthful access-needed states rather than fake balances or activity. The build flag is not an authorization boundary.

The authenticated application and root `app.js` controller remain preserved for controlled builds. Existing Supabase Auth, ledger-backed transfer/move/trade operations, savings goals, proposal intake, activity, profiles, and guarded admin role management are unchanged except that signup and recovery callbacks now resolve through Vite's `BASE_URL`. Look Studio remains the product implementation: 14 styles, independent color mode, page overrides, versioned local persistence, and named presets. It does not write to Supabase.

The old `business-finance-public/` preview source and its regression suite remain in the repository, but they are no longer the canonical root and are no longer copied into production output. This avoids a destructive removal of its source while ensuring the Pages artifact contains only the product app and built assets.

## Build, deployment, and live site

`npm run build` runs Vite only. `scripts/check-build-artifact.mjs` requires exactly `index.html` and `assets/` at the output root, verifies the Pages base, noindex metadata, and emitted app bundles, rejects symlinks, and excludes repository-only files and the fictional preview. `_headers` is retained for host compatibility, but GitHub Pages does not apply arbitrary host-specific headers; it is not relied on as the access control layer.

The GitHub Actions workflow continues to test and build `main`, but the deploy action is intentionally held. The existing published GitHub Pages deployment was not replaced; it remains the previously published fictional preview. The canonical Svelte build has not been deployed or live-browser-tested. Keep this hold until an explicit release decision and Auth gates are resolved.

## Verification

On the latest audited GitHub revision:

- `npm test` passed: 95 root/product tests and 15 archived preview regression tests.
- `npm --prefix functions test` passed: 6 preserved legacy Functions tests.
- `npm run verify:build` passed: Vite generated `dist/index.html` and four assets (two DM Sans font files, compiled CSS, and the JavaScript app bundle); the Pages artifact validator passed.
- Tests cover all public routes, the no-network public shell, auth-gated build mode, navigation/history, Look Studio catalog/persistence/page overrides/presets, financial request idempotency and failures, existing controller DOM contracts, Pages base paths, and strict build-artifact contents.
- The existing local browser QA evidence covers the public shell at 390px, 768px, and 1366px, keyboard focus, contrast, reduced motion, and mobile navigation. The new root bundle has only automated build/artifact verification so far; it has not been checked on the live Pages deployment.

No Supabase migrations, live Auth settings, production records, roles, balances, or transactions were changed. SQL/database integration tests were not run against a live or disposable database during this work.

## Outstanding release gates

1. **Supabase Auth redirect:** the exact callback URI required for the GitHub Pages project is `https://oumark24.github.io/Business-and-Finance-Club/`. The existing allowlist is known not to include this Pages URI. The frontend now composes email confirmation and password recovery targets from `BASE_URL`, but those flows cannot reliably return to Pages until the exact URI is authorized in Supabase. No backend/Auth setting was changed.
2. **Server-side access policy:** the authenticated public release remains blocked until owner-only access enforcement is established and verified server-side. `noindex`, an unlisted URL, the public-shell fallback, or the Vite build flag does not provide authorization.
3. **Release testing:** after authorization, run a live Pages verification for root loading, route navigation, Auth callback behavior, responsive layout, console/network errors, and confirm the correct Pages artifact is deployed. Do not enable the authenticated build before those gates pass.
