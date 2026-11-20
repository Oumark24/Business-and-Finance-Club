# MH Orbs Frontend Foundation Implementation Plan

> **For agentic workers:** This work is being executed inline by the current agent. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a componentized Svelte 5/Vite frontend for the real MH Orbs product while preserving the Supabase controller, integrating local-only Look Studio, and keeping the live no-login preview unchanged.
**Architecture:** Svelte owns the shell and page markup; the existing Supabase controller remains the behavior source of truth and is loaded only after Svelte mounts its DOM. Query-based page state avoids collisions with Supabase auth fragments. Look Studio uses versioned localStorage and CSS custom properties; the existing fictional preview remains separate.
**Tech Stack:** Svelte 5, Vite, JavaScript, CSS, `@supabase/supabase-js`, `@lucide/svelte` for component icons, `lucide` for controller-rendered icons, Node's built-in test runner, Playwright MCP for browser QA.
**Spec:** `docs/superpowers/specs/2026-11-19-mh-orbs-frontend-foundation-design.md`

## Global Constraints

- Use Svelte 5 + Vite + JavaScript + CSS; preserve existing Supabase behavior and backend security.
- Do not change migrations, RLS policies, RPCs, Firebase scaffolding, or real member data.
- Do not publish this refactor, merge to `main`, or change the active public no-login fictional preview during this task.
- Keep the actual product free of “demo”/“sample” wording; retain an explicit fictional-data disclosure on the separate preview.
- Preserve all DOM IDs and `data-*` selectors used by `app.js`; load it only after mount.
- Use `?page=<id>` and preserve query/hash values used by Supabase auth callbacks.
- Look Studio supports the 14 requested styles, independent light/dark/system mode, global settings, per-page overrides, safe local persistence, and local preset management.
- Use local DM Sans, the existing dark/navy + warm gold starting direction, and the Lucide icon family; do not introduce remote fonts or imagery.
- Vite builds to `dist/` with base `/Business-and-Finance-Club/`; publish only `dist`, keep workflow triggers `main`-only, and do not claim GitHub Pages enforces `_headers`.
- Treat the URL as publicly readable; never add real or fabricated account records to the no-login preview.
- Owner-only authenticated access is not currently enforced: the existing app offers student self-signup. Do not expose the authenticated root publicly until owner-only access is enforced and tested server-side in a separate backend change; this plan does not implement frontend-only gating as security.

## Review Focus

1. **Malformed or version-mismatched localStorage** — Look Studio must validate and safely fall back to default preferences without crashing; pin this in `look-studio.test.mjs`.
2. **Unavailable localStorage (privacy mode/quota/security exception)** — the product remains usable with in-memory defaults and a non-blocking status; pin this in `look-studio.test.mjs`.
3. **Supabase auth query/hash plus direct page selection** — loading `?page=savings&type=recovery#access_token=...` must retain all parameters and the auth hash; pin this in `page-routes.test.mjs` and browser smoke.
4. **Unauthenticated direct navigation to Admin** — direct `?page=admin` must never reveal admin/member content without the existing authenticated role gate; pin this in the browser smoke and route guard test.
5. **320px viewport with reduced motion** — no document-level horizontal overflow, controls remain operable, and motion is reduced; pin this in the responsive browser checks.

---

### Task 1: Build scaffold and route-state core

**Files:**
- Create: `package.json`, `package-lock.json`, `vite.config.js`, `index.html`, `.env.example` only if an env-based public config is actually needed, `src/main.js`, `src/lib/page-routes.js`, `tests/page-routes.test.mjs`, `tests/copy-preview.test.mjs`, `scripts/copy-preview.mjs`
- Modify: `.gitignore`, `business-finance-public/tests/public-entry.test.mjs`, `README.md`
- Preserve: `business-finance-public/` runtime source, root `app.js` behavior, Supabase migrations/functions

**Interfaces:**
- `pageFromUrl(input: string | URL): string` — returns a known page ID or `overview`.
- `urlWithPage(input: string | URL, pageId: string): string` — updates only the `page` query value and preserves other query values plus the hash.
- `mountPageRouter({ root, onPageChange }): () => void` — listens for navigation and `popstate`, returning cleanup.
- `scripts/copy-preview.mjs` copies only the existing preview's runtime files into `dist/business-finance-public/`.

