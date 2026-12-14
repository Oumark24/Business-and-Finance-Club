# MH Orbs QA Checklist

> Entries below are dated evidence and are not rewritten. Mentions of `TODO.md` and `PROJECT_AUDIT.md` refer to the copies now archived under [`docs/archive/`](docs/archive/).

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


## Task 26 delayed-shell readiness follow-up (2026-12-04; review fixes focused green, exact final checks and push-triggered CI pending)

### Latest workflow evidence

- [x] Normal-push GitHub Actions [run 47266818386](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47266818386) at `338c562` failed in `Test application` with two nested onboarding assertion failures: missing `.app-shell` on Welcome and a hidden simulator after completed-profile reload. Build, artifact upload, and Pages deployment did not run. No test was skipped, and no workflow was manually dispatched, cancelled, or retried.

### Local regression and verification

- [x] The targeted delayed-shell regression was observed failing before the readiness-helper change because readiness returned while `.app-shell` was absent; it now waits until the shell marker is restored. Independent review later found CSS-hidden Overview/simulator and wrong-profile gaps; their regressions were observed failing before the helper was hardened to check rendered visibility, active route, exact profile ID/completion state, and blocked-storage tolerance. No production component changed.
- [x] The reviewer’s missing-profile concern was resolved against the store contract: `loadOnboardingState()` treats an absent onboarding key as a legitimate empty first-run state. Readiness accepts no profile only for a genuinely empty store, or an unreadable store when incomplete setup is expected; populated readable state must contain the expected profile and exact completion value, and completed readiness requires readable saved data.
- [x] New helper regressions were observed failing before implementation and pass **2/2**: empty/blocked/populated onboarding storage states and cancellation/matching-message cleanup for the paused-document waiter. The waiter resolves rather than rejects on timeout/cancel, clears its timer/listener, and `Fetch.enable` is inside the protected `try/finally`.
- [x] Post-review focused hydrated onboarding browser parent: **15/15 pass**, including delayed-shell, wrong-profile, CSS-hidden Overview/simulator, completed-profile reload, and storage-failure cases.
- [x] Earlier serialized `npm test` passed **314/314 with zero skips**, and the earlier build check passed, but both predate the final review-driven test-harness hardening; they are historical baseline evidence, not final-tree verification.
- [ ] One full serialized `npm test`, `npm run verify:build`, and `git diff --check` remain pending on the exact reviewed tree.
- [ ] A normal push and its push-triggered Actions run remain necessary before CI can be called fixed; `.github/workflows/static.yml` remains unchanged.
- [ ] Not performed: physical-phone checks, actual screen-reader/assistive-technology passes, other browser engines, or live-Pages DOM interaction. `README.md` and `SCOPE.md` remain accurate; neither changed because the product behavior and boundaries are unchanged.


## Second independent review follow-up (2026-12-04)

- [x] The fresh read-only review found a false-negative for a valid serialized empty onboarding store and a null-dereference risk in failure diagnostics. Both findings were verified against the store/source and addressed in the test harness.
- [x] The readiness snapshot distinguishes normalized empty, populated, malformed, and inaccessible stores; populated data missing the expected profile cannot pass, while deliberately blocked storage remains tolerated for incomplete setup. Failure diagnostics safely handle null/non-array profile state.
- [x] New helper regressions were run before implementation and failed on the absent helpers; the combined focused run `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate' tests/mobile-savings-geometry.test.mjs` passed **18/18, zero skipped** (including the hydrated browser parent).
- [ ] Exact-final-tree serialized `npm test`, `npm run verify:build`, and `git diff --check` are pending.
- [ ] Normal push and its push-triggered Pages workflow are pending; do not call CI fixed until that run passes. `.github/workflows/static.yml` remains unchanged.
- [ ] Physical-phone, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.
- [x] A separate regression verifies that the browser's `localStorage` property is resolved inside the readiness reader's error boundary; both valid and throwing deferred providers are covered. The focused combined command was rerun and again passed **18/18, zero skipped**.


- [x] Independent review found that the injected reload-trace script still used an unsafe inline profile `.find()`. It now embeds the same null-safe finder used by the test; the regression compiles that exact injected expression and covers null onboarding, null/non-array `profiles`, and null entries.
- [x] Corrected final focused command `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate|reload trace profile lookup tolerates' tests/mobile-savings-geometry.test.mjs`: **19/19 pass, zero skipped**.
- [ ] One earlier focused execution failed in the final mobile/reduced-motion nested case with `Inspected target navigated or closed`; it passed in two subsequent 19/19 focused runs, but the failing CDP command/root cause was not identified, so this has not been declared harmless. Exact-final full checks and push-triggered CI remain pending.


## Task 26 local verification checkpoint (2026-12-04; harness worktree based on `338c562`, before this evidence entry)

This later checkpoint supersedes earlier local-check-pending entries below; it does not supersede the failed Actions run or count as CI success.

- [x] Serialized `npm test`: **320/320 pass, zero failed or skipped** (171.6 seconds).
- [x] `npm run verify:build`: passed canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no backend connectors in the public bundle.
- [x] `git diff --check`: clean.
- [x] Independent reviewer follow-up of the reload-trace fix: no actionable findings; verified the injected source is exactly the null-safe helper source compiled by the regression, including null and malformed profile cases.
- [x] The browser-test failure `Inspected target navigated or closed` occurred once in a focused run and was not reproduced in two subsequent 19/19 runs. Its specific CDP command/root cause remains unknown; it is not labeled harmless.
- [x] No production component, build input, or workflow changed. `README.md` and `SCOPE.md` remain unchanged.
- [ ] A new normal push-triggered Pages workflow must pass before CI can be called fixed; the latest observed run [47266818386](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47266818386) failed before build/deploy.
- [ ] Physical-phone, actual assistive-technology/screen-reader, other-engine, and live-Pages DOM checks remain unperformed.


## Task 26 reload-freshness regression follow-up (2026-12-04; independent review complete, local checks recorded, push-triggered CI pending)

### Latest normal-push workflow evidence

- [x] Run [47277641347](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47277641347) at `a52887f602cc0d3f404e802e095f7247d91f0f69` failed in `Test application`: **317/320 passed, 3 failed, zero skipped**. The two nested onboarding failures were a Welcome snapshot with `shell:false` and `readyState:"loading"`, and `completedProfileEditCanResumeAfterConfirmedDraftWrite` missing `#onboarding-back`; their enclosing onboarding parent was also marked failed. Artifact upload and Pages deployment did not run.

### Diagnosis and focused regression

- [x] Reproduced the harness gap: `Page.reload` acknowledgement can precede replacement of the current document, while the old Welcome document still satisfies readiness. The regression requires a new `performance.timeOrigin`, so it cannot pass on the prior document.
- [x] `reloadAndWaitForOverview` now captures the prior document origin and passes the expected selector, simulator visibility, member ID, and completion state in their explicit argument positions before the origin. Normal onboarding reload paths use the wrapper; raw reloads remain in controlled freshness tests.
- [x] The first focused attempt after adding the wrapper exposed a positional-argument mistake (origin used as expected simulator visibility); it was corrected. The combined focused command `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate|reload trace profile lookup tolerates' tests/mobile-savings-geometry.test.mjs` then passed **20/20, zero skipped**.
- [x] Harness-only change: no product component, accessibility behavior, build input, or workflow changed; no tests were skipped.
- [x] Independent read-only review of implementation, tests, accessibility implications, workflow boundaries, and documentation found no Critical or Important issues.
- [x] Deferred Minor: timeout diagnostics do not name the prior `performance.timeOrigin`; current failures still include the last observed browser snapshot, and this diagnostic-only suggestion does not change readiness correctness.
- [x] The check set immediately before this status update passed on that tree: serialized `npm test` **321/321, zero skipped** (190.2 seconds); `npm run verify:build` validated the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks; `git diff --check` was clean. This status edit itself requires one post-edit rerun; its result is returned in the task handoff.
- [ ] A new normal push-triggered Pages workflow must pass before CI can be called fixed; no workflow was manually dispatched, cancelled, or retried.
- [ ] Physical-phone, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.


