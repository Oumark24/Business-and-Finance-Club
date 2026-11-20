# MH Orbs Project Audit

## Executive summary

The repository contains two materially different frontends. The real member portal is a Supabase-backed application in root `app.js` plus its portal shell and styles. The current root `index.html` on `main` redirects to `business-finance-public/`, a separate no-login fictional preview that uses local browser state and no backend. Look Studio currently exists only in that preview. Replacing the root redirect changes what the public Pages URL serves, so this work is isolated to a feature branch and will not be deployed or merged to `main` in this task.

The authenticated product already has meaningful server-side security and finance behavior. The frontend refactor must preserve its DOM contracts and Supabase calls; the database, RPCs, RLS, and Firebase scaffold are not migration targets.

The owner intends to be the only authenticated user during development, but the existing app exposes self-service student registration and the project includes verified-email member provisioning. Owner-only access is not established by the frontend. This refactor will not change backend policies or be deployed; the authenticated product must not be made public until owner-only access is explicitly enforced and tested server-side.

## Current architecture and file inventory

- **`index.html`** — an 18-line meta refresh to `business-finance-public/`; it does not currently load the real portal.
- **`app.js`** — the 1,618-line Supabase portal controller. It creates the browser client with a publishable key, handles auth/session state, role-gated navigation, data loading, UI rendering, and member actions. It is tightly coupled to element IDs and `data-*` attributes in the full portal shell.
- **`styles.css`** — the existing portal stylesheet (596 lines); it defines the incumbent dark/navy and warm-accent visual system and responsive rules.
- **`business-finance-public/`** — the page currently reached from the root. Its `app.js`, `demo-role.js`, and `look-studio.js` provide fictional browser-local state; its `public-entry.test.mjs` verifies it does not initialize Firebase/Supabase or call network APIs. Keep this surface isolated and preserve its fictional-data notice.
- **`business-finance-public/look-studio.js` / `look-studio.css`** — localStorage-backed preview customization with 3 palettes, 3 appearance modes, 3 background-art choices, and a 12-item saved gallery. It is explicitly preview-only today; it has no authenticated-product persistence or page overrides.
- **`supabase/migrations/` and `supabase/tests/database/`** — ordered schema/security migrations and rollback-only SQL tests for wallet/ledger, investing, proposals, savings goals, verified-email provisioning, and admin role controls.
- **Firebase files and `functions/`** — legacy emulator scaffolding. Actual product use is unverified; it is not safe to delete based on this audit.
- **`.github/workflows/static.yml`** — runs only preview tests and uploads the entire repository to GitHub Pages. The repository also has `_headers`, but that file does not configure headers on GitHub Pages.
- **`assets/fonts/`** — locally bundled DM Sans font files; retain them for offline and predictable typography.

No root `package.json` or frontend build exists. The baseline preview suite passed 15 tests; the legacy Functions suite passed 6 tests. Supabase SQL tests and browser/device QA were not run during the audit.

## Existing features to preserve

The authenticated source implements email/password auth with verified-email provisioning, a ledger-derived wallet and savings balance, atomic/idempotent transfer and account-move RPCs, member-owned savings-goal metadata, a fixed synthetic classroom market with server-validated trades, member-owned proposal intake, member-scoped Activity, read-only Profile, and same-club Admin member/role controls with server-side protections. The client must not gain direct writes to balances, ledger rows, positions, orders, quotes, or roles. Look Studio is the only feature missing from the authenticated source; its current local-storage implementation is not a backend feature.

## Duplicated functionality

The root Supabase controller and the public preview have overlapping navigation and page concepts, but different data and trust models. The preview's local fixtures and role switcher are not substitutes for Supabase member state or authorization. The preview copies Overview, Savings, Investing, Business, Activity, Profile, and Admin concepts, while Look Studio is only in the preview. Client validation also duplicates database validation by design; server validation remains authoritative.

The full portal shell exists in the separate Look Studio branch, while `main` currently has only a redirect at the root. That shell has the IDs and `data-*` contracts the Supabase controller expects, but it requires review before being adopted. It includes some copy and icon markup that should not be carried into the actual product unchanged.

## UI/UX and quality problems