- [x] **Step 1: Write failing route and copy-isolation tests.** Test known/unknown page values, unrelated query parameters, duplicate `page` entries, auth callback `type` and hash preservation, and direct route refresh inputs with literal URLs. The copy test must prove only the six runtime preview files are copied, excluding package/docs/tests.
- [x] **Step 2: Run route/copy tests and confirm feature-missing assertion failures.** Run `node --test tests/page-routes.test.mjs tests/copy-preview.test.mjs`; failures must be behavior assertions for absent exports, not syntax or import errors.
- [x] **Step 3: Update the preview-entry contract test.** Require the root build entry to be the product app (not a meta refresh) while preserving preview no-network/no-Supabase assertions; run the test and confirm it fails against the current root.
- [x] **Step 4: Add the Vite/package scaffold and minimal route functions.** Set Vite `base` to `/Business-and-Finance-Club/`, `outDir` to `dist`, and project Node support to `^22.12.0 || >=24` (the chosen Node 22 LTS and 24+ lines; Vite 8 itself supports `^20.19.0 || >=22.12.0`). Use only the Supabase client package already required by the existing source plus Svelte/Vite/Lucide dependencies.
- [x] **Step 5: Run route, copy-isolation, and preview tests.** `node --test tests/page-routes.test.mjs tests/copy-preview.test.mjs` and `npm --prefix business-finance-public test` must pass.
- [x] **Step 6: Commit.** Commit only the build scaffold, route module/tests, and docs updated by this task.

### Task 2: Svelte shell and existing portal DOM contract

**Files:**
- Create: `src/App.svelte`, `src/components/Icon.svelte`, `src/components/TopBar.svelte`, `src/components/SideNavigation.svelte`, `src/components/MobileBottomNavigation.svelte`, `src/components/AppFooter.svelte`, `src/pages/AuthPage.svelte`, `src/pages/OverviewPage.svelte`, `src/pages/SavingsPage.svelte`, `src/pages/InvestingPage.svelte`, `src/pages/BusinessPage.svelte`, `src/pages/ActivityPage.svelte`, `src/pages/ProfilePage.svelte`, `src/pages/AdminPage.svelte`, `tests/portal-shell.test.mjs`, `tests/controller-navigation.test.mjs`
- Modify: `package.json`, `package-lock.json`, and `app.js` for the Supabase/Lucide package imports, page-router integration, controller-rendered Lucide icons, and accessible mobile-nav state synchronization; add root appearance defaults in `index.html` and stylesheet imports in `src/main.js`. Add `happy-dom` as a dev-only dependency for exercising the real controller against a DOM with a fake, read-only Supabase boundary. Do not alter auth, feature, RPC, or Supabase call semantics.

**Interfaces:**
- `App.svelte` mounts the full shell and, in `onMount`, dynamically imports the existing `app.js` after all selector targets are in the DOM.
- `Icon.svelte` accepts `{ name, size = 18, strokeWidth = 1.8, label = undefined }` and renders only mapped Lucide icons.
- Every existing `data-portal-page` page ID and controller-consumed `id` is preserved exactly.

- [x] **Step 1: Write failing shell contract tests.** Enumerate literal `$('<id>')` selectors and expected `data-portal-*` contracts from the real controller; render the Svelte shell and assert each required target exists, auth markup is present, the five-item mobile navigation has four primary routes plus More, and actual-product copy has no demo/sample label. Build the production bundle and assert the existing admin RPC marker is bundled with no remote Supabase module URL.
- [x] **Step 2: Run the shell contract test and confirm it fails** on missing shell targets/mobile navigation and the still-unbundled controller, not on compilation or import setup.
- [x] **Step 2a: Write and run a controller behavior test RED.** In `tests/controller-navigation.test.mjs`, mount the real Svelte shell in `happy-dom`, intercept only the external Supabase client with a read-only member fixture and empty data reads, then execute `app.js`. Assert `?page=activity` selects Activity after membership resolves without deleting the auth callback hash, selecting Savings updates the query route, and opening/closing More's mobile drawer synchronizes `aria-expanded`, `inert`/`aria-hidden`, Escape dismissal, and focus return. Run `node --test tests/controller-navigation.test.mjs`; the baseline fails on all three assertions for route selection, URL synchronization, and bottom-navigation inert state, not on test setup or Supabase access.
- [x] **Step 3: Build the accessible shell and page components.** Port the reviewed portal markup without synthetic records; preserve status/empty states, tabular financial values, IDs, labels, and `aria-live` messages. Add a five-item mobile bottom nav with More linked to the existing drawer and keep secondary pages in the accessible drawer. Import the root stylesheet only as a layout migration bridge, then load Look Studio CSS after it so the selected night/orbital/aurora tokens override the light transit palette; Task 4 replaces both legacy stylesheets with shared product tokens. Admin tabpanels use accessible generic containers, and focused compiler checks cover the Svelte warning regressions.
- [x] **Step 4: Load the existing controller after mount.** Keep all existing Supabase, feature, and RPC behavior intact; replace the CDN Supabase import with the installed package, integrate `mountPageRouter` without using the hash, and render controller-created activity icons from the Lucide core package. Synchronize drawer aria-expanded state, focus return, and direct page selection.
- [x] **Step 5: Run the shell and controller contract tests plus the full Node/preview tests.** Confirm every controller selector exists, query routing preserves auth fragments, mobile navigation releases focus/inert state on close, and all existing preview tests remain green.
- [x] **Step 6: Commit.** Commit the Svelte shell, pages, icon wrapper, controller adapter adjustment, and tests.

