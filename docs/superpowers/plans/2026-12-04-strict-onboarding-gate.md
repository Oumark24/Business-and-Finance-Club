# Strict Student Onboarding Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Require every student to complete and locally save onboarding before using any portal route or action, while preserving the `test-admin` bypass and the current no-login PWA.

**Architecture:** Keep completion data in the existing onboarding store and enforce access in both the route controller and the onboarding surface. Render the active incomplete-profile flow in a native modal `<dialog>`; its browser modal semantics isolate the shell, and its `cancel` event is prevented. Add observable controller and hydrated-browser regressions, then update project docs from verified results.

**Tech Stack:** Svelte 5, Vite, browser-local storage, Node built-in test runner, and the repository’s existing hydrated Chromium test harness. Add no dependencies and no backend.

**Spec:** `docs/superpowers/specs/2026-12-04-onboarding-pwa-roadmap-design.md`

## Global Constraints

- The app stays no-login and no-backend; nothing in this flow asks for legal identity, contact details, real financial information, or a real address.
- No real student roster; the roster stays blank during development.
- Do not include “Skip for now” in any stage or error message.
- While the active student profile is incomplete, render the wizard in a native modal `<dialog>` opened with `showModal()`.
- Browser-storage failure is fail-closed.
- The fixture profile `test-admin` bypasses student setup; a completed local student profile enters normally.
- Preserve the installed PWA shell, GitHub Pages base, DM Sans, Liquid Glass, safe-area work, and browser-local data model.
- Physical iOS/Android and real assistive-technology behavior remain explicitly unverified unless separately tested.

## Review Focus

1. **Missing, malformed, or unavailable onboarding storage:** a student stays gated, sees that data is unsaved, and can retry without a false completion claim.
2. **Profile identity mismatch or a partially completed legacy draft:** only the active profile’s confirmed completion unlocks; drafts resume without unlocking.
3. **Direct URL followed by Back/Forward `popstate`:** all route sources remain clamped to Overview until completion, with unrelated query data preserved.
4. **Admin and role boundary:** `test-admin` bypasses student setup, while an ordinary student still cannot enter Admin.
5. **Very short/narrow mobile viewport and virtual keyboard:** the current step remains scrollable, its primary action stays reachable, and focus is not obscured.

---

### Task 1: Enforce the gate in routes and onboarding UI

**Files:**
- Modify: `tests/controller-navigation.test.mjs`
- Modify: `tests/mobile-savings-geometry.test.mjs`
- Modify: `app.js` — route decision in `showPortalPage()`
- Modify: `src/components/OnboardingWelcome.svelte` — dialog, stage focus, save/error copy

**Interfaces:**
- Consumes: existing `loadOnboardingState()` from `src/features/onboarding/store.js`; the current member ID from `app.js`; existing `showPortalPage(page)` route entry point; current five-stage Svelte wizard and local draft store.
- Produces: an internal completion predicate keyed to the active member; non-Overview routes resolve to Overview until that predicate confirms completion; the onboarding wizard exposes `#onboarding-dialog` as an open native modal while incomplete and closes only after successful completion plus the explicit Overview action.

- [ ] **Step 1: Write controller and hydrated-browser regressions before changing production code.**

  In `tests/controller-navigation.test.mjs`, cover: (a) an incomplete student requesting Savings/Admin through visible navigation and direct route/history changes stays at Overview; (b) a completed local profile navigates normally; (c) `test-admin` bypasses student setup but a student is still denied Admin; and (d) missing/corrupt storage stays fail-closed. Seed a completed profile in the shared setup for unrelated navigation tests, while first-run/setup tests explicitly begin with an incomplete profile.

  In `tests/mobile-savings-geometry.test.mjs`, replace “optional setup” and Skip expectations with assertions that the native dialog is open, contains the current stage, remains open after Escape, keeps focus inside while incomplete, and exposes no Skip action. Make the save-failure case verify a visible unsaved/retry state and no route unlock. Update `revealOverviewSimulator()` to complete the actual five-stage setup. Add small/short phone and landscape dialog-scroll/action-reachability assertions using the existing browser harness.

