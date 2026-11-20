# MH Orbs Public No-Login Mode — Implementation Plan

> **Execution:** Implement inline on `feat/mh-orbs-frontend-foundation`, in isolated local commits after verification. Do not push, merge, or deploy.

**Goal:** Make the canonical Svelte/Vite root app a safe public no-login experience by default, with truthful access-needed pages and working local Look Studio, while preserving the existing authenticated/Supabase app for later controlled use.

**Architecture:** Keep `src/App.svelte` as a fail-closed mode selector. The default branch renders a dedicated public-access shell and never imports the authenticated shell or `app.js`; an explicit `VITE_MH_ORBS_AUTH_ENABLED=true` opt-in lazily mounts the extracted authenticated shell. The public shell uses the existing page-route helper and design tokens, shows no account forms or private data, and keeps Look Studio local-only. The flag is public build configuration, not an authorization boundary.

**Tech Stack:** Existing Svelte 5, Vite, JavaScript, CSS, `node:test`, happy-dom, and the current Playwright MCP. No new dependencies, database changes, or live backend requests.

**Spec:** `docs/superpowers/specs/2026-11-20-mh-orbs-public-no-login-mode-design.md`, which supersedes only the access-mode decision in the original foundation spec. Product constraints are from the user’s attached project brief and the latest task instructions.

## Global Constraints

- Default public mode performs no sign-in/session lookup, Supabase request, or financial RPC and renders no financial/account/member actions or data.
- Keep every existing auth callback, data query, RPC, security rule, controller selector contract, and server-authoritative financial behavior in the authenticated shell; exercise it only with existing fakes.
- `VITE_MH_ORBS_AUTH_ENABLED=true` is explicit opt-in for controlled development only. It is not a secret or access control. Never set it for a public deploy until a separate server-side owner-only policy exists and is verified.
- Keep `business-finance-public/`, current `main`, GitHub Pages configuration, and the existing public deployment unchanged. Do not push, merge, deploy, or change backend settings.
- Do not introduce fictitious product data or visible “demo”/“sample” wording in the actual app. The separate preview's existing fictional disclosure is out of scope.
- Preserve dark-first Liquid Glass, the 14-style catalog, local Look Studio storage, accessibility, and 44px minimum targets.

---

### Task 1: Separate the public root shell from the preserved authenticated shell

**Files:**
- Modify: `src/App.svelte`
- Create: `src/AuthenticatedApp.svelte` by extracting the current authenticated root shell
- Create: `src/PublicAccessShell.svelte` with an honest, non-interactive overview access-needed state
- Create: `tests/public-no-login-mode.test.mjs`
- Modify: `tests/portal-shell.test.mjs` to continue validating the extracted authenticated DOM contract and both build modes
- Modify: `tests/controller-navigation.test.mjs` only if required to load the extracted authenticated shell directly

**Interfaces:**
- Root mode is authenticated only when `import.meta.env.VITE_MH_ORBS_AUTH_ENABLED === 'true'`; missing or other values select public no-login.
- The authenticated shell is loaded only from the explicit branch and still imports `app.js` after Svelte renders its DOM.
- Public mode must not include auth forms, transfer/move/trade forms, member data, admin controls, or an `app.js`/Supabase import in its rendered shell or default production output.
- `PublicAccessShell.svelte` is the public root's no-prop entry component; Task 1 provides only a truthful Overview access-needed state, and Task 2 extends that component with route navigation and local Look Studio.

- [x] **Step 1: Add failing tests first.** Assert the default `App` renders a no-login public shell with no auth/account/financial forms and that the default production artifact excludes the authenticated controller and RPC surface. Preserve tests for authenticated selector contracts and add an explicit opt-in build assertion that the controller remains available.
- [x] **Step 2: Run focused tests and observe intended failures.** Run the new public-mode test and the existing portal-shell tests. Confirm failures are due to the current authenticated root/default bundle, not test setup.
- [x] **Step 3: Separate both shell components.** Move the existing authenticated markup and `app.js` on-mount loading into `AuthenticatedApp.svelte`; keep all page components and DOM targets intact. Create `PublicAccessShell.svelte` with the product heading and a concise Overview access-needed explanation, without navigation or account controls.
- [x] **Step 4: Implement the fail-closed root selector.** Render `PublicAccessShell.svelte` by default; lazily mount the authenticated shell only when the explicit build flag is exactly `true`. Keep startup errors visible and accessible.
- [x] **Step 5: Run focused and full root/preview tests.** Run public-mode, controller-navigation, portal-shell, and `npm test`. Verify no `business-finance-public/` file changed.

### Task 2: Implement the truthful public access states and working navigation

**Files:**
- Modify: `src/PublicAccessShell.svelte` from Task 1
- Modify: `src/pages/LookStudioPage.svelte` only to accept a visibility/current-page prop if needed by the public shell
- Create: `tests/public-access-navigation.test.mjs`
- Extend: `tests/public-no-login-mode.test.mjs` for rendered route coverage
- Modify: `src/styles/components.css` or `src/styles/pages.css` only for scoped public access-state styling, using existing tokens