### Task 3: Look Studio preferences and persistence

**Files:**
- Create: `src/features/look-studio/catalog.js`, `src/features/look-studio/store.js`, `src/features/look-studio/apply.js`, `src/features/look-studio/controller.js`, `src/pages/LookStudioPage.svelte`, `tests/look-studio.test.mjs`
- Modify: `app.js` (portal route allowlist only), `src/App.svelte`, `src/lib/page-routes.js`, `src/components/SideNavigation.svelte`, `tests/page-routes.test.mjs`, `tests/portal-shell.test.mjs`, and `tests/controller-navigation.test.mjs`
- Preserve: `business-finance-public/look-studio.js` and its tests/behavior

**Interfaces:**
- `STYLE_CATALOG` contains the 14 named styles exactly as the spec lists them.
- `loadPreferences(storage)` returns validated versioned preferences or safe defaults.
- `savePreferences(preferences, storage)` returns `{ ok, preferences, error? }` without throwing on storage failures.
- `resolvePagePreferences(preferences, pageId)` merges one optional page override over global settings.
- `savePreset(preferences, name)`, `duplicatePreset(preferences, presetId, name)`, and `removePreset(preferences, presetId)` return new preferences without mutating input.
- `applyPreferences(root, preferences, pageId)` writes only approved CSS variables and `data-*` attributes.
- `mountLookStudio({ root, storage, matchMedia })` wires controls and returns cleanup.

- [x] **Step 1: Write failing Look Studio tests.** Pin the exact 14 styles, default fallback, corrupt JSON, unknown schema version, storage access exceptions, global-vs-page override merging, mode independence, safe custom colors/contrast, preset create/duplicate/delete, and persistence isolation from preview storage.
- [x] **Step 2: Run `node --test tests/look-studio.test.mjs` and verify intended failures** caused by the missing feature module, not syntax errors in the test.
- [x] **Step 3: Implement the catalog and pure preference/preset functions.** Store only validated appearance data in a versioned product-specific key; use literals in expected test fixtures.
- [x] **Step 4: Implement style application and controller.** Respect system preference changes, avoid backend writes, and show a non-blocking state if storage is unavailable.
- [x] **Step 5: Add the Look Studio page and route; run its tests and full unit suite.** Verify all 14 style buttons, independent mode selection, page override reset, and preset controls.
- [x] **Step 6: Commit.** Commit the feature module, page, and tests.

### Task 4: Design system, responsive polish, and accessibility

**Files:**
- Create: `src/styles/tokens.css`, `src/styles/base.css`, `src/styles/shell.css`, `src/styles/components.css`, `src/styles/pages.css`, `src/styles/look-studio.css`, `src/styles/responsive.css`, `src/styles/accessibility.css`, `tests/design-system.test.mjs`, `tests/browser/qa-checks.mjs`
- Modify: `src/main.js`, component/page markup, and `src/features/look-studio/apply.js` only as needed to wire approved design tokens
- Modify: `tests/controller-navigation.test.mjs` and `tests/portal-shell.test.mjs` so their concurrent Vite SSR fixtures use isolated temporary optimizer caches.

