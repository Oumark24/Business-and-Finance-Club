# Guided Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-screen setup form with an optional, resumable five-stage student onboarding flow that preserves local-only profile behavior and returns to the Overview simulator.

**Architecture:** Keep `src/features/onboarding/store.js` schema v1 and its canonical profile mapping. Make the existing Svelte onboarding component own the five saved steps, best-effort persistence, and transient completion state; bind its active state into Overview so the simulator is replaced only while setup is open, while the shell and persistent navigation remain available.

**Tech Stack:** Svelte 5, Vite, existing browser-local stores and Look Studio mapping, Node test runner, headless Chromium via the existing CDP harness; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-03-guided-onboarding-design.md`

## Global Constraints

- Frontend-only and browser-local; add no backend, authentication, cloud sync, real participant data, live-market APIs, external service, or dependency.
- Keep the real roster blank and use only existing fictional local practice profiles; do not collect private identity, contact, address, or financial details.
- Preserve onboarding schema v1 and keys `mh-orbs-onboarding-profiles:v1` and `mh-orbs-onboarding-last-profile:v1`, canonical active-member mapping, and Student/Admin profile switching and reset behavior.
- Preserve the exact approved goals: “Keep monthly cash flow positive after the scenario’s bills”; “Build a reserve equal to one month of those bills”; “Run the income-drop/cost-increase stress test to see how the shortfall changes”.
- Keep NYC neighborhood choices as interests (not addresses), career lenses without salary promises, existing choice limits, and existing Look Studio appearance mapping.
- Mount setup inside Overview; keep the app shell, local-only notice, persistent navigation, responsive behavior, Lucide conventions, liquid-glass tokens, and GitHub Pages base path `/Business-and-Finance-Club/`.
- Progress writes are best-effort and never block navigation; visibly distinguish unsaved session-only changes from confirmed browser storage.
- The user explicitly authorized autonomous work directly on `main`, meaningful commits, and pushes of verified progress to `origin/main`; do not create or switch branches/worktrees, reset, discard work, or force-push.

## Review Focus

- When onboarding storage reads or writes are unavailable, the user expects the wizard to remain navigable, keep current values only in the session, visibly report unsaved state, and never claim completion; pin this with `browserStorageFailureLeavesDraftVolatileAndNeverShowsFalseSave`.
- When a profile switch occurs after an old-profile draft write fails, the user expects that draft to remain isolated by canonical profile ID and not appear under the new or Admin profile; pin this with `profileSwitchKeepsVolatileDraftUnderOriginalProfile`.
- When a completed profile is edited and the browser reloads before Review is saved, the user expects only confirmed edit progress to resume and no false completion claim; pin this with `completedProfileEditCanResumeAfterConfirmedDraftWrite`.
- When the nickname is blank/whitespace or at its 24-character boundary, the user expects inline, associated validation, focus on the required field, and the existing length limit; pin this with `nicknameValidationFocusesAliasAndPreserves24CharacterLimit`.
- At 320 px and 390 px with reduced motion enabled, the user expects long goal text and controls to remain reachable without horizontal overflow or nonessential movement; pin this with `guidedSetupFitsMobileAndHonorsReducedMotion`.

---

### Task 1: Guided student setup, profile-scoped persistence, and verified docs

**Files:**
- Modify: `src/components/OnboardingWelcome.svelte`
- Modify: `src/pages/OverviewPage.svelte`
- Modify: `src/AuthenticatedApp.svelte`
- Modify: `tests/mobile-savings-geometry.test.mjs`
- Modify: `README.md`
- Modify: `SCOPE.md`
- Modify: `TODO.md`
- Modify: `PROJECT_AUDIT.md`
- Modify: `QA_CHECKLIST.md`
- No onboarding store schema change or dependency addition unless a failing behavior test proves the existing API cannot satisfy the spec.

**Interfaces:**
- Consumes `activeMemberIdFromDemo(storage?) -> string | null`; `createPracticeProfile(input = {}) -> OnboardingProfile | null`; `loadOnboardingState(storage?) -> { state: { profiles: OnboardingProfile[], lastProfileId: string | null }, status: 'unavailable' | 'empty' | 'invalid' | 'loaded' }`; and `saveOnboardingState({ profiles, lastProfileId }, storage?) -> { ok: boolean, state: { profiles: OnboardingProfile[], lastProfileId: string | null }, error?: 'storage-unavailable' }` from `src/features/onboarding/store.js`. `OnboardingProfile` is exactly `{ id: string, alias: string, goals: string[], interests: string[], boroughs: string[], neighborhoods: string[], careers: string[], mode: 'light' | 'dark', accent: string, step: 1 | 2 | 3 | 4 | 5, completed: boolean, updatedAt: string }`; do not add fields or change schema v1.
- Consumes `lookPreferencesForOnboarding(preferences, { accent, mode } = {}) -> object`, `loadPreferences() -> object`, `savePreferences(value) -> { ok: boolean, preferences, error? }`, and `applyPreferences(root, preferences) -> void` from the existing Look Studio path.
- Produces `OnboardingWelcome` with bindable `active: boolean` (`let { active = $bindable(false) } = $props()`); each active stage is identifiable by `data-onboarding-step="welcome|personalization|goals|preferences|review|complete"`, and persisted stages announce “Step N of 5” through a labelled semantic progress indicator. Completion is transient, not step 6.
- Adds one hydrated Chromium parent test `guided onboarding supports profile-scoped optional setup` to `tests/mobile-savings-geometry.test.mjs`, with named sequential subtests using the file’s existing Vite/CDP/Chromium/teardown helpers and the real `/Business-and-Finance-Club/?page=overview` route.

- [ ] **Step 1: Add the hydrated Chromium regression before production UI edits**

  Add the parent test and these subtests with behavior assertions, not source-text checks:

  ```js
  await t.test('welcome stays inside Overview with privacy and shell navigation', ...);
  // Assert the Welcome stage is inside #overview-page, the app shell/navigation
  // remains visible, privacy says browser-only/not synced/not secure, and no
  // private identity, contact, address, or financial fields are present.

  await t.test('five stages validate, focus, and retain exact goals', ...);
  // Assert five persisted steps only; blank/whitespace nickname focuses the
  // labelled input and exposes its aria-describedby error; headings receive
  // focus after Continue; goal labels equal the three exact Global Constraints.

  await t.test('choice limits and copy stay within the approved profile options', ...);
  // Assert at most 3 learning interests, 2 career lenses, and 4 neighborhoods;
  // neighborhoods are NYC interests, and copy makes no salary promise.

  await t.test('Skip returns to Overview without completing on every stage', ...);
  // Visit each persisted stage, Skip for now, then assert the simulator is
  // visible and that the active profile's completed flag remains false.

  await t.test('completion returns directly to Overview and edits resume', ...);
  // Finish setup, assert transient completion then Go to Overview; reload and
  // assert no wizard; Edit setup opens Personalization; a confirmed edit draft
  // reloads at its saved step and remains incomplete until Review is saved.

  await t.test('profile changes isolate drafts and Admin skips student setup', ...);
  // Switch between two canonical local profiles, then Student/Admin; assert
  // aliases, saved step, and volatile drafts never cross profile boundaries.

  await t.test('browserStorageFailureLeavesDraftVolatileAndNeverShowsFalseSave', ...);
  // Throw for onboarding-key reads/writes only; assert visible unsaved status,
  // retained current values, working Back/Continue/Skip, and no completion.

  await t.test('profileSwitchKeepsVolatileDraftUnderOriginalProfile', ...);
  // Fail the old profile's final write, switch away and back in the same tab;
  // assert its draft returns only under the original canonical profile ID.

  await t.test('completedProfileEditCanResumeAfterConfirmedDraftWrite', ...);
  // Edit a completed profile, make a confirmed draft write, reload, and assert
  // Personalization/draft state resumes without a completion claim.

  await t.test('nicknameValidationFocusesAliasAndPreserves24CharacterLimit', ...);
  // Assert whitespace is rejected with field focus/description; 24 characters
  // are accepted and the input keeps maxlength=24.

  await t.test('guidedSetupFitsMobileAndHonorsReducedMotion', ...);
  // At 320px and 390px with reduced motion emulated, assert no horizontal
  // overflow, named/reachable controls with 44px touch targets, visible focus,
  // and no movement animation.
  ```

  Also assert the Preferences stage previews the existing accent/theme choices and saves through Look Studio using the existing mapping and exact accent/mode values. Existing reset behavior remains covered by `tests/controller-navigation.test.mjs`.

- [ ] **Step 2: Run the new test and observe the expected RED**

  Run: `node --test --test-name-pattern="guided onboarding" tests/mobile-savings-geometry.test.mjs`

  Expected: FAIL on missing guided-step DOM/behavior in the current single-form implementation; Chromium launches and the test reaches the app, with no syntax/import/setup error.

- [ ] **Step 3: Implement the five saved stages and transient completion in `OnboardingWelcome.svelte`**

  Keep existing choice IDs, limits, schema, store APIs, canonical profile ID, privacy constraints, and Look Studio path. Map Welcome/Personalization/Goals/Preferences/Review to persisted steps 1–5; never persist completion as step 6. Autosave the active profile when values change and on Back/Continue/Skip, without blocking navigation. Validate the nickname at Continue and Finish, associate the inline message with the field, focus that field on error, and focus the new stage heading after rendering. Keep Skip on every stage; make writes best-effort, preserve failed drafts in a session-only map keyed by canonical profile ID, and show a persistent unsaved warning until a later write succeeds. If storage cannot be read, clearly mark the current draft as not confirmed saved. On profile change, flush under the old ID before loading the new profile. Completed profiles remain on the dashboard until Edit setup is selected; editing starts at Personalization and only a confirmed edit draft becomes incomplete and resumable. Provide a brief, purposeful stage-entry transition for spatial continuity using only `opacity` and `transform`, with the existing `--duration-standard` and `--ease-standard` tokens; do not animate layout dimensions. Respect both the global reduced-motion media query and Look Studio reduced-motion preference by using an opacity-only or instant variant, and move keyboard focus immediately without waiting for animation. Completion feedback is immediate and must not delay keyboard-initiated Finish; no celebration effect or motion library.

- [ ] **Step 4: Mount and gate the flow within Overview while preserving the shell**

  Remove the global onboarding mount from `AuthenticatedApp.svelte`. Mount `<OnboardingWelcome bind:active={onboardingActive} />` in `OverviewPage.svelte`; when active, show the wizard in the Overview content area and hide the simulator content, while keeping the TopBar, privacy notice, side/mobile navigation, and access to other pages. When skipped or completed, reveal the normal Overview. Admin profiles render neither the student wizard nor its status card.

- [ ] **Step 5: Run the focused browser regression and resolve failures**

  Run: `node --test --test-name-pattern="guided onboarding" tests/mobile-savings-geometry.test.mjs`

  Expected: PASS for all named subtests, the full guided flow, failure/recovery state, profile isolation, completion/edit/resume, exact labels, Look Studio mapping, shell navigation, reduced motion, and mobile bounds. Fix product behavior rather than weakening assertions; rerun until green.

- [ ] **Step 6: Update project documentation with current evidence**

  Update README usage text; update SCOPE’s current implementation snapshot while retaining the frontend-only boundary and history; append a dated current audit entry to `PROJECT_AUDIT.md` without rewriting prior findings; append exact browser/accessibility evidence to `QA_CHECKLIST.md`; and keep Task 25 marked in progress in TODO until review and push are complete. Explicitly distinguish automated browser checks from physical-device and real screen-reader checks, which are not available here.

- [ ] **Step 7: Run focused and full verification before review**

  Run, and read each result: `node --test --test-name-pattern="guided onboarding" tests/mobile-savings-geometry.test.mjs`; `node --test tests/controller-navigation.test.mjs` for existing navigation, profile-switch, and reset regressions; `npm test`; `npm run verify:build`; `git diff --check`. Expected: all tests/build/diff checks pass, including zero responsive overflow at 320 px, 390 px, tablet, and desktop; record limitations instead of claiming any unrun check.

- [ ] **Step 8: Commit the verified feature locally for independent review**

  Make one meaningful feature commit on the already-authorized `main` after focused/full tests and documentation are green. Do not push until the independent read-only review and any required fix pass are complete.

- [ ] **Step 9: Obtain an independent read-only code and test review**

  Generate the review package with `superpowers/subagent-driven-development/scripts/review-package` for the range from the pre-task base commit through the feature commit. Dispatch a fresh read-only reviewer using `/home/ubuntu/.agents/skills/requesting-code-review/code-reviewer.md`, providing this plan, the spec, the package, all five Review Focus cases verbatim, and any ledgered rulings. The reviewer must not edit files. Re-grade findings by user impact: fix Critical/Important findings in one test-first pass; record Minor findings as deferred and report them.

- [ ] **Step 10: Fix review findings, then run the Impeccable detector once**

  For each Critical/Important finding, add and run its focused regression RED before the smallest fix, then confirm GREEN and rerun `npm test`. After all UI changes (including review fixes), run exactly once: `/home/ubuntu/.agents/skills/impeccable/scripts/impeccable detect --json src/components/OnboardingWelcome.svelte src/pages/OverviewPage.svelte src/AuthenticatedApp.svelte`. Record the detector result; do not rerun it.

- [ ] **Step 11: Complete Task 25’s evidence record**

  After the review/fix gate, change Task 25 to DONE and add the verified feature commit SHA plus exact test/build/browser evidence. Commit this TODO-only completion update with a concise message; do not rewrite earlier audit or QA history.

- [ ] **Step 12: Push reviewed work and verify synchronization**

  Push the reviewed commits to `origin/main` with a normal fast-forward-only push. Verify `git status --short --branch`, `HEAD`, and `origin/main` agree. Do not manually dispatch the Pages workflow.