### Pre-final local verification checkpoint (2026-12-04; checks ran before this entry)

- [x] Serialized `npm test`: **321/321 passed, zero skipped** (194.3 seconds).
- [x] `npm run verify:build` passed the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks; `git diff --check` was clean.
- [ ] Because this evidence entry changes the tree, rerun all three checks on the exact final tree before pushing; the exact-final result will be reported in the task handoff.


## Task 27 PWA install-guidance QA (2026-12-04; local browser evidence)

- [x] Focused regression `node --test --test-concurrency=1 --test-name-pattern='PWA install guidance' tests/mobile-savings-geometry.test.mjs`: **1/1 passed, zero skipped**. Covers iOS Safari steps, Android's event-gated prompt, prompt action, dismissal/focus return, `appinstalled`, and standalone-mode hiding.
- [x] Rendered simulated iOS Safari and Android Chrome profiles at a 390×844 phone viewport. Each document measured 390px wide and the guidance card 366px wide; no horizontal overflow was measured. Screenshots: `/workspace/pwa-install-ios.png` and `/workspace/pwa-install-android.png`. These are local browser emulations, not physical-device checks.
- [x] The one-time Impeccable detector on `src/components/InstallGuidance.svelte`, `src/AuthenticatedApp.svelte`, and `src/styles/accessibility.css` returned `[]` (run once; not repeated).
- [ ] Not performed: physical iOS/Android devices, actual screen-reader/assistive-technology passes, other browser engines, or live-Pages DOM interaction. No claim of complete safe-area, dynamic theme-color, or native-feel coverage is made; see the PWA gap audit in `PROJECT_AUDIT.md`.
- Final exact-tree full-suite/build/diff and independent-review results are included in the Task 27 completion handoff.


### Task 27 verification update (2026-12-04; before documentation/review closeout)

- [x] Focused hydrated Chromium command `node --test --test-concurrency=1 --test-name-pattern='PWA install guidance' tests/mobile-savings-geometry.test.mjs`: **1/1 passed, zero skipped**.
- [x] Serialized `npm test`: **322/322 passed, zero skipped** (194.98 seconds).
- [x] `npm run verify:build` passed: canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks. `git diff --check` was clean on the implementation tree before this evidence-only documentation update.
- [ ] Fresh independent read-only review and post-documentation final check set remain pending; normal push and push-triggered Pages result also remain pending. No manual workflow action has been taken.
- [ ] Physical iOS/Android, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unverified.


### Task 27 independent review disposition (2026-12-04)

- [x] Fresh read-only review of the full working-tree diff: no Critical or Important findings.
- [x] Deferred Minor closed by Task 39: the install-guidance component and prompt interception were removed, leaving install availability and UI to the browser rather than app-specific platform detection.
- [ ] Exact post-review verification, normal push, and any resulting Pages workflow status remain pending. No manual workflow action was taken.


### Task 27 final post-review verification (2026-12-04)

- [x] Focused hydrated Chromium PWA regression: **1/1 passed, zero skipped**.
- [x] Serialized `npm test`: **322/322 passed, zero skipped** (196.34 seconds).
- [x] `npm run verify:build`: canonical Svelte entry, five application assets, GitHub Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks passed.
- [x] `git diff --check` was clean after the independent review disposition. No source code changed after review.
- [ ] Deferred Minor: desktop Chromium install eligibility/UX was not tested; see the review disposition above.
- [ ] Physical iOS/Android, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unverified. The Pages workflow result is not known until the normal push-triggered run is available; no workflow was manually dispatched, cancelled, or retried.


### Task 28 initial QA checkpoint (before expanded tests, simulated-device assertions, and documentation closeout)

- [x] At that checkpoint, `node --test tests/safe-area.test.mjs` passed **5/5**, combined safe-area/PWA/mobile UX passed **19/19**, and serialized `npm test` passed **327/327 with zero skips** (199.72 seconds). Those counts are historical, not current-tree verification.
- [x] `npm run verify:build` and `git diff --check` passed at the initial checkpoint; the Impeccable detector returned `[]`.
- [x] The later independent review found no Critical or Important source issues. It identified that the browser check did not render public controls or a visible Look Studio toast; those surfaces remain covered only by source-level declaration assertions and are not represented as measured browser behavior.
- [ ] Native iOS/Android inset values and physical cutout/gesture-bar behavior, actual assistive technology, other browser engines, and live-Pages DOM remain unverified. See the final Task 28 record below for the current simulated-browser evidence and fresh checks.


### Task 28 final post-review verification (2026-12-04; local, pre-push)

- [x] `node --test tests/safe-area.test.mjs`: **8/8 passed, zero skipped**; combined safe-area/PWA/mobile-UX command: **22/22 passed, zero skipped**.
- [x] Hydrated Chromium PWA/device-profile regression: **1/1 passed, zero skipped**. Simulated iOS Safari and Android Chrome user agents at 390×844; injected representative safe-area tokens (top 28px, right 14px, bottom 24px, left 10px); measured the topbar, main-content side clearance, drawer padding, bottom navigation, and no horizontal overflow.
- [x] Serialized `npm test`: **330/330 passed, zero skipped** (193.95 seconds).
- [x] `npm run verify:build` passed; validated the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks.
- [x] The Impeccable detector returned `[]`. Independent read-only review found no Critical or Important source issues.
- [ ] Public floating controls and the visible Look Studio toast have source-declaration assertions only; their rendered safe-area bounds were not measured. The mobile drawer's computed padding is measured while closed.
- [ ] Native `env()` inset values, physical iOS/Android cutout and gesture-bar behavior, real Safari/Android Chrome, actual assistive technology, other browser engines, and live-Pages DOM remain unverified. This is Chromium user-agent emulation with injected CSS tokens, not physical-device validation.
- [x] `git diff --check` passed after the final evidence updates.
- [ ] Normal commit/push and the push-triggered Pages result remain pending. No workflow was manually dispatched, cancelled, or retried.


## Task 29 strict onboarding gate QA (2026-12-04; local verification)

### Automated checks

- [x] Controller navigation: `node --test tests/controller-navigation.test.mjs` — **67/67 passed**. Covers blocked incomplete-profile routes/navigation/history, completed-profile access, the `test-admin` fixture bypass, student Admin denial, and fail-closed storage.
- [x] Hydrated browser suite: `node --test tests/mobile-savings-geometry.test.mjs` — **35/35 passed**; focused onboarding regression — **16/16 passed**. The onboarding checks cover the five stages, modal presence and focus, Escape prevention, storage-failure unsaved/retry state, and no route unlock before completion.
- [x] Serialized `npm test`: **334/334 passed, 0 failed, 0 skipped**. Node reported `duration_ms 197323.492255` (197.323 seconds); Bash wall time was 197.551 seconds.
- [x] `npm run verify:build`: passed; validated the canonical Svelte entry, five application assets, GitHub Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks.