- [ ] **Step 2: Run the new tests and confirm they fail for the missing gate, not test/setup errors.**

  Run separately to avoid the shared hydrated-Chromium session contending for DevTools:

  ```bash
  node --test tests/controller-navigation.test.mjs
  node --test tests/mobile-savings-geometry.test.mjs
  ```

  **Expected:** the new incomplete-route, dialog-isolation, Escape, and locked-storage assertions fail against the current optional/skip behavior; no import or harness errors.

- [ ] **Step 3: Implement the route boundary in `app.js`.**

  Add an internal `hasCompletedOnboarding(memberId)` predicate. Return `true` only for the explicit fixture ID `test-admin` or a matching completed local profile; normalize profile IDs using the existing store convention. Missing IDs, absent profile records, malformed storage, or store read errors return `false`. Apply the predicate in `showPortalPage()` before choosing any non-Overview route. Preserve the existing Admin role check, Overview fallback, query parameters, and GitHub Pages path; make the visible page, current route state, and browser history agree on Overview when a request is blocked.

- [ ] **Step 4: Implement modal onboarding behavior in `OnboardingWelcome.svelte`.**

  Immediately before this edit, reread `/home/ubuntu/.agents/skills/impeccable/reference/craft-floor.md`. Move the existing wizard into a native `<dialog id="onboarding-dialog">`; open it with `showModal()` whenever the active student profile remains incomplete; prevent its `cancel` event; focus the active stage heading on open and stage changes; and close it only after persisted completion and **Go to Overview**. Remove `skipForNow()`, its control, and copy that suggests skipping. Retain profile-scoped drafts and all five stages. On storage failure, keep the choices in-session, show an explicit unsaved/retry message, and do not report success. Use existing DM Sans/Liquid Glass tokens and safe-area variables; keep the phone action row reachable without horizontal overflow or a second horizontal scroll region.

- [ ] **Step 5: Run the focused suites and production build.**

  ```bash
  node --test tests/controller-navigation.test.mjs
  node --test tests/mobile-savings-geometry.test.mjs
  npm run verify:build
  git diff --check
  ```

  **Expected:** focused navigation and hydrated mobile tests pass; production build checks the canonical Svelte entry, GitHub Pages base, and no-backend artifact; diff check is clean. Record actual totals in the project docs in Task 2.

- [ ] **Step 6: Commit the complete gate and its tests.**

  ```bash
  git add app.js src/components/OnboardingWelcome.svelte tests/controller-navigation.test.mjs tests/mobile-savings-geometry.test.mjs
  git commit -m "feat: require onboarding before portal access"
  ```

### Task 2: Make the project documentation match verified behavior

**Files:**
- Modify: `README.md`
- Modify: `SCOPE.md`
- Modify: `TODO.md`
- Modify: `PROJECT_AUDIT.md`
- Modify: `QA_CHECKLIST.md`

**Interfaces:**
- Consumes: the route and modal behavior from Task 1; exact test/build outputs from the final serialized test run; the prior verified Task 28 push at `7d37c1c` and failed Pages run `47350811436` (cause undetermined; never retry/cancel/dispatch it).
- Produces: consistent required-onboarding descriptions, corrected Task 28 status, a complete Task 29 record with observed evidence, and explicit unverified device/assistive-technology coverage.

- [ ] **Step 1: Run the serialized final suite before writing evidence into docs.**

  ```bash
  npm test
  npm run verify:build
  ```

  **Expected:** the full suite runs serially with zero failures; the production build checks the canonical Svelte entry, GitHub Pages base, and no-backend artifact. Capture exact totals and duration for Task 2’s documentation.

- [ ] **Step 2: Update `README.md` and `SCOPE.md`.**

  Replace optional/skippable onboarding claims with the strict five-stage gate, browser-local progress/save behavior, and the `test-admin` exception. Keep the no-login/no-backend, fictional NYC simulation, blank-roster development, salary-promise, GitHub Pages, and current mobile-navigation boundaries accurate.

