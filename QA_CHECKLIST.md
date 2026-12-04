# MH Orbs QA Checklist

## Task 23 release QA (2026-12-03, queue Tasks 13–22 + self-review)

Evidence recorded at working tree `2394c3e87768a42b10ccda9eda2da47990659f51` (HEAD, docs commit after the Tasks 13–22 queue and the adversarial self-review fixes `710474c`, `882c8e1`, `c61e369`).

### Automated checks at this tree (all green locally)

- [x] `npm test`: 297/297 pass (full suite, local run at `2394c3e`).
- [x] `npm run verify:build`: green; dist bundle 215.03 kB; 5 occurrences of the `/Business-and-Finance-Club/` base path in `dist/index.html`; manifest description correct in dist.
- [x] `git diff --check`: clean.

### GitHub Actions and Pages evidence

- [x] Latest green code-commit run: [47039488186](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47039488186) at `c61e369` ("fix: keep the Look Studio controller from reverting onboarding appearance") — build **success**, deploy **success**. Pages served that deployment.
- [x] Live Pages URL returned HTTP 200 with the correct `<title>` and `manifest.webmanifest` link when checked via `curl` on 2026-12-03: <https://oumark24.github.io/Business-and-Finance-Club/>.
- [x] Run [47039611652](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47039611652) at `2394c3e` (docs-only diff vs `c61e369`) failed 1/297: `tests/mobile-savings-geometry.test.mjs:209` "browser shutdown stops descendants after the parent exits", a real-Chromium process-lifecycle test that is timing-sensitive on CI runners. Evidence it is a CI-environment flake, not a product regression: the failing commit changes only `PROJECT_AUDIT.md`; the same test passes 3/3 locally at the same tree; it passed in all 11 prior Actions runs. A later commit's run supersedes this; see the follow-up entry added after the next push.
- [x] Follow-up (flake superseded, recorded 2026-12-03): the very next run with identical product code succeeded — [47042849043](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47042849043) at `6b5e218` (build success, deploy success). The drawer focus defect found above was fixed in `18aea98` (regression test added; run [47043529747](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47043529747) success) and the Task 24 cleanups shipped as `dcaab02` and `ff6759b` (runs [47044286287](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47044286287) and [47044347317](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47044347317) both success, deploy success).
- [x] Final tree `ff6759b`: local full `npm test` 297/297 (exit 0), `npm run verify:build` green, live Pages URL HTTP 200, and the full 33-check browser QA re-run against the final tree: **33/33 pass** — the drawer focus-return defect found above is fixed (`18aea98`; page choice now restores focus to the opener, covered by `tests/nav-gestures.test.mjs` and re-proven in the browser).
- [ ] No workflow was edited or manually dispatched; every run above was triggered by a normal push.

### Browser flow QA (automated, headless Chromium via CDP against the local dev server)

Ran 33 automated checks against `vite` dev serving under the real `/Business-and-Finance-Club/` base path, at mobile 390×844 (device emulation) and desktop 1024×800. 32 passed, 1 failed; the failing check was fixed in `18aea98` and the full 33-check suite re-run green at the final tree `ff6759b` (see the follow-up entry above).