**Interfaces:**
- Consumes: Task 1's no-prop `PublicAccessShell.svelte` and the existing `pageFromUrl(input)`, `urlWithPage(input, pageId)`, and `mountPageRouter({ root, onPageChange })` exports from `src/lib/page-routes.js`.
- Public shell supports the existing eight page IDs and the existing `?page=` route helper, including direct links, browser history, unrelated query parameters, and the URL hash.
- Non-Look-Studio routes render only a truthful access-needed state. Overview has no fake balances or member identity; Savings, Investing, Business, Activity, Profile, and Admin show no operational forms or data controls.
- Look Studio remains fully interactive with browser-local versioned persistence, all 14 existing styles, page overrides, and presets. It makes no account/network requests.
- Reuse existing header/footer and token vocabulary. Mobile navigation exposes all routes through four primary bottom items plus an accessible secondary-route disclosure; all targets remain at least 44px.
- Produces: A complete public shell in the existing root component tree, with accessible route state and a local-only Look Studio page; Task 3 documents this behavior and Task 4 validates it in a browser.

- [x] **Step 1: Write red route and state tests.** Cover every route, direct refresh/deep link, unrelated query/hash preservation, browser back/forward, no financial/admin DOM, and Look Studio visibility/persistence affordances.
- [x] **Step 2: Run the focused tests and observe intended failures.** Confirm they fail against the current app because the no-login shell/navigation states are missing.
- [x] **Step 3: Implement the shell and route states.** Use the current route helper and semantic nav controls; display page-specific headings plus one concise access-needed explanation without presenting a login or claiming data has loaded.
- [x] **Step 4: Integrate Look Studio.** Keep its component mounted or lifecycle-managed so route changes reach its controller; verify local settings/presets continue to persist and apply.
- [x] **Step 5: Run focused tests and inspect the browser at 390px and 768px.** Fix focus, `aria-current`, touch-target, overflow, and safe-area issues before proceeding.

### Task 3: Update the product documentation and QA checklist

**Files:**
- Modify: `README.md`
- Modify: `PROJECT_AUDIT.md`
- Create: `QA_CHECKLIST.md`
- Update: `.superpowers/sdd/2026-11-20-mh-orbs-public-no-login-mode/progress.md` (ignored execution ledger only)

**Interfaces:**
- Consumes: The implemented public/auth mode boundary and route behavior from Tasks 1–2, plus fresh test/build output available by the end of this task.
- Produces: Accurate product documentation and a QA checklist that marks only already-verified automated checks as complete; browser QA remains pending until Task 4.

- [x] **Step 1: Document the actual default and opt-in behavior.** State that public no-login is the default, auth code remains preserved behind the explicit flag, and the flag is not security. Retain the server-side owner-only access and Auth redirect release gates.
- [x] **Step 2: Create a concise, evidence-based QA checklist.** Mark only verified automated checks; state browser QA is pending, and leave live Supabase Auth/data, database tests, owner-only server policy, and deployment review explicitly outstanding.
- [x] **Step 3: Cross-check commands and counts against fresh run output.** Do not copy prior test totals without re-running.

### Task 4: Full verification, browser QA, review, and local commit

**Files:**
- Any narrowly scoped code/docs/tests required by Tasks 1–3
- Modify: `QA_CHECKLIST.md` with the final browser QA results

**Interfaces:**
- Consumes: The public and authenticated shell behavior from Tasks 1–2, product documentation and preliminary checklist from Task 3, plus the current feature branch's tests and build gates.
- Produces: Browser-verified QA evidence in `QA_CHECKLIST.md`, a reviewed feature branch, and one local-only commit; no remote state changes.

- [x] **Step 1: Run the complete root and isolated preview suites:** `npm test`.
- [x] **Step 2: Run preserved Functions tests separately:** `npm --prefix functions test`.
- [x] **Step 3: Run the production gate:** `npm run verify:build`; inspect the default bundle to confirm it contains no authenticated controller, Supabase client, login UI, or financial RPC handlers.
- [x] **Step 4: Run the explicit auth-enabled bundle check and controller tests with faked Supabase; make no live calls.**
- [x] **Step 5: Run real-browser checks at 390px, 768px, and 1366px for public routes, refresh/history, no financial/member/admin actions, Look Studio interaction and persistence, overflow, keyboard focus, contrast, reduced motion, and 44px targets.
- [x] **Step 6: Record actual browser outcomes in `QA_CHECKLIST.md`; do not mark blocked or unrun coverage as passed.
- [x] **Step 7: Review diff scope.** Confirm `business-finance-public/`, `main`, Supabase SQL/configuration, deployment configuration, and remote repositories are untouched; run `git diff --check`.
- [x] **Step 8: Request a read-only code review, resolve material findings, rerun affected tests and `npm run verify:build`, then create a local commit on the same feature branch. Do not push or deploy.

## Acceptance Criteria

The default root app opens without sign-in, with no member/financial data or actions and no Supabase request. All page routes show accurate, useful access-needed states; Look Studio works locally. A separate opt-in authenticated shell retains the current app and its controller tests. The default build is curated and contains no authenticated controller, the isolated preview remains unchanged, all tests/build/artifact gates pass, browser QA is recorded, and the work is committed locally only.