### Post-review persistence verification (commit `58c3983`; 2026-12-04)

- [x] TDD regression: the store-level silent no-op write test failed before the fix (`ok: true` instead of `false`); the hydrated browser test also showed a false `complete` stage before the fix. Both passed after the store began verifying the persisted normalized profile list.
- [x] `node --test tests/onboarding-store.test.mjs`: **15/15 passed**.
- [x] Hydrated onboarding parent test: **17/17 passed**, including `silentNoOpOnboardingWritesNeverShowCompletionOrUnlockRoutes`; the no-op case remains visibly unsaved, keeps the modal open at Review, and clamps a Savings request to Overview.
- [x] Post-fix serialized `npm test`: **336/336 passed, 0 failed, 0 skipped**. Node reported `duration_ms 230466.809358` (230.467 seconds); Bash wall time was 231 seconds.
- [x] Post-fix `npm run verify:build`: passed; the artifact checker validated the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend bundle.
- [x] The single Impeccable detector run returned `[]`. Independent review found no Critical issues; its one Important persistence issue was fixed and covered by the regressions above. One historical test-name wording Minor is deferred.

### Coverage limits and delivery status

- [x] Verified: local hydrated headless Chromium/CDP behavior and controller-level route/storage boundaries.
- [ ] Not verified: physical iOS/Android devices, native safe-area inset values, real Safari/Android Chrome, or real assistive-technology/screen-reader behavior. Injected Chromium profiles are not native-device evidence.
- [x] Independent whole-change review completed; its Important finding was fixed in `58c3983`. A historical test-name wording Minor is deferred.
- [x] Pre-push note (historical): before Task 29's push, the normal push and Pages result were pending. The preceding Task 28 run [47350811436](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47350811436) was read-only observed as failed (cause undetermined); it was not retried, cancelled, or manually dispatched and is not evidence for Task 29. The Task 29 result is recorded below.


### Task 29 post-push Pages workflow result (2026-12-04)

- [x] The authorized normal, non-force push advanced `main` from `7d37c1c` to `6154daa`. The naturally triggered [Pages workflow run 47372611308](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47372611308) for commit `6154daa` completed with **failure**: the `build` job failed and `deploy` was skipped.
- [x] GitHub Actions reported **334 passed, 2 failed, 0 skipped of 336**. One nested hydrated-browser subtest, `guidedSetupFitsMobileAndHonorsReducedMotion`, failed with `Inspected target navigated or closed` at `tests/mobile-savings-geometry.test.mjs:569`; its parent `guided onboarding enforces profile-scoped required setup` was also marked failed. The two reported failures are the child and its parent.
- [ ] The browser-target closure's root cause remains undetermined. The local post-fix suite (336/336) and `npm run verify:build` had passed; this Actions run is not green and does not verify deployment. No source fix or workflow retry was made. Run `47350811436` was not retried, cancelled, or manually dispatched.
- [ ] Physical iOS/Android, native inset behavior, real assistive technology, other browser engines, and live-Pages DOM interaction remain unverified.

### Task 29 page-loading race fix QA (commit `820f64e`; 2026-12-04)

- [x] Root cause reproduced: readiness `Runtime.evaluate` could hit the destroyed execution context immediately after `Page.reload`.
- [x] Retry is limited to known navigation-race errors inside the existing poll budget; other evaluation errors still fail, real failures remain visible, and a never-settling navigation still times out.
- [x] Focused onboarding/helper regression: **20/20 passed** three consecutive times.
- [x] Full `tests/mobile-savings-geometry.test.mjs`: **39/39 passed**.
- [x] Serialized `npm test`: **339/339 passed**; `npm run verify:build` passed; `git diff --check` clean.
- [x] [Pages workflow 47414873017](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47414873017) completed successfully, including build, test application, artifact upload, and deployment.
- [x] Live Pages entry returned HTTP 200 with title `MH Orbs — Business & Finance Club`; live asset hashes matched the local build at that commit.

## Task 30 local profile recovery controls QA (P1; 2026-12-04; local verification)

### Automated checks

- [x] Focused hydrated onboarding parent `node --test --test-concurrency=1 --test-name-pattern='guided onboarding enforces profile-scoped required setup' tests/mobile-savings-geometry.test.mjs`: **19/19 passed, zero skipped** (42.6 seconds).
- [x] Coverage includes fixture/local optgroup separation, `test-admin` absent from the student selector, switching without losing the outgoing draft, creation of a new local practice profile, reopening the saved setup, reset arm/cancel flow, confirmed reset returning to the default student fixture, and a refused reset that stays gated with unchanged onboarding bytes.
- [x] With the recovery surface open, the mobile layout had no document or dialog horizontal overflow; the profile select and action buttons fit; visible actions had accessible names and at least 44px height.
- [x] `node --test --test-concurrency=1 tests/controller-navigation.test.mjs`: **68/68 passed, zero skipped** (56.5 seconds), including the static recovery-surface boundary and unchanged no-identity/no-email/textarea onboarding constraints.
- [x] Serialized `npm test`: **342/342 passed, 0 failed, 0 skipped** (286.5 seconds).
- [x] `npm run verify:build`: passed; validated the canonical Svelte entry, five application assets, GitHub Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks.
- [x] `git diff --check`: clean after removing an accidental extra blank line at EOF in `tests/controller-navigation.test.mjs`.

### Boundary and delivery

- [x] Profile selection and reset remain browser-local; practice fixtures are shared samples and user-created profiles belong only to this browser. The public roster stays blank and no real student or financial data is used.
- [ ] Not verified: physical iOS/Android devices, native safe-area inset values, real Safari/Android Chrome, real assistive-technology/screen-reader behavior, other browser engines, and live-Pages DOM. Chromium/CDP emulation is not physical-device evidence.
- [ ] Normal commit/push and the push-triggered Pages workflow are performed after this evidence entry; the result is recorded in the completion handoff. Do not claim Task 30 live until a fresh successful run serves the new assets.

### Task 30 post-push Pages result (2026-12-04)

- [x] Task 30 was committed normally as `3804a77d89754557103a0b892941f36b1479987f` and pushed to `main`.
- [x] [Pages workflow 47418384719](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47418384719) completed with **success**; both `build` and `deploy` jobs completed.
- [x] Live entry returned HTTP 200 with title `MH Orbs — Business & Finance Club`; live `assets/index-DaiGnbTZ.js` and `assets/index-BkLXic-u.css` matched local `dist`, and the live `assets/app-DhLyqzvM.js` chunk contained `mh-orbs:request-new-profile` and `mh-orbs:request-reset`.
- [x] Task 30 is verified live. Physical iOS/Android, real assistive technology, other engines, and live-Pages DOM interaction remain unverified.

## Task 31 navigation and shell consistency QA (P2; 2026-12-04; local verification)

### Defect and fix

- [x] Reproduced: choosing the already-active page inside the open mobile drawer left the drawer open because the router returned before the shell could close it.
- [x] `src/lib/page-routes.js` now notifies the shell on same-page navigation so the drawer closes and focus returns to `#nav-toggle`, while skipping `pushState` to avoid a duplicate route entry.
- [x] The new drawer regression was observed failing before the fix (`data-open` stayed `true`).

