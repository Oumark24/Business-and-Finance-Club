# MH Orbs Public No-Login QA Checklist

**Scope:** Local feature branch `feat/mh-orbs-frontend-foundation`. All final browser checks used the local Vite preview. No push, deployment, live Supabase calls, or backend changes were made. `business-finance-public/` remains separate and unchanged.

## Automated checks completed

- [x] `npm test` — 92/92 root tests and 15/15 isolated public-preview tests passed.
- [x] `npm --prefix functions test` — 6/6 preserved Functions logic tests passed.
- [x] `npm run verify:build` — production build and strict artifact validation passed; the GitHub Pages base path was correct, the six approved preview files were present, and repository-only content was excluded.
- [x] Public-mode tests cover the default no-login shell, truthful route states, absence of visible account/financial/admin controls, and route/history behavior. `tests/public-client-runtime.test.mjs` also mounts the built client, exercises every route and local Look Studio persistence, and asserts no network transports or auth/session storage are used.
- [x] Production-mode tests confirm the authenticated controller is bundled only when `VITE_MH_ORBS_AUTH_ENABLED` is literally `true`; unset, false, and representative invalid values (`''`, `TRUE`, `1`, `true `, and `enabled`) fail closed to public mode.

The Vite/Svelte plugin noted that no custom Svelte config exists and used its defaults; the build and artifact gate still completed successfully.

## Final browser pass — completed

**Environment:** Local Vite development preview at `/Business-and-Finance-Club/`; this was not the deployed GitHub Pages site.

- [x] At 390px, 768px, and 1366px, Overview and Look Studio were checked for overflow. All reported document widths matched the viewport widths. Look Studio passed the repository responsive helper at all three sizes; at 768px and 1366px, a direct check measured 43 visible controls with a minimum 44px height and no undersized targets. Overview also had no horizontal overflow or controls below 44px.
- [x] At 390px, the fixed mobile navigation was 63px tall and did not cover footer copy; Look Studio and Overview passed the footer-clearance check. The public shell reserves `68px + safe-area inset` below its mobile content. The browser preview did not emulate a device-specific physical safe-area inset.
- [x] All eight routes were opened through the real desktop navigation and showed their matching heading and selected navigation item. Overview, Savings, Investing, Activity, Business, Profile, and Admin each showed a truthful access-needed message and no visible forms. Look Studio showed its local settings and saved-look form, with no visible access-needed section.
- [x] A direct Admin deep link and full refresh retained unrelated query values and the hash; the page showed an access-needed state with no sign-in form or administrative controls. Navigating to Business preserved the URL context, and browser Back/Forward restored Admin/Business and the selected route.
- [x] The public pages exposed no visible sign-in/account, financial, member, or admin controls/data. The visible app copy contained no demo/sample or simulated-data framing. The public root had zero visible forms and no forbidden account/financial/admin selectors.
- [x] The network monitor showed no non-static requests during the public routes or Look Studio interactions; the 38 static asset requests were omitted by the monitor. No auth, Supabase, REST, RPC, or Functions request was observed. Browser console checks returned zero errors.
- [x] Look Studio started on Liquid Glass with 14 visually distinct styles. Selecting Minimalism persisted through a full reload; Liquid Glass was restored, a look was saved locally and appeared after reload, and the temporary QA entry was removed. Only the exact Look Studio preference key created by QA was cleared; final browser storage was empty.
- [x] Keyboard Tab revealed the Skip to content link at 390px with a visible 3px focus outline; the browser focus helper passed. Text contrast passed with no issues (33 checks on Look Studio at each required width). Reduced-motion emulation passed for 45 checked controls at both 390px and 1366px.

## Release and backend gates — outstanding

- [ ] Establish and verify a separate server-side owner-only access policy before any public authenticated release. The frontend build flag is not an authorization mechanism.
- [ ] Verify the live Supabase Auth Site URL and exact confirmation/recovery redirects for the chosen production origin. No Auth settings were changed or tested against the live project.
- [ ] Run SQL/database tests only against a disposable local Supabase database with a trusted database owner; they were not run for this task.
- [ ] Complete a separate release/deployment review. Do not push or deploy this refactor as part of the current local-only work.