**Interfaces:**
- CSS tokens use semantic custom properties for surface, text, border, accent, spacing/density, radius, blur/lighting, and motion.
- The default theme keeps the incumbent dark/navy + warm-gold direction and local DM Sans; user customizations apply through the same tokens.

- [x] **Step 1: Write browser-level responsive/accessibility checks.** At widths 320, 390, 768, and desktop, inspect real rendered text contrast, body overflow, accessible control names, keyboard-visible focus, reduced motion, and whether every Look Studio style changes the rendered surface. Keep the checks runnable in the existing Playwright MCP browser without adding a Playwright package.
- [x] **Step 2: Run the checks and record the actual baseline failures.** The current shell is styled, not a placeholder; verify gaps from the mixed legacy root stylesheet and the public-preview Look Studio stylesheet currently imported by the product app.
- [x] **Step 3: Implement product-owned split CSS and semantic theme tokens.** Stop importing either legacy stylesheet into the app; keep both files and all `business-finance-public/` runtime sources unchanged. Preserve the dark/navy + gold starting direction, use restrained glass, make custom foreground selection contrast-aware, include safe-area insets, and provide `prefers-reduced-motion`/`prefers-reduced-transparency` fallbacks.
- [x] **Step 4: Run full verification under the normal test runner.** Run root and public-preview tests, production build, and browser checks at all viewports. Verify mobile bottom navigation, drawer focus, forms, Look Studio controls/style variants, keyboard-only access, color contrast, motion settings, and table/card behavior. The two Vite SSR test fixtures must use separate temporary optimizer caches so parallel test files cannot invalidate one another.
- [x] **Step 5: Commit.** Commit the tokenized CSS modules, responsive/accessibility styles, browser helper, and tests.

### Task 5: Build artifact, deployment preparation, documentation, and final QA

**Files:**
- Create: `QA_CHECKLIST.md`, `.github/workflows/static.yml` build steps if adaptation is needed
- Modify: `README.md`, `.gitignore`, `.github/workflows/static.yml`, `PROJECT_AUDIT.md`, `DESIGN.md` (write DESIGN.md from the implementation, not before)
- Preserve: backend migrations/tests, Firebase scaffold, public preview sources, hosting provider

- [ ] **Step 1: Add build artifact checks.** Confirm `dist/index.html`, Vite assets under the repo base, and `dist/business-finance-public/` exist; confirm repository-only SQL/tests/functions are absent from `dist`.
- [ ] **Step 2: Run existing full tests.** `npm test` and `npm --prefix functions test` must pass; if a SQL suite cannot run without an approved disposable DB, record that limitation explicitly.
- [ ] **Step 3: Build.** Run `npm run build`, then inspect artifact file list, asset base paths, and compressed bundle sizes.
- [ ] **Step 4: Browser QA.** Use Playwright MCP at 320px, 390px, tablet, and desktop; direct-route/refresh with auth hash, unauthenticated admin link, empty data, keyboard focus, reduced motion, contrast, storage corruption/unavailable states, and no actual-product demo/sample text. Do not sign up, submit financial actions, or change roles.
- [ ] **Step 5: Update QA checklist, README, audit, and DESIGN.md** with verified commands/results, deployment steps, public-access risk, the README-recorded Supabase Auth redirect on the former Netlify origin, and remaining database/device blockers.
- [ ] **Step 6: Run final verification and review.** Verify clean tests/build, inspect `git diff --check`, diff/stat, and current branch; do not deploy or push to `main`.
- [ ] **Step 7: Commit the final docs/workflow/QA changes** to the feature branch.

## Self-review

- Spec coverage: Svelte/Vite architecture, preserved Supabase behavior, Look Studio's 14 styles and local storage, responsive/accessibility requirements, build artifact isolation, user-facing audit/QA/README, and no-live-deploy constraints all have explicit tasks.
- Review Focus is tested in Tasks 1, 3, and 4; unauthenticated admin visibility is checked in Task 2/5 browser QA.
- Route APIs are consistent: `pageFromUrl`, `urlWithPage`, and `mountPageRouter`; preference APIs are consistent across Tasks 3 and 4.
- Test execution is red-green per feature; configuration and package scaffolding are the only TDD exception.
- Execution choice: inline/native, chosen to preserve the tightly coupled Supabase DOM contract and keep each integrated state change visible in one working tree; no further user decision is needed under the user's explicit instruction to continue without routine questions.