### Automated checks

- [x] `node --test --test-concurrency=1 tests/page-routes.test.mjs tests/nav-gestures.test.mjs`: **10/10 passed, zero skipped** (31.2 seconds).
- [x] Same-page drawer case asserts closure, focus return to the opener, unchanged URL, and unchanged history length.
- [x] `node --test --test-concurrency=1 tests/controller-navigation.test.mjs`: **70/70 passed, zero skipped** (56.8 seconds).
- [x] All-route consistency check covers overview, savings, investing, business, activity, profile, and Look Studio: exactly one visible page view, correct `aria-current="page"` on every matching route target, and a live-region destination announcement.
- [x] Unsaved Savings draft values survive navigating to Investing and back.
- [x] Serialized `npm test`: **346/346 passed, 0 failed, 0 skipped** (286.7 seconds).
- [x] `npm run verify:build`: passed; validated the canonical Svelte entry, five application assets, GitHub Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks.
- [x] `git diff --check`: clean.

### Boundary and delivery

- [x] Four-tab quick bar with no More control, overlay drawer, focus return, deep links, and onboarding gate behavior remain unchanged except for the same-page drawer fix.
- [ ] Not verified: physical touch hardware, real screen-reader/assistive-technology behavior, other browser engines, native safe areas, and live-Pages DOM interaction.
- [x] Normal commit/push happened as `cfc21a1`; its naturally triggered Pages workflow [47420720917](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47420720917) completed with **success** (build + deploy).
- [x] Live Pages entry fetched 2026-12-04: HTTP 200, serving `assets/index-D6jmRAqh.js` + `assets/index-BkLXic-u.css`. A fresh `npm run build` from `cfc21a1` reproduced both hashes; the live CSS is byte-identical to local `dist`.
- [x] Served bundle contains Task 30 `mh-orbs:request-new-profile`/`mh-orbs:request-reset`, Task 27 install-guidance markers, and Task 31 `aria-current` navigation; served CSS contains Task 28 `env(safe-area-*)` tokens.
- [x] Task 31 is verified live.

## Docs-push workflow failures 47425481880 and 47443303470 (2026-12-04; cause undetermined, product unaffected)

- [x] The docs-only commit `8ab90fd` (Task 31 delivery records; no source, test, build, or workflow changes) triggered Pages workflow [47425481880](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47425481880), which failed in the `Test application` step after 175s with exit code 1.
- [x] The next naturally triggered push workflow [47430074536](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47430074536) (run 249, Task 32 commit `a51c858`) completed with **success** (test step 192s), passing the same suite that failed at run 248.
- [x] A second docs-only commit `db98036` (Task 32 delivery records; also `.md`-only) triggered workflow [47443303470](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47443303470), which failed the same way: `Test application`, exit code 1, after 238s — 46s longer than run 249 needed to pass the identical suite.
- [x] A third docs-only commit `9916743` (this evidence) triggered workflow [47444438397](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47444438397), which completed with **success**. Observed 2026-12-04 window: docs-only runs 2 failed / 1 passed at varying positions (175s, 238s failures; 192s, sub-3-minute passes), code runs 2/2 passed. This supports intermittency rather than a systematic docs-commit breakage; the root cause remains undetermined without admin log access.
- [x] Pattern and limits: both failures are on docs-only commits and both code commits passed (147–192s test steps), but the failure points vary (175s vs 238s) and raw logs are not retrievable without repository admin rights; only "Process completed with exit code 1" is public via check annotations. No test reads the changed `.md` files (source-verified). Root cause is undetermined; the historically documented real-Chromium CDP flake class (`tests/mobile-savings-geometry.test.mjs`, the only real-Chromium suite, central to Task 26) remains the prime suspect, unconfirmed. No workflow was edited, retried, cancelled, or manually dispatched.
- [x] Product impact is nil: `a51c858` is the latest code commit, was deployed green by run 249, and the live entry serves its byte-identical build. The `db98036` diff touches only `.md` files, which are not inputs to the published `dist` bundle, so the failed run 250 cannot change the live site.
- [ ] Diagnosis handoff for an admin: download the run 248/250 log archives (`actions/runs/<id>/logs`) and identify the failing test name; if it is the real-Chromium suite again, capture the CDP error line. The next code-bearing push will naturally produce another run; do not add empty commits to force retries.

## Task 32 system appearance and theme-color QA (P2; 2026-12-04; local verification)

### Defect and fix

- [x] Source-checked: startup resolved "system" mode to dark on every fresh load regardless of the OS scheme; OS scheme changes were only handled while Look Studio was open; `<meta name="theme-color">` was static.
- [x] `src/features/look-studio/system-mode.js` now owns scheme resolution, theme-color mapping (light `#f8fafd`, dark `#090d18`), dataset application, and change watching with cleanup.
- [x] Startup (`app.js`), the Look Studio controller, and onboarding all resolve "system" through the OS; browser chrome follows the real document surface only, never the Look Studio preview canvas.

### Automated checks

- [x] `node --test tests/system-mode.test.mjs` (new): **6/6 passed, zero skipped**.
- [x] `node --test tests/look-studio.test.mjs`: **27/27 passed**, including preview-canvas-must-not-clobber-chrome and light-look chrome regressions.
- [x] `node --test --test-concurrency=1 tests/controller-navigation.test.mjs`: **71/71 passed, zero skipped** (57.7 seconds), including the seeded `system`-mode startup regression under both OS schemes.
- [x] `node --test --test-concurrency=1 tests/page-routes.test.mjs tests/onboarding-store.test.mjs tests/design-system.test.mjs tests/mobile-ux.test.mjs tests/pwa.test.mjs tests/safe-area.test.mjs`: **54/54 passed**.
- [x] `npm run verify:build`: passed (canonical Svelte entry, five application assets, Pages base, no backend connectors).
- [x] Full serialized `npm test`: **355/355 passed, 0 failed, 0 skipped** (290.8 seconds), exit 0. `git diff --check`: clean.

### Boundary

- [ ] Not verified: physical devices, real assistive technology, other browser engines, native safe-area/theme-color behavior on real iOS/Android, and live-Pages DOM interaction.

### Delivery

- [x] Task 32 committed and pushed normally as `a51c858`; its naturally triggered Pages workflow [47430074536](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47430074536) (run 249) completed with **success**.
- [x] Live Pages entry fetched 2026-12-04: serves `assets/index-BpLMcr7b.js` + `assets/index-BkLXic-u.css`; the live JS is byte-identical to the local `dist` build of `a51c858` and contains the light theme-color value `#f8fafd` and the `(prefers-color-scheme: dark)` watcher.
- [x] Task 32 is verified live.

## UI cohesion and mobile-first polish delivery (2026-12-05; local verification)

Scope: page-heading system on all eight pages, shared empty-state component (12 render sites), compact privacy-banner disclosure, Overview/Business tool disclosures, mobile bottom-nav active indicator, retimed entry motion, page-title type-scale token. Working tree on top of `7cfbad4`; no feature, route, simulation, onboarding, Look Studio, or workflow change.

### Automated checks (final tree)

