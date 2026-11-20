# MH Orbs QA Checklist

**Scope:** Canonical Svelte/Vite application at the GitHub Pages root in GitHub `main`. Verification used a fresh read-only clone of the GitHub revision; project files were edited only through one-file GitHub commits. The default public build stays unauthenticated. The Pages deploy action is held, so the existing published site remains unchanged. No Supabase settings, migrations, or production data were changed.

## Automated checks completed

- [x] `npm test` — 95/95 root/product tests and 15/15 isolated preview regression tests passed.
- [x] `npm --prefix functions test` — 6/6 preserved legacy Functions logic tests passed.
- [x] `npm run verify:build` — Vite production build and artifact validation passed. Output contains only `index.html` and `assets/`; the generated JavaScript, CSS, and two font assets use `/Business-and-Finance-Club/`. The retired preview and repository-only files are excluded.
- [x] Product tests verify the default public shell mounts the real app, has no auth form or backend requests, preserves all eight routes, and keeps the authenticated controller behind the explicit build flag.
- [x] Auth callback regression test confirms signup confirmation and password recovery use Vite's base URL, which resolves on Pages to `https://oumark24.github.io/Business-and-Finance-Club/`.
- [x] Navigation/history, financial idempotency/failure behavior, DOM/controller contracts, 14 Look Studio styles, independent color mode, page overrides, local persistence, presets, and strict artifact paths are covered by automated tests.

## Responsive and accessibility evidence

- [x] Previously recorded local browser QA for the same public shell at 390px, 768px, and 1366px: no ordinary horizontal overflow; mobile bottom navigation/footer clearance; four primary mobile routes and accessible More drawer; keyboard skip link and visible focus; WCAG AA contrast checks; reduced-motion checks; all eight routes and Look Studio.
- [ ] Re-run a visual browser pass against the newly mounted root bundle before treating the new Pages deployment as release-verified. The component shell is unchanged, but this exact root build has not been checked on the live Pages URL.
- [ ] Verify real device safe-area behavior on a phone; the prior browser preview did not emulate a device-specific physical safe-area inset.

## Deployment and Auth gates — outstanding

- [ ] Keep the GitHub Pages deploy action held until the owner approves changing the existing live page and the release gates below are resolved. The existing published site remains the prior fictional preview; the Svelte app has not been deployed.
- [ ] Add the exact Pages callback URI `https://oumark24.github.io/Business-and-Finance-Club/` to Supabase Auth's allowed redirect URLs before enabling signup verification and password recovery on Pages. The current allowlist does not include it. No Supabase setting was changed.
- [ ] Establish and verify a separate server-side owner-only access policy before any authenticated public release. `noindex`, an unlisted URL, or the Vite build flag is not access control.
- [ ] Verify the production Supabase Auth Site URL and confirmation/recovery redirects after the owner authorizes any backend settings change.
- [ ] Run SQL/database tests only against a disposable local Supabase database with a trusted database owner; they were not run here.
- [ ] After authorization, test the actual deployed Pages site for root loading, routing, Auth callback behavior, responsive layout, browser console/network errors, and the deployed artifact.