- [x] First-run onboarding: form renders, club-goal checkboxes present, alias saved to the **active** member (`display_name` written to the selected fixture), visible after save and after reload (Tasks 14/15).
- [x] Profile switch `test-student` → `sample-riley` updates the view and persists `active_member_id` across reload (Task 14).
- [x] Practice marketplace: exact debit (wallet −500 = 2 × ◈2.50), ledger `sales` quantity, buyer `marketplace.purchases`, and activity `marketplace-purchase` entry all update together (atomic); ledger row renders (Task 17).
- [x] Business draft: submitting a plan persists `businessDraftPlan` with **no wallet change** (no startup/permit charge), and the draft never appears as a tradable marketplace listing (Task 13).
- [x] Life event: choice preview shows the signed Orb projection (`Preview: +◈60.00 → wallet ◈1,185.00`), and resolving moves the wallet by the projected amount (Task 21).
- [x] Admin gate: `#admin-nav-tab` visible with the admin profile and class-insights metrics + insight copy render; hidden for student profiles; a direct `#admin` visit while a student leaves admin tools hidden (Task 22/14 boundary).
- [x] Reset failure path: corrupt `mh-orbs-local-demo-v1` triggers the protected-mode notice ("Saved simulation data in this browser could not be read or cleared…"); with `localStorage.removeItem` refusing, the reset reports "Browser storage would not clear any of the saved stores, so the reset stopped: nothing was cleared and nothing was overwritten" and the corrupt bytes are left intact — non-destructive (Task 20). (Refusal simulated in-browser because Chromium does not otherwise fail `removeItem`; the success path is covered by node tests.)
- [x] Mobile drawer (390px): toggle visible; keyboard Enter opens it (`data-open="true"`, backdrop shown, `aria-expanded="true"`); keyboard page choice closes it and shows the Activity page; swipe-to-close (touch events) closes it (Task 18).
- [x] No horizontal overflow on Overview, Savings, Investing, Business, Activity, Profile at 390px and 320px.
- [x] The dev server serves the app under the Pages base path (`location.pathname === '/Business-and-Finance-Club/'`).
- [x] **Fixed during Task 24:** after choosing a page inside the drawer with the keyboard, focus used to land on `<body>` instead of returning to the `#nav-toggle` opener (`app.js` `showPortalPage` closed the drawer via `setMobileNav(false)` without `restoreFocus`). Fixed in `18aea98`; Escape and backdrop-click closes already restored focus. Regression test in `tests/nav-gestures.test.mjs`; browser re-verified at `ff6759b`.

### What this QA did and did not verify

- [x] Verified: DOM/behavior assertions above, local dev server only.
- [ ] Not performed: physical-phone checks, screen-reader passes, live-Pages DOM interaction (live site verified only by HTTP 200 + title/manifest + the Actions deploy record), other browser engines.
- [ ] The `_headers` policy remains inactive on GitHub Pages (unchanged from the earlier record below).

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

### CI and deployment check for commit `ae1a4a2` (2026-12-02; historical — superseded by the Task 23 record above)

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


## Task 25 guided onboarding QA (2026-12-03; local working tree)

### Automated checks

- [x] `node --test --test-name-pattern='guided onboarding' tests/mobile-savings-geometry.test.mjs`: 12/12 (parent plus 11 named hydrated Chromium subtests) covering shell/privacy, all five stages, exact goal labels, nickname validation and focus, choice limits, Skip on every stage, completion/edit/resume, profile isolation and Admin bypass, storage failures, Look Studio mapping, and 320px/390px reduced-motion behavior.
- [x] `node --test tests/controller-navigation.test.mjs`: 63/63, including existing profile-switch/reset regressions.
- [x] `node --test --test-name-pattern='budget-stress jump|mobile scenario save' tests/mobile-savings-geometry.test.mjs`: 2/2. Both Overview geometry tests explicitly skip optional setup and wait for the simulator before measuring the unchanged slider/outcome geometry assertions.
- [x] `npm test`: 309/309.
- [x] `npm run verify:build`: passed; canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no backend connectors in the public bundle.
- [x] `git diff --check`: clean at the verified Task 25 tree.

### What this QA did and did not verify

- [x] Verified: DOM, focus, storage, profile-switch, and geometry assertions in hydrated headless Chromium/CDP using the local Vite server.
- [ ] Not performed: physical-phone checks, actual assistive-technology/screen-reader passes, other browser engines, or live-Pages DOM interaction. Responsive and reduced-motion evidence is automated browser evidence, not a device or screen-reader certification.
- [x] No backend, authentication, network integration, external service, real participant data, or dependency was added.


