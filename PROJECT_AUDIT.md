# MH Orbs Business & Finance Club — Current Audit

## Status

The current work is on feature branch `feat/mh-orbs-frontend-foundation`. The repository contains a Svelte 5/Vite/JavaScript application at the root, with a CSS design system and componentized portal shell in `src/`. The root Vite base is `/Business-and-Finance-Club/`; production output is `dist/`.

`src/App.svelte` is a fail-closed build-mode selector. Unless `VITE_MH_ORBS_AUTH_ENABLED` is exactly `true`, the default build renders `PublicAccessShell.svelte` and does not load the authenticated shell/controller, perform an auth-session lookup, or make backend requests. Public routes other than Look Studio display truthful access-needed states; no member or financial data is faked or exposed. The flag chooses which client code is built, not who may access it, so it is not a security boundary.

The authenticated shell in `src/AuthenticatedApp.svelte` and DOM-bound Supabase controller in root `app.js` remain preserved for controlled opt-in builds. Only the literal `VITE_MH_ORBS_AUTH_ENABLED=true` selects that shell; it imports `app.js` after Svelte has rendered the existing portal IDs and `data-*` contracts. This retains the existing Auth, Supabase calls, server-authoritative financial behavior, and controller integration without changing the backend.

Look Studio now exists in the Svelte product under `src/features/look-studio/` and `src/pages/LookStudioPage.svelte`. It uses versioned browser-local persistence (`mh-orbs-product-look-studio:v1`), page overrides, presets, and CSS custom properties. The catalog has 14 unique styles, with Liquid Glass as the default. Appearance settings remain local to the browser and do not write to Supabase.

`business-finance-public/` remains a separate, unchanged no-login fictional preview. Its local demo state and preview Look Studio persistence are isolated from the authenticated product. The preview is included only as approved runtime files under `dist/business-finance-public/`; it is not a substitute for authenticated member state or authorization.

## Build and deployment

- `package.json` provides the root Vite/Svelte scripts: `dev`, `build`, `preview`, `test`, `check:artifact`, and `verify:build`.
- `npm run verify:build` passes after a clean `npm ci` install.
- The artifact validator enforces the project base path, follows emitted JavaScript module imports and CSS asset references, and closes the product asset tree over referenced files. It rejects unreferenced files, directories, symlinks, documentation, tests, legacy Functions files, Supabase SQL/migrations, and other repository-only content.
- `.github/workflows/static.yml` tests the application and preview, tests legacy Functions logic, builds and validates `dist/`, uploads only that artifact, and deploys only when the ref is `main`. No feature-branch deployment is permitted by the workflow guard.
- GitHub Pages preview is public. A private repository, unlisted URL, `noindex`, or hidden UI is not access control.

## Verification

The latest local verification passed 113 tests across three suites: 92 root tests, 15 `business-finance-public/` preview tests, and 6 legacy Functions tests. The root suite includes a mounted-client check for public navigation, local Look Studio persistence, and zero network/auth-storage activity, plus build checks that only the literal `VITE_MH_ORBS_AUTH_ENABLED=true` enables authenticated output. `npm run verify:build` also passed; the production artifact validator accepted the project-base asset tree and six approved preview runtime files while excluding repository-only content.

The final local browser pass checked the public shell at 390, 768, and 1366 pixels. It found no horizontal overflow or undersized targets; the mobile footer clears the fixed navigation; contrast, keyboard focus, reduced-motion checks, Liquid Glass default, and the 14-style catalog passed. See `QA_CHECKLIST.md` for detailed route, persistence, network, and viewport evidence. The preview did not emulate a device-specific physical safe-area inset.

## Preserved warnings and release gates

1. **No backend changes are authorized for this refactor.** Do not change Supabase schema, migrations, RPCs, RLS, Auth configuration, Firebase/Functions scaffolding, or production data. Do not push, deploy, or make `main` changes as part of this work.
2. **No-login surfaces must not contain fake or live member data.** The public preview must remain clearly fictional and browser-local; authenticated member and financial state must remain Supabase-backed and server-authoritative.
3. **Owner-only access remains a release blocker.** The owner-only server-side access gate is not established merely by a private repository, hidden signup, unlisted URL, or frontend behavior. It must be enforced and verified server-side before an authenticated public release.
4. **Supabase Auth redirect correctness remains a release blocker.** Verify the exact production origin and confirmation/recovery redirects in the live Supabase Auth configuration before a future host change or public release.
5. **The public GitHub Pages preview remains publicly readable.** Treat everything shipped in the curated artifact as public, and do not place secrets, private source, migrations, tests, or sensitive data in it.

The public-default shell is verified for the latest local build, artifact, automated-test, and final browser runs; QA status is recorded in `QA_CHECKLIST.md`. Remaining release gates are the owner-only server-side access policy and its verification, correct Supabase Auth redirects for the chosen production origin, live Auth/database verification, and any future authorized deployment decision. No live backend or production settings were changed.
