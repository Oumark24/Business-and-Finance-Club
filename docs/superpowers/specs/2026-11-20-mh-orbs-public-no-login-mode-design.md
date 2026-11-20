# MH Orbs Public No-Login Mode — Design

## Intent

Continue the real MH Orbs product frontend without exposing member records or financial actions while the current public release remains no-login. The canonical Svelte/Vite root should open directly into a useful, honest product shell; it must not require sign-in, fabricate balances, or contact Supabase. The existing authenticated application and Supabase controller remain preserved in source for a later, separately authorized return to authenticated access.

This spec supersedes only the access-mode decisions in `2026-11-19-mh-orbs-frontend-foundation-design.md`. It does not revise the framework, Look Studio, visual design, backend, or deployment decisions in that foundation spec.

## Goals

- Make the safe public no-login shell the root app's default behavior, including default production builds.
- Show an access-needed state on member/data pages without rendering account forms, member details, or financial values.
- Keep the application navigable across its existing page routes so the product structure is visible without implying that private information is available.
- Keep Look Studio functional because its appearance preferences are local-only and do not touch member or financial records.
- Preserve the existing authenticated shell and `app.js` controller behind the explicit build-time opt-in `VITE_MH_ORBS_AUTH_ENABLED=true` for future controlled development.
- Ensure the default public bundle does not load Supabase, inspect a session, display an auth form, or expose financial RPC controls.
- Preserve the dark-first Liquid Glass design system, existing route format, accessibility behavior, and isolated public preview.

## Non-goals

- No Supabase, database, RLS, RPC, Auth configuration, Firebase, or production-data changes.
- No deployment, push, merge, hosting change, or update to `main`.
- No real member, balance, transaction, proposal, or admin data in the public no-login app.
- No sign-in or sign-up flow in the default public app.
- No replacement of the existing authenticated implementation; the current request is to keep it dormant, not discard it.
- No change to `business-finance-public/`, which remains a separate fictional preview with its existing disclosure and tests.

## Confirmed constraints

- The user requires the current site to remain no-login and public while real auth/data remain inaccessible; do not deploy the feature-branch refactor.
- MH Orbs is the unfinished real product. Avoid UI copy that calls the product a demo or sample.
- The owner intends to be the sole eventual account holder, but the currently documented server policy does not establish owner-only access. A client-side flag, hidden route, private repository, unlisted URL, or `noindex` is not authorization.
- The repo already has Svelte 5, Vite, query-based page routing, a 14-style Look Studio with validated local storage, and no-login security tests.
- The original design system is dark-first with Liquid Glass as the default; the no-login shell extends that existing Operate surface rather than introducing another visual identity.
- Keep the user's separate public preview and existing main-branch deployment unchanged.

## Architecture decisions

### Default public entry and authenticated opt-in

- `src/App.svelte` becomes a small mode selector. Unless the explicit build-time setting `VITE_MH_ORBS_AUTH_ENABLED` equals the string `true`, it renders the public no-login shell.
- Move the current authenticated root markup into a dedicated authenticated-shell component. Load it through a dynamic import only when the setting is explicitly enabled; that component continues to load `app.js` after its DOM selector contracts exist.
- Missing or any non-`true` flag value is fail-closed: the public no-login shell renders. The flag is public build configuration, never a secret and never an authorization control.
- Keep the default GitHub Pages build unset/false. Do not enable the auth branch for any public deployment until a separate server-side owner-only access policy is implemented and verified. No deploy is part of this task.

### Public no-login shell

- Reuse the current top bar, footer, token system, route helper, and shared page-level design rules where suitable.
- Provide accessible navigation for Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio. Preserve `?page=<id>` direct links and query/hash state.
- Overview and every member/data route show a clear access-needed state: member records and account actions are unavailable in this public build. Do not render financial forms, balances, fake ledger entries, member lists, proposals, or admin controls in this mode.
- Keep the route title and navigation selection accurate. The overview copy explains the mode briefly and can link to Look Studio, but it does not claim that account data has loaded.
- Render Look Studio as the sole page with editable controls in this mode. Its storage remains browser-local and versioned; saved looks never synchronize to Supabase.
- Use the existing dark-first Liquid Glass tokens, restrained surfaces, accessible focus/contrast, semantic headings and status regions, and minimum 44px touch targets. On mobile, retain the established bottom-navigation affordance and secondary-route path; do not add ordinary horizontal page scrolling.

### Authenticated application preservation

- Preserve all current auth callback handling, Svelte/legacy DOM contracts, Supabase queries and RPC handlers, route guards, role checks, and server-authoritative financial semantics in the opt-in authenticated shell.
- No authenticated behavior is tested against a live Supabase project. Existing integration tests continue using isolated fakes and must explicitly enable/mount the authenticated shell.
- The auth flag only selects whether the sign-in-capable application is built/launched. It does not make an otherwise public deployment safe; server-side access control remains mandatory before enabling it publicly.

### Isolated public preview and deployment

- Leave `business-finance-public/`, its fictional labels/data, and its tests unchanged.
- Keep the curated `dist/` artifact validator and main-only GitHub Pages workflow. Default production output is the no-login product shell plus the already approved separate preview files.
- The public site remains public. `noindex` is a discovery hint, not an access boundary.

## Interaction and accessibility requirements

- Every public route and direct refresh returns a useful visible page, never an empty panel or an accidental form.
- Navigation updates `aria-current`, preserves unrelated query parameters and the hash, and responds to browser back/forward.
- Access-needed states use plain language, a semantic heading, and no misleading loading or success status.
- Look Studio keeps its existing accessible labels, keyboard operation, local persistence feedback, reduced-motion behavior, and safe preset flows.
- Public-mode browser QA covers phone, tablet, and desktop widths, keyboard focus, touch targets, no horizontal overflow, dark/light style readability, and reduced motion.

## Verification requirements

- Test the default root shell renders no sign-in, signup, financial, member, proposal, or admin data/action DOM.
- Test default production output excludes the authenticated controller, Supabase client, auth forms, and financial RPC handlers; test the explicit auth-enabled build retains the controller and established selector contracts.
- Run the existing controller/navigation and financial retry tests against the authenticated shell with faked Supabase, not live services.
- Test public navigation, direct `?page=` selection, refresh, and back/forward behavior without changing the auth callback hash.
- Test that Look Studio remains interactive and persists changes locally while no Supabase or other account/network request is made by the public shell.
- Run the full root, isolated-preview, legacy Functions, production-build, and strict artifact suites.
- Run real-browser QA at 390px, 768px, and 1366px, including all public routes, Look Studio, touch targets, focus, contrast, overflow, and reduced motion.
- Confirm `business-finance-public/` has no diff and do not push, deploy, or alter `main`.

## Builder decisions left to implementation

- Exact concise wording and layout for access-needed states, using the established product tokens.
- Whether an access page uses a shared inline Svelte block or a small reusable component, based on the existing route structure.
- The implementation details of making the authenticated-shell dynamic import disappear from the default production artifact, verified by a build test.