- [x] `npm test` (serialized): **355/355 passed, 0 failed, 0 skipped** (299.4 seconds), exit 0.
- [x] `npm run verify:build`: passed (canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, no backend connectors).
- [x] Pre-final run at handover tree: 355/355 (308.7s); one banner-copy regression found and fixed ("Information is not shared or synced…" restored the tested `/not shared or synced/i` phrase), then the exact-final rerun above.

### Browser layout audit (headless Chromium CDP against `dist` via `vite preview`)

- [x] No horizontal overflow at 390×844 (mobile emulation) on all eight routes: Overview, Savings, Investing, Business, Activity, Profile, Admin, Look Studio (`docScrollWidth === innerWidth`).
- [x] No horizontal overflow at 1440×960 on all eight routes.
- [x] Disclosure stress: opening the privacy banner, the Overview scenario-response disclosure, and all three Business disclosures introduces no overflow; the scenario form renders visible and interactive when its disclosure opens.
- [x] Page-heading contract per route (scoped selectors): exactly one `h1`, kicker present, `display: flex` + `justify-content: space-between`, action controls right-aligned on desktop and stacked on mobile.
- [x] Mobile document heights (390×844): Overview 5,207px (baseline 5,529px), Business 3,344px (baseline 5,041px), Activity 1,138px (baseline 286px with a one-line empty state).
- [x] Test interactions re-proven in-suite after the changes: mobile scenario save outcome reveal above fixed navigation, mobile Savings submit clearance, budget-stress slider clearance (all in `tests/mobile-savings-geometry.test.mjs`).

### Boundary

- [ ] Not verified: physical Android/iOS devices, real assistive technology, other browser engines, and live-Pages DOM interaction. No push was made in this session, so CI/Pages status for the eventual commit is pending the owner's push.

### Push, CI, and live-Pages evidence (added 2026-12-05 after push)

- [x] Delivered as commit `144e37b`, pushed normally to `main`; the naturally triggered Pages workflow [47512685177](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47512685177) completed with **success** (build + full test suite + deploy). No workflow was edited, retried, cancelled, or manually dispatched.
- [x] Live Pages entry fetched 2026-12-05: <https://oumark24.github.io/Business-and-Finance-Club/> serves `assets/index-CymCaude.js` + `assets/index-ByIUrEHt.css`, matching the local `dist` build of `144e37b` exactly.
- [x] This evidence paragraph is a docs-only diff (no product file changed vs `144e37b`); its push will trigger a fresh CI run on identical product code.


## Task 39 custom install UI removal QA (2026-12-06; local focused verification)

- [x] The regression check passed on simulated iOS Safari and Android Chrome profiles: neither app shell renders custom install instructions/actions, and Android's dispatched `beforeinstallprompt` event remains unprevented.
- [x] Existing viewport-fit and safe-area geometry checks remain active for both profiles, including top/side insets, drawer padding, bottom navigation, Android brand-link hit area, and no horizontal overflow.
- [x] Focused command `node --test --test-concurrency=1 tests/mobile-savings-geometry.test.mjs tests/safe-area.test.mjs`: **49/49 passed, zero skipped** (68 seconds).
- [x] Exact-SHA full verification ran in detached worktree `/tmp/mh-orbs-task39-verify-02395b3`, pinned to `02395b3fc379a37d20a9e0307843a47d92160844`; `git diff --check` was clean.
- [x] `npm test`: **390/390 passed**, zero failures or skips (246.8 seconds).
- [x] `npm run verify:build`: exit 0; generated PWA icons and validated the canonical Svelte entry, seven application assets, GitHub Pages base path, and no backend connectors in the public bundle. The successful build emitted non-blocking Svelte accessibility warnings for `BusinessPage.svelte` tab panels and the `BottomSheet.svelte` dialog; the snapshot used Svelte's default config because no Svelte config file is present.
- [x] The naturally triggered Pages workflow for the same SHA, [run 47723851125](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47723851125), completed successfully.
- [ ] No physical iOS/Android checks, real assistive-technology pass, other browser-engine check, or live-Pages DOM interaction was performed. No workflow was manually dispatched, cancelled, or retried.

## Task 40 shared page-frame gutters QA (2026-12-06; focused verification)

Scope: `.wrap` page-frame gutters, breakpoint token, independent safe-area maxima, and the 560px mobile frame cap without a second fixed gutter, per `DESIGN.md` §§1.4 and 4.1.

- [x] Regression-first follow-up: the new test failed on `min(calc(100% - 28px), 560px)` as expected; after removing the redundant subtraction, focused command `node --test --test-concurrency=1 tests/mobile-savings-geometry.test.mjs tests/safe-area.test.mjs` passed **52/52** (41 mobile geometry + 11 safe-area tests), zero skips.
- [x] The one-time Impeccable detector run on `src/styles/shell.css` and `src/styles/tokens.css` returned `[]`.
- [x] `git diff --check` passed after the mobile-width follow-up.
- [x] Exact-SHA verification in detached worktree `/tmp/mh-orbs-task40-verify-d5e9137`, pinned to corrected commit `d5e9137760f738b9c9d596cc314feb95278508f9`: `npm test` passed **393/393**, zero failures or skips (244.2 seconds); `npm run verify:build` passed; `git diff --check` was clean. The build emitted non-blocking Svelte accessibility warnings in `BusinessPage.svelte` tab panels and `BottomSheet.svelte` dialog.
- [x] Correction pushed normally to `main` as `d5e9137`; its naturally triggered Pages workflow [47725923700](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47725923700) completed successfully. No workflow was manually dispatched, cancelled, retried, or edited.
- [ ] Physical iOS/Android checks, real assistive-technology pass, other browser-engine checks, and live-Pages DOM interaction were not performed. No workflow was manually dispatched, cancelled, or retried.


## Task 41 root-document overscroll and tap-highlight QA (2026-12-06)

- [x] Focused safe-area command `node --test tests/safe-area.test.mjs`: **13/13 passed, zero skipped**.
- [x] Exact-SHA verification ran in detached worktree `/workspace/Business-and-Finance-Club/.worktrees/verify-task41-3f9e577`, pinned to code SHA `3f9e577a8fad3b65cfb5aeaebf99316997e82267`: `npm test` passed **395/395, zero skipped**; `npm run verify:build` and artifact validation passed; `git diff --check` was clean; the verification snapshot remained clean.
- [x] The naturally triggered Pages workflow [47729131369](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47729131369) for code SHA `3f9e577a8fad3b65cfb5aeaebf99316997e82267` completed successfully. No workflow was manually dispatched, retried, cancelled, or modified.
- [ ] Physical iOS/Android behavior, real assistive technology, other browser engines, and live-Pages DOM interaction were not independently checked.
## Design-branch drawer audit and Task 37 reconciliation (2026-12-06; workstream B, `audi/mh-orbs-design-system`)

Starting tree: clean at `a36cc57` ("feat(ui): implement approved MH Orbs design styling"), the Home/Profile styling slice; drawer CSS (`.nav-backdrop`, `body.menu-open`, `--color-scrim`, inboard swipe band) already committed at the tip; the swipe-preview rAF correction already committed in `tests/nav-gestures.test.mjs`. Docs read before editing: `DESIGN_RULEBOOK.md`, `DESIGN_DECISIONS_60.md`, `DESIGN.md`, `src/styles/tokens.css`, `TODO.md`, this checklist.

### Drawer state audit (settled behavior: swipe-open overlay, stationary app, dimmed scrim, no bottom More)