## Task 25 verification rerun after readiness-race investigation (2026-12-03; local working tree)

The first full-suite rerun after matching the planned `$bindable(false)` default exposed a flaky `guidedSetupFitsMobileAndHonorsReducedMotion` assertion. Its `waitForOverviewReady()` helper could return when the simulator was merely visible before onboarding finished hydrating. The helper now waits for an onboarding step or the post-hydration onboarding status card; no mobile layout, focus, or reduced-motion assertion was weakened.

- [x] `node --test --test-name-pattern="guided onboarding supports profile-scoped optional setup" tests/mobile-savings-geometry.test.mjs`: 12/12 (parent plus all 11 named hydrated Chromium subtests).
- [x] `node --test tests/controller-navigation.test.mjs`: 63/63.
- [x] `node --test --test-name-pattern="budget-stress jump|mobile Savings submit|mobile scenario save" tests/mobile-savings-geometry.test.mjs`: 3/3.
- [x] `npm test`: 309/309.
- [x] `npm run verify:build`: passed; canonical Svelte entry, five application assets, GitHub Pages base path, and no backend connectors in the public bundle.
- [x] `git diff --check`: clean at the time of this verification.
- [ ] Not performed: physical-phone checks, actual assistive-technology/screen-reader passes, other browser engines, or live-Pages DOM interaction.


## CI failure diagnosis and browser-test reliability fix (2026-12-03; local verification and review complete, pre-push)

### Pre-fix workflow evidence

- [x] GitHub Actions [run 47257479367](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47257479367) at `b55e806` failed in `npm test`: **301/309 pass, 8 fail**. The build, artifact upload, and deployment steps did not run.
- [x] The budget-stress Chromium test failed in `connectToPage()` at the `/json/list` fetch with Undici's `TimeoutError`. The fetch was allowed to consume the entire 5-second connection window, and that timeout was rethrown instead of retried.
- [x] Six nested guided-onboarding checks failed because a generic readiness predicate accepted either any stage or a status card before the requested state was ready. The observed symptoms were `null !== 'welcome'` and a missing `#onboarding-edit`; the component intentionally omits a wizard stage for a completed profile.
- [x] An independent local full-suite diagnosis reproduced browser-target closure under default file concurrency (307/309), while the same pre-fix suite passed 309/309 when serialized. The isolated geometry/onboarding file passed 22/22, confirming that isolated green alone did not address CI contention.

### Post-fix local verification (working tree based on `b55e806`)

- [x] The stalled target-list, delayed-response-body, and stalled WebSocket-handshake regressions failed before their respective fixes and passed afterward; the existing target-list overall-deadline regression also passes. The delayed-body case flushes HTTP 200 headers before delaying the body, confirming `response.json()` is inside the retry handler. The WebSocket test observes peer EOF through the server-side `end` event before forced cleanup.
- [x] The first independent review's deadline gap and stale TODO concurrency sentence were addressed. A subsequent full-suite run reproduced a completed-profile hydration race: the visible Edit card could precede the parent state that unhides the simulator. Readiness now requires the expected visible element and expected simulator visibility.
- [x] Focused post-fix checks: `connectToPage` 6/6 and hydrated onboarding 12/12 pass.
- [x] Fresh full `npm test`: **312/312 pass**, serialized with `--test-concurrency=1` (181.3 seconds; no skips).
- [x] `npm run verify:build`: passed; canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` base path, and no backend connectors in `dist/`.
- [x] Final `git diff --check` passed on the complete code/documentation working tree. A fresh independent read-only review of `b55e806..27bf940` found no actionable findings; the reviewer independently reran the focused `connectToPage` check (6/6, zero skipped).
- [ ] Push-triggered GitHub Actions verification for the fix commit is pending; no workflow was edited or manually dispatched.
- [ ] Not performed: physical-phone checks, actual assistive-technology/screen-reader passes, other browser engines, or live-Pages DOM interaction. No product UI changed in this harness-only fix.
