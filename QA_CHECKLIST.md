# MH Orbs QA Checklist

## Frontend roadmap verification (2026-12-02, local build record)

Records the Task 12 release and content-safety verification of the `TODO.md` frontend queue. At the time this block was written, verification was local-build-only. The exact-main CI and deployment completed afterward and are recorded below; no Pages workflow was manually dispatched.

### Scope completed and excluded

- [x] The original implementation commits for Tasks 1–8, 10, and 11 are pushed to `origin/main` (see `TODO.md`); strict-review repairs remain open in `PROJECT_AUDIT.md` and Tasks 13–22 of `TODO.md`.
- [x] Task 9 (consequential admin approval queue) is **excluded**: it is `BLOCKED` on owner decisions (action categories, thresholds, reviewer roles) recorded in `BLOCKERS.md`. Interim safe defaults hold: loan requests stay pending with no auto-grant, and student marketplace listings stay untradable drafts.

### Automated checks (all green on the verified tree)

- [x] `npm test`: 276/276 tests pass, including portal-shell, controller-navigation, module, PWA, and build-artifact suites.
- [x] `npm run verify:build`: canonical Svelte entry, 5 application assets, Vite base `/Business-and-Finance-Club/`, and no backend connectors in the public bundle.
- [x] `git diff --check`: clean.
- [x] Task 2 prerequisite chain intact: onboarding profiles, goals, city market, marketplace, banking, progress, and onboarding modules all have focused tests.

### Exact current-main CI and deployment check (2026-12-02)

- [x] GitHub `main` commit `ae1a4a2a88cdc0925ae89c12f46f07fee220e061` completed [Actions run 46999688315](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/46999688315) successfully. Workflow test output: 276 passed, 0 failed. Curated build/artifact verification, upload, and Pages deployment steps also succeeded.
- [x] The public Pages URL returned HTTP 200 when checked after that deployment.
- [ ] This CI run does not perform physical-device, screen-reader, or current-commit visual browser QA. The browser observations below belong to an older deployed commit; repeat relevant checks after the audit follow-ups.
- [ ] The repository-root `_headers` policy is not active on GitHub Pages. The live response did not include this repository’s CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy, or COOP directives. GitHub Pages does not support repository-configured custom response headers; `_headers` is a convention used by compatible hosts such as Cloudflare Pages. Keep GitHub Pages as required; do not claim these directives are being sent.

### Artifact content-safety audit (dist/ + src/)

- [x] No external URLs, `XMLHttpRequest`, `WebSocket`, API keys, or secrets in the built bundle. The only `fetch`/dynamic-`import` matches are Vite's same-origin module-preload polyfill and the app chunk import.
- [x] All "password", "secure", "real money", "guaranteed", "ranking", and "legal name" string hits are disclaimers or negative statements (e.g., "There are no user accounts, passwords…", "Browser storage is not secure account storage", "no real money changes hands", "no names, identities, or rankings").
- [x] Admin class insights expose aggregates only (counts/averages); no member ids, names, or rankings; non-admins get an empty panel and no copy control (tested).
- [x] Onboarding collects only a nickname, goal/neighborhood/career choices, and appearance; no legal-identity or address fields (tested); the future real-identity step remains documented as backend-blocked in `SCOPE.md`.
- [x] Reset clears both the simulation store and the roster key; cancel preserves both; scenario plans and Look Studio settings are preserved (tested).

### Documentation-vs-behavior corrections made in this pass

- [x] `README.md`: removed the stale "reset leaves the roster key intact" warning; now describes the fixed, tested behavior.
- [x] `SCOPE.md`: marked the reset mismatch resolved with commit evidence and updated the current-capability summary (learning goals, life background/events, NYC market layers, fixture marketplace, loan requests, admin insights, resumable onboarding) while keeping the approval queue, shared economy, and secure identity mapping listed as missing.

### Remaining owner decisions (unchanged, not silently resolved)

1. Task 9 approval-queue policy: action categories, thresholds, reviewer roles (`BLOCKERS.md`).
2. Code-based identity verification details and pseudonym-change policy (`SCOPE.md` open decisions).
3. Current-main CI and deployment are verified above; current-commit browser/accessibility/device checks remain follow-up work.

## Current operating mode

MH Orbs is a public, no-login frontend that combines student and club tools with a browser-local finance-learning simulation. Fictional profiles, balances, prices, and activity are separate from the club roster. The club roster starts blank in each browser and accepts public aliases and club roles only; its entries are stored in that browser and are not shared or synced. Browser storage is not secure account storage, and local profile selection is not authentication or access control. Do not enter personal or financial information.

## Historical verified release (older commit; not the current-main deployment)

- [x] Historical deployed commit: `14116e57d340ad5553faf4da6aec5112dd594d8a` (`Prioritize shared scenarios on Overview`), following `475b388` (`Tighten browser-local privacy notice`).
- [x] GitHub Pages workflow `45565654059` completed successfully. The application tests, production build and curated-artifact verification, upload, and deployment steps passed.
- [x] Public Pages URL returned HTTP 200: <https://oumark24.github.io/Business-and-Finance-Club/>.
- [x] Before the release, `npm test` passed 197/197 tests; `npm run verify:build` and `git diff --check` passed.

## Browser checks on the deployed site

- [x] At 390×844 and 1366×900, Overview shortcuts remain near the welcome heading, the shared scenario precedes the fictional balance cards, and both balance cards remain present.
- [x] The live document width matched the viewport at 390px and 1366px on Overview and Admin; no horizontal overflow was found.
- [x] The public learning-simulation notice still says the roster is separate and blank by default, that browser storage is not secure or shared, and that users should not enter private data. The footer still rules out sign-in, shared storage, live prices, banking, and real-money activity.
- [x] The Admin center opened through the local Admin learning profile without sign-in. On desktop and phone, the roster showed `0 entries` and the empty state; no roster records were entered. The page limits the form to a public alias and club role and repeats the privacy/local-storage warning.
- [x] On the phone viewport, Admin tabs, fields, and the add button were at least 44px high; the form stacked without overflow. On desktop, the controls remained visible and the document stayed within the viewport.

## Known design-scan follow-up

A full parsed-page Impeccable scan of the local Admin preview previously reported 41 visual-quality findings and 3 advisory notes, including long text lines, small navigation-group labels, and nested-card patterns. These broader items were not changed in this release; this focused release check is not a clean full-design pass.

## Limits

The browser checks used Playwright, not a physical phone. Other browsers and device-specific safe-area behavior were not independently verified. No backend services or remote data were changed.