- [x] First audit run `node --test --test-concurrency=1 tests/nav-gestures.test.mjs`: **2/4**. Both failures shared one root cause — the swipe test still asserted the retired hard-coded scrim `rgba(0, 0, 0, 0.6)` while the committed shell correctly uses `var(--color-scrim)` (dark `rgba(2, 5, 12, 0.64)`). The assertion threw mid-test and left the drawer open, which cascaded into the same-page-close test failing its "drawer opens" step. In isolation that fourth test passes.
- [x] Fixed in `7d32b69` (test-only): the assertion now resolves `--color-scrim` from the loaded `tokens.css` and compares the backdrop's computed background-color to the token, keeping the dimmed-overlay requirement on the token contract instead of a literal.
- [x] Post-fix `node --test --test-concurrency=1 tests/nav-gestures.test.mjs`: **4/4** — inboard swipe opens the dimmed overlay with `topbar`/page/bottom-nav transforms `none` (stationary app), preview tracks the swipe (rAF correction verified), Escape/backdrop/page-choice/swipe-close all close with focus return, no More control, bezel/out-of-band/vertical gestures untouched.
- [x] `tests/portal-shell.test.mjs` and `tests/page-routes.test.mjs`: green (part of a 51-test focused run; the only failures were the Dark-Era design assertions recorded below).

### Task 37 (PWA viewport/browser-chrome metadata) verified DONE

- [x] `node --test tests/pwa.test.mjs tests/system-mode.test.mjs`: **13/13** (pwa 7/7, system-mode 6/6), covering the `interactive-widget=resizes-content` viewport, `viewport-fit=cover`, scheme-specific tags, dual-tag runtime sync, missing-meta `null`, and OS-scheme watching. `index.html` inspected directly: light `#f2f2f7`, dark `#080d18`.
- [x] TODO.md updated: Task 37 marked DONE with `fedda89` + verification evidence; the queue header now records that Tasks 1–37 are complete on this branch and the historical "push to origin/main" rule is superseded by branch-only pushes for this workstream.
- [x] Follow-up mismatch found and fixed in `f885e37`: the runtime `THEME_COLOR_BY_MODE.dark` still used the retired `#000000` (from `fedda89`) while `7e77c23` had already moved the static tag and manifest to the design canvas `#080d18`, so dark chrome flipped navy→pure black on first JS resolution. Runtime dark now equals the canvas; `system-mode` 6/6, `pwa` 7/7, `look-studio` 27/27 (dark-chrome expectations updated to `#080d18`; preview-canvas isolation assertions unchanged in meaning).
- [x] `npm run verify:build` green and `git diff --check` clean at both slices.

### a36cc57 Home/Profile styling slice status

- [x] Recorded as delivered: the tip commit applies the approved styling to Home/Profile with the scrim/drawer shell CSS included; no uncommitted drawer work remained in the tree at session start (verified `git status`), and the reported "unverified swipe-preview correction" is committed and passing (nav-gestures 4/4 above).

### Known remaining failures (pre-existing baseline, not regressions from this session)

- [x] RESOLVED 2026-12-06 (commit `db8a5fd`): the 9 design-system + 1 mobile-ux Dark-Era failures were triaged and reconciled. The dominant cause was real, not merely stale tests: the docs-import commit `8398819` had replaced `tokens.css` while 58 custom properties consumed by the approved components (Manrope display/financial faces, keypad/sheet/status/watchlist metrics, sheet springs, `--z-sheet`/`--z-toast`, focus-ring geometry, `--touch-min`) resolved to nothing. All were restored from their approving commits, base.css was rewired to `--font-display`/`--font-financial` with the Look Studio system-typography remap preserved, five scattered rgba gray literals were tokenized, and the remaining stale expectations (canvas art, hero balance token, solid-panel insets, remnant-scan scope, toast layer token, tabbar safe-area token) were aligned with the corrected system. Two later stale expectations were also reconciled: the Overview order assertion (balance hero now leads per DESIGN.md/C1, `fedc913`) and the Android brand-link visual (48px mobile-nav floor from `a36cc57`, `f3c8841`).
- [ ] Full `npm test` was intentionally not run this session (serialized suite is memory-heavy on this shared machine; past runs died with exit 137). Run it at the next meaningful milestone; a run that dies with 137 is recorded once as environment-limited, not retried repeatedly.
- [ ] Physical iOS/Android devices, real assistive technology, other browser engines, and live-Pages DOM interaction remain unverified (unchanged from earlier records).

## Design-branch milestone: token restoration and full-suite verification (2026-12-06; workstream B, `audi/mh-orbs-design-system`)

### Slices delivered after the drawer/Task 37 records above

- [x] `db8a5fd` — restored the 58 design tokens dropped by the docs-import commit (Manrope `@font-face` + `--font-display`/`--font-financial`, `--touch-min`, keypad/sheet/status/watchlist metrics, `--z-sheet`/`--z-toast`, focus-ring 3px/3px, springs, `--color-control-pressed`), rewired base.css headings/figures to the brand faces with the Look Studio `system` typography remap preserved, tokenized the brand and compact top-bar-button touch floors, replaced five rgba gray literals with tokens or in-system `color-mix`, and reconciled the stale Dark-Era design assertions. verify:build reports 7 application assets now that the bundled Manrope faces are referenced.
- [x] `fedc913` — Overview order assertion flipped to the approved hierarchy (balance hero first, shared learning flow after; one hero with wallet + savings still asserted).
- [x] `f3c8841` — Android profile brand-link expectation updated to the 48px mobile-nav floor; hit-slop assertions retained.

### Full-suite milestone (exact final tree `f3c8841`)

- [x] Serialized `npm test`: **392/392 passed, 0 failed, 0 skipped** (duration_ms 357522; exit 0). The first milestone run (exit 1, no OOM) surfaced the two stale expectations fixed above; the second run at the exact final tree is fully green.
- [x] `npm run verify:build`: green (canonical Svelte entry, 7 application assets, Pages base `/Business-and-Finance-Club/`, no backend connectors).
- [x] `git diff --check`: clean; tree clean and in sync with `origin/audi/mh-orbs-design-system` at `f3c8841`.
- [x] No exit-137/OOM occurred in either full-suite run on this machine (~7.7 GB shared); the earlier environment-limited caveat did not materialize this session.
- [ ] Physical iOS/Android devices, real assistive technology, other browser engines, and live-Pages DOM interaction remain unverified (unchanged standing limits). Push-triggered CI runs on the branch are observed only from the push records; no workflow was edited or manually dispatched.

## Selected-design main hardening (2026-12-08; `main` after Audi promotion)

### Fixed this session