- [ ] **Step 3: Correct Task 28 and add Task 29 in `TODO.md`.**

  Mark Task 28’s prior push as complete at `7d37c1c`; state that its Pages run `47350811436` failed for an undetermined reason and was not retried or manually dispatched. Add Task 29’s strict-gate goal, completed implementation summary, final test/build evidence, review disposition, and any observed normal-push Pages result. Do not copy the old “push pending” checkpoint as current status.

- [ ] **Step 4: Append implementation evidence to `PROJECT_AUDIT.md` and update `QA_CHECKLIST.md`.**

  Record the actual route, dialog, storage-failure, profile-bypass, browser, suite, and build results. Mark physical iOS/Android and real assistive-technology behavior unverified; do not imply the injected Chromium viewport profiles prove native safe-area values.

- [ ] **Step 5: Run documentation integrity checks and commit.**

  ```bash
  git diff --check
  npm run verify:build
  git add README.md SCOPE.md TODO.md PROJECT_AUDIT.md QA_CHECKLIST.md
  git commit -m "docs: record required onboarding flow and verification"
  ```

  **Expected:** clean whitespace/diff check, passing production verification, and all five docs consistently distinguish verified facts from unverified coverage.

### Task 3: Whole-change review and normal push

**Files:** no new files; review the full change from base commit `7d37c1c` through the final commit.

**Interfaces:**
- Consumes: Task 1 code/tests, Task 2 documentation, and the ledger entries for each completed task.
- Produces: verified final evidence, a read-only independent review disposition, and a normal push to `origin/main` only after all checks pass.

- [ ] **Step 1: Verify the committed change range and working tree.**

  ```bash
  git status --short --branch
  git log --oneline -5
  git diff --check 7d37c1c..HEAD
  ```

  **Expected:** the planned code and documentation commits are on `main`, the full-range diff check is clean, and there are no unrelated changes. Task 2 already captured the single final full-suite/build run; do not repeat it unless the review fix pass changes source.

- [ ] **Step 2: Run the Impeccable detector once after all UI edits and obtain one fresh read-only review.**

  Use the project’s established Impeccable detector command once. Build the review package for `7d37c1c..HEAD` and ask one independent reviewer to inspect source, tests, docs, accessibility and routing boundaries, using this plan’s Review Focus verbatim. The reviewer must not edit files. Fix only Critical/Important findings in one TDD pass, rerun the serialized full suite and production build, and record deferred Minor findings.

- [ ] **Step 3: Verify the exact tree and current Pages workflow before pushing.**

  Check `git status --short --branch`, the precise commit diff, and current workflow/run state using the configured GitHub access. Confirm the only push is a normal, non-force push of verified commits on `main`. Never manually dispatch, retry, or cancel run `47350811436`.

- [ ] **Step 4: Push normally and inspect only the naturally triggered workflow.**

  ```bash
  git push origin main
  ```

  **Expected:** the push fast-forwards normally; inspect only the Pages workflow naturally triggered by that push. Do not retry or cancel it. Record its actual result, or state that it remains in progress if the task must hand off before completion.

## Self-review

- **Spec coverage:** P0 route and modal isolation, all five existing stages, save/error behavior, profile-scoped resume, no Skip, test-admin/completed-profile access, direct/history routes, responsive layout and safe areas are covered in Task 1. P1–P4 are documented as future priorities, not implemented in this increment. Privacy, product constraints, all five project docs, and verification caveats are covered in Task 2. The full suite runs once before evidence is written; review, workflow, and push rules are covered in Task 3.
- **Step scan:** Each implementation step has an exact file, behavior, command, and observable expected result; tests precede application edits. The Impeccable craft-floor read is immediately before the first UI edit.
- **Type/interface consistency:** The only cross-task contract is the existing `loadOnboardingState()` store plus the active member ID and `showPortalPage(page)` controller; Task 1 produces persisted-completion gating, which Task 2 documents without introducing another API.
- **Review Focus coverage:** malformed/unavailable storage, profile-scoped completion, route/history events, Admin bypass/role boundary, and constrained mobile viewport are each explicitly assigned browser/controller assertions in Task 1.
- **Proportion:** Two deliverables (strict gate and five project-doc corrections) produce a short plan; the rest is the required full-branch verification/review/push contract.