- The public root and the README's prior Netlify description do not describe the same deployed entrypoint.
- The GitHub Pages workflow currently exposes the entire repository as static content instead of a curated build artifact; database test/scaffold files are not needed on the served site.
- Netlify-style `_headers` are not enforced by GitHub Pages, so their CSP/security directives do not protect the current Pages URL.
- The preview mobile drawer lacks some of the authenticated controller's inert/focus restoration behavior; porting it as-is could regress keyboard access.
- The former authenticated shell's linked `styles.css` applies a light transit-wayfinding theme over older inline dark styles, while Look Studio has a separate liquid-glass system. This split leaves no canonical visual direction; the user-selected Liquid Glass system should guide the product, with its existing local palette and art controls.
- The narrow-screen dashboard header can crowd a long club/member name; market tables rely on horizontal scrolling; long Activity titles are ellipsized; goals are capped without an obvious pagination path; and proposal load failures are coupled to other view state.
- The current UI tests are mostly source/logic checks. There is no root Vite build or browser smoke test.

## Unused files and safe-deletion review

No application or backend file is confirmed safe to delete. The root controller is not reached by the current redirect but is still the canonical authenticated feature source. The Firebase scaffold is legacy but its use has not been disproved. The separate preview is the live root target and must remain. `_headers` is ineffective on GitHub Pages, but it may still serve a future Netlify/Cloudflare deployment, so it is retained pending a hosting decision. No obsolete dependency list exists at the repository root to audit.

## Proposed architecture

Use **Svelte 5 + Vite + JavaScript + CSS**, as preferred in the user's brief. Build a componentized Svelte shell and page markup while preserving the existing Supabase controller and its server calls. Mount the controller only after Svelte has rendered all required DOM IDs. Keep the preview in `business-finance-public/` as a separate static surface and copy only its runtime assets into the built artifact. Use the official, tree-shakeable Lucide Svelte package for the actual product UI.

Use query-based page state (`?page=savings`) rather than hash routes: the existing Supabase auth flow reads `type` and tokens from the URL hash, so using the hash for app navigation would collide with auth callbacks. Build only to `dist/` and keep the GitHub Pages URL/subpath configuration; the workflow remains restricted to `main`. No deployment, backend change, hosting migration, or public data exposure is part of this work.

Look Studio 2.0 will be a real appearance editor in the authenticated product, using CSS custom properties and versioned browser-local storage. It will support the 14 styles listed in the user's spec, independent light/dark/system mode, global settings, page overrides, advanced controls, and local presets. It will not write preferences to Supabase.

## Migration risks

1. The existing controller assumes a precise DOM and timing; omitting or renaming any selector can break auth, data loading, or actions.
2. Supabase uses URL hash values for auth callbacks; hash-based page routing is unsafe.
3. The public Pages URL is readable without signing in even though the repository is private; unlisted/noindex is not access control.
4. Copying preview state or demo-role controls into the actual portal could replace real server state or confuse authorization.
5. Publishing the whole repository unnecessarily exposes source, migrations, and tests. The build artifact should contain only the app and the separately isolated preview.
6. GitHub Pages does not apply `_headers`; custom response headers need a separate hosting decision.
7. Database tests require an approved disposable/local Supabase instance and must not run against production.
8. The existing self-service student signup does not meet the owner's owner-only requirement. A private repository, hidden signup button, unlisted URL, or `noindex` is not an authorization control; server-side policy must be restricted and verified before any authenticated public release.
9. The README records Supabase confirmation/recovery redirects on the former Netlify origin. Verify the live Auth settings and add the exact chosen production origin before a future host change; changing this backend configuration is outside the current frontend task.

## External references

- [Vite static deployment guide](https://vite.dev/guide/static-deploy) confirms that a project-site build needs the repository path as `base`, produces `dist` by default, and can be deployed through a GitHub Actions artifact.
- [Svelte 5 `onMount` lifecycle](https://svelte.dev/docs/svelte/lifecycle-hooks) confirms the callback runs after the component is mounted, allowing the existing DOM-bound controller to load only after its shell exists.
- [Lucide Svelte package guide](https://lucide.dev/guide/packages/lucide-svelte) documents `@lucide/svelte` for Svelte 5 and direct icon imports so unused icons are tree-shaken.