- [x] `b913da6` — `--numeric-features` and `--onboarding-progress-height` restored to `src/styles/tokens.css` (undefined after `f997670`; consumed by OverviewPage.svelte:885 and OnboardingWelcome.svelte:1011). Focused design-system/portal-shell/page-routes suites 42/42 after fix.
- [x] `91809ff` — desktop topbar: `.top-right` compact persona rules moved to base so the 656px control stack no longer overlaps the centered brand above 1350px; CDP probe showed brand/control bounding boxes clear at 1440 and 1920.
- [x] `ea25b11` — `.dashboard-context` separator grouped with `#portal-summary`; CDP geometry check confirms the separator shares the summary's line at 390/768/1440 and no horizontal overflow; focused design-system/mobile-ux/overview-section-navigation/nav-gestures suites 44/44.
- [x] GitHub Pages: repo Pages setting switched from `build_type=legacy` (published raw source; live site stuck at "Opening MH Orbs…") to `build_type=workflow`. Workflow runs: `b913da6` → run 47978241751 success; `91809ff` → run 47979567566 success; `ea25b11` → run 47980544226 success. Live URL rechecked after deployment: `https://oumark24.github.io/Business-and-Finance-Club/` serves the hashed built entry (`assets/index-*.js`, 200), CSS/manifest/sw 200, all under the `/Business-and-Finance-Club/` base path.
- [x] Visual audit (headless Chromium CDP, 28 screenshots at 390/412/768/1440 across 7 routes): zero document horizontal overflow; drawer overlay, scrim `rgba(2,5,12,0.64)`, stationary page, 48px close control with aria-label confirmed at 390.
- [x] Swipe gestures verified with dispatched touch events: open band 40–64px with the gold cue at 48px marking its center (intentional affordance per `responsive.css` comment; the band was widened to a 24px safe margin up to ~45vw on 2026-12-09 — see that round's revision entry; the cue remains inside the wider region); close swipe, Escape, backdrop, opener, and focus trap all behave as settled.

### Full-suite milestone (exact final tree `ea25b11`)

- [x] Serialized `npm test`: **402/402 passed, 0 failed, 0 skipped** (duration_ms 327159; exit 0). No exit-137/OOM this session; the run was slowed by unrelated desktop load but completed.
- [x] `npm run verify:build`: green — canonical Svelte entry, 7 application assets, Pages base `/Business-and-Finance-Club/`, no backend connectors.
- [x] `git status` clean and in sync with `origin/main` at `ea25b11`.
- [ ] Physical iOS/Android devices, real assistive technology, other browser engines, and live-Pages DOM interaction beyond the spot checks above remain unverified.

### CI note (2026-12-08, run 47981387620)

- The docs-only push `7275307` failed CI with 401/402: `connectToPage aborts a target-list request that exceeds its readiness deadline` expected `TimeoutError`, got `AssertionError`. Same tree passed 402/402 locally, and the three prior pushes' runs passed, so this was not a product regression. Root cause (pre-existing since `8b0ae1e`): when the `AbortSignal.timeout` abort fires a hair before the wall clock crosses the fixed deadline, the catch takes the retry branch, the loop then exits on its condition, and the trailing deadline assert reported the expiry as `AssertionError`. Fixed by remembering the last retryable error and rethrowing it when the deadline expires; focused suite 41/41.
- Follow-up run 47982383505 (push `a33ce66`): the deadline fix held (no `connectToPage` failures), but `guidedSetupFitsMobileAndHonorsReducedMotion` then failed on its emulation sanity check — CI Chromium reported `innerWidth` 328 (scrollbar allowance) while `clientWidth`/`screenWidth`/`visualWidth` were exactly the requested 320 and the same tree passed 402/402 locally. Hardened the assertions to pin the layout viewport via `clientWidth`, keep `innerWidth` as a floor plus diagnostic payload, and measure page/wizard/recovery overflow against the actual laid-out width. Focused file 41/41 locally; the two CI failures were measurement-environment flakes, not product regressions (product code unchanged since the green `ea25b11` run 47980544226).

## Approved implementation round (2026-12-08, branch `vibe/mh-orbs-approved-impl`)

Scope: owner-approved Tasks 1–6 of the implementation brief (Task 9 approval system explicitly DEFERRED — draft-only behavior preserved, no queue, no thresholds, no auto-execution). Branch cut from `origin/main` `ad5efb3`; not merged to `main` pending owner approval.

### Commits on the branch

- `94fbef7` docs: sync stale Liquid-Glass-default claims; record owner decisions (Task 9 deferred; the X-stays note recorded here was superseded by the owner on 2026-12-09 — see the revision entry below).
- `2f9fafd` tokens: `--hit-slop`, `--duration-skeleton-shimmer`; new `tests/css-token-integrity.test.mjs` (fails on any consumed-but-undefined CSS variable across all 9 stylesheets).
- `d69e2d4` nav: Task 4 (drawer close control — implemented first as a gold X icon, then revised on 2026-12-09 to the owner-approved labeled "Close menu" text control; see the revision entry below) + Task 5 (menu toggle: control-family surface, hairline border, gold glyph, intentional press states).
- `9ff5bbb` home: Task 1 hybrid IA — Cash flow page (`src/pages/CashFlowPage.svelte`) extracted from Overview with every element id and app.js contract preserved; native `<details>` disclosures replace the Overview DOM surgery; routing/nav/Look Studio scope registered; dynamic cards re-anchored (cash cushion → Cash flow page; learning goals + city market stay on Home).
- `755a725` privacy: Task 2 — banner collapsed by default, hairline footnote treatment, muted text, no accent box; all copy stays in the DOM. Also pins the test-runner heap at 4 GB (the new page's SSR DOM made the heaviest happy-dom file flaky at the 2 GB default in tight environments).

### Automated evidence at `755a725`

- [x] `npm test`: **404/404 pass** (exit 0, ~299 s, serialized). Baseline at `ad5efb3` was 402/402; +2 from the new token-integrity test.
- [x] `npm run verify:build`: green — 7 application assets, Pages base `/Business-and-Finance-Club/`, no backend connectors in the public bundle; dist contains `data-portal-page="cash-flow"` and `data-portal-target="cash-flow"`.
- [x] Focused suites re-run during development: portal-shell, page-routes, shared-scenario-overview, overview-section-navigation, controller-navigation (78/78), design-system, nav-gestures, portal-shell.
- [ ] Not done here: CI run (branch not pushed/merged yet), owner device testing (below).

### Navigation revision (owner decision, 2026-12-09)

The owner revised the navigation direction after reviewing the candidate: the drawer close control is a **clearly labeled "Close menu" text button — no X glyph** (superseding the 2026-12-08 gold-X clarification), and the swipe-to-open activation region widens from the former 40–64px band to **a safe inner margin (24px) up to about 45% of the viewport width**. Swipe-to-close, Escape, backdrop dismissal, destination dismissal, focus restoration, the stationary dimmed backdrop, `aria-expanded` on the opener, and the top-left opener are unchanged. Implemented for the owner's merge review; `DESIGN_RULEBOOK.md` rule 12, `blocker.md` item 1, this checklist, and the coordination log were corrected to match.

**Revision evidence at `fe9901c`** (commits `5ed8a67` + `fe9901c` on top of `b728ee0`):

- [x] `npm test`: **404/404 pass** (exit 0, ~314 s, serialized). One earlier full-suite run at `5ed8a67` showed 403/404: `tests/mobile-savings-geometry.test.mjs` "budget-stress jump…" failed inside `connectToPage` (CDP connection setup, not a product assertion) and passed 41/41 on an immediate standalone re-run — the same real-Chromium environment-flake family recorded twice before in this log. The clean 404/404 run above is the recorded result for the final tree.
- [x] `npm run verify:build`: green — canonical Svelte entry, 7 application assets, Pages base `/Business-and-Finance-Club/`, no backend connectors.
- [x] `git diff --check`: clean.
- [x] Focused: nav-gestures **5/5** (new contract: visible "Close menu" label, no glyph, in-region swipe at 120px, out-of-region at 600px on the 390px harness viewport), portal-shell + design-system **36/36**, controller-navigation **78/78**, mobile-savings-geometry **41/41** standalone.
- [x] Final-diff inspection: product changes limited to `app.js` (activation region), `SideNavigation.svelte` + `responsive.css` (close control), plus docs/tests. No Task 9, no unrelated pages or business logic touched.
- [ ] Owner merge review pending; not merged, not deployed.

### OWNER — Pixel 9a real-device testing checklist (PENDING; do not tick until you run it)

Automated tests do not replace this pass. Run after the branch is merged and the Pages workflow deploys. One pass in system dark mode and one in light mode.

1. Navigation drawer
  - [ ] Menu button (top-left) opens the drawer.
  - [ ] The labeled "Close menu" control inside the drawer closes it; quiet drawer-header styling, no X glyph; comfortable tap target.
  - [ ] Backdrop tap closes; Escape closes (hardware keyboard only).
  - [ ] Choosing a destination navigates and closes the drawer; re-selecting the current page closes it.
2. Swipe gestures
  - [ ] A swipe starting near the left edge (from about a finger's width in) opens the drawer; a swipe starting as far in as roughly mid-screen (about 45% of the width) also opens it.
  - [ ] Swipe left inside the drawer closes it.
  - [ ] Swiping mid-page does not open it; gestures do not fight vertical scrolling on Home.
3. New Cash flow destination
  - [ ] Drawer lists Cash flow under Money; Home section-nav button "Monthly cash flow" routes there; third preview card "Open Cash flow" routes there.
  - [ ] Borough/job/home setup saves; Advance one month posts paycheck + bills; career training and housing buy/sell work.
  - [ ] Browser back returns without breaking state.
4. Home after the move
  - [ ] Balance hero, recent activity, three previews, shared scenarios, budget stress, wallet actions all present and ordered sensibly.
  - [ ] Budget stress and wallet actions disclosures open/close; +/− marker toggles; sliders update the estimate.
  - [ ] Household cash cushion card appears on the Cash flow page and follows wallet/savings changes.
5. Privacy banner
  - [ ] Collapsed by default; reads as a quiet footnote; expands in place; all privacy text readable.
6. Forms
  - [ ] Practice transfer with recipient + keypad amount; wallet↔savings move (decimal key works); shared scenario picker + save.
  - [ ] Tap every field once; no keyboard overlap.
7. Themes / Look Studio
  - [ ] Dark and light both consistent on Home, Cash flow, Look Studio; no low-contrast surfaces introduced.
  - [ ] Look Studio: style preset + density changes reach the Cash flow page; scope picker lists Cash flow.
8. Responsive / safe areas
  - [ ] Bottom nav never overlaps content; portrait and landscape both usable; browser chrome collapse does not clip the top bar.
  - [ ] One step of system font scaling: note any clipped labels.
9. Reduced motion (optional)
  - [ ] System "Remove animations" on: drawer opens/closes without partial-animation glitches.

## Overnight responsive & polish round — 2026-12-09 (branch `vibe/mh-orbs-approved-impl` only, not merged)

Scope: live-browser responsive QA plus the defects it surfaced. Owner review pending; nothing merged to `main`.

- **Live-browser responsive sweep** (`tests/responsive-overlap.test.mjs`, enforced): renders all portal routes at 320/390/820/1440 px in headless Chromium, hit-tests every interactive control, and asserts zero horizontal overflow, zero control collisions, a 44 px touch floor on touch viewports, and an accessible name on every control. Expanded states (all collapsibles open, dark + light look modes) and the three non-default Look Studio tabs are covered at phone and desktop. (`e2eb7fc`, `44a9182`, `1da4064`, `ed78307`)
- **Fixed — wrong-context boot toast** (`44a9182`): the toast mirror reacted to form messages written into hidden pages during boot, so every visit opened with an irrelevant "This is a comparison only…" note covering the top of the screen. Messages inside `[hidden]` containers now update inline only; regression test added (`toast-feedback` 7/7).
- **Fixed — invisible Look Studio palette cards in light mode** (`2501279`): color-tab palette buttons and exact-colors detail cards used raw white-alpha borders/fills that disappear on light surfaces; now derived from `currentColor` via `color-mix`, dark mode visually unchanged.
- **Verified — GitHub Pages deep links**: `?page=` deep links (e.g. `/Business-and-Finance-Club/?page=cash-flow`) return 200 and the app boots to that page; routing is query-based, so no `404.html` fallback is required. Unknown *paths* 404 per GitHub Pages default and are never produced by the app.
- **Extended sweep coverage** (`0fe5799`–`4580b25`): landscape-phone (844×390) viewport, admin route via the persona switcher, all 14 Look Studio style presets, and a `prefers-reduced-motion: reduce` pass joined the enforced sweep, which now also asserts visible heading order and no positive `tabindex`. The extension surfaced and fixed the landscape sticky-nav/topbar overlap below.
- **Fixed — landscape-phone sticky nav under topbar** (`0fe5799`): at ~844×390 the end-of-page clearance was width-capped at 760 px, so at max scroll the sticky Overview section nav parked under the sticky topbar; clearance is now `max-height`-based.
- **Fixed — heading order** (`4b98949`): Cash Flow, Investing, Profile, Savings, and Activity opened their first panel with an h3 directly under the page h1; promoted to h2 with identical styling.
- **New — onboarding responsive sweep** (`86e24b5`): `tests/onboarding-responsive.test.mjs` walks the real 5-stage modal flow with a fresh profile at 320×700, 390×844, and 844×390, asserting no overflow, a viewport-fitting dialog, the 44 px touch floor (label-wrapped inputs measured through their label hit area), and named form fields, per stage.
- **Verification**: full suite 406/406 (exit 0) at `44a9182` and exit 0 again at `86e24b5` with both sweeps included; `npm run verify:build` green at `2501279` and at `86e24b5`; focused look-studio/design-system/token tests 60/60; `npm audit` 0 vulnerabilities.
- [ ] Owner review + Pixel 9a device pass still pending (checklist above).

## Review-driven header/disclosure fixes — 2026-12-09 (isolated candidate branch)

- [x] The independent review found that the header required 8px of upward travel before revealing. A regression now checks a 1px upward movement after the header hides; it failed before the fix and passes with immediate reveal on any upward scroll.
- [x] The review also found that the open disclosure minus was double-escaped. A CSSOM regression asserts the parsed pseudo-element value; it failed against the old rule and passes with a single `\2212` escape.
- [x] Focused checks: `node --test tests/motion-enhancements.test.mjs` — **2/2**; `node --test tests/overview-section-navigation.test.mjs` — **2/2**.
- [x] Fresh `npm test` — **413/413 passed, 0 failed, 0 skipped** (303.19 seconds).
- [x] Fresh `npm run verify:build` — passed; canonical Svelte entry, seven application assets, Pages base, and no-backend artifact checks. Nonfatal accessibility warnings are confined to untouched `BusinessPage.svelte` and `BottomSheet.svelte`.
- [x] Follow-up independent review found no Critical, Important, or Minor findings; final post-documentation `git diff --check` passed. Keep this candidate unmerged from `main`.
- [ ] Physical iOS/Android device review and screen-reader/assistive-technology testing were not performed; the existing owner device-review checklist remains open.
