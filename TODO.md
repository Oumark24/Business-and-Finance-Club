# MH Orbs Sequential Build Queue

> **Design authority (2026-12-06):** `DESIGN.md` and `src/styles/tokens.css` now define the iOS-native visual system. They supersede every earlier Liquid Glass, Dark Editorial, per-page atmosphere, and DM Sans-default instruction in this file. Brand faces remain Manrope (display/figures) and DM Sans (UI) with the SF Pro stack as fallback. Do not resurrect glass panels, radial page washes, or page-specific color environments. Look Studio may still override `--look-*` skin values, but not layout, spacing, type metrics, or status colors.

> **O1: start with Task 1 and work in order.** Task 37 is DONE on Globe. Task 38 (solid-first Look Studio default) is also DONE on Globe — the Audi overlap cleared and the approved preset is the existing `minimalism` ID (see below). Read `PRODUCT.md` and `SCOPE.md` first. This is a fresh, code-checked queue—not a continuation of the example list numbered 1–49 from an earlier discussion. That list was illustrative only: do not claim its items are complete, create task 50, or infer history from it.

## Operating rules for this run

- O1 is the **single writer** on the shared `main` branch. Do not dispatch parallel coding agents, create competing branches, or let other agents push while this run is active. A roughly ten-agent workflow is a later owner discussion.
- Before each task, check `git status --short --branch`. If the tree is not clean, or the current branch is not `main`, inspect and report before touching anything. Preserve work; never reset, force-push, or overwrite changes you did not create.
- Do only the next `READY` task. Implement the smallest independently testable change, add/update focused tests, run the commands listed for that task, review `git diff`, then create one meaningful commit for that task. Do not batch unrelated work or leave broken code on `main`.
- Push each completed, verified task commit to `origin/main`, as requested. A push starts the existing GitHub Pages workflow automatically. Leave the workflow unchanged; do not manually dispatch/cancel/retry it. The owner handles live-site testing and any workflow follow-up. Report a workflow result only if one is already available; do not let its failure silently change product scope.
- Do not add a backend, authentication, remote data, or real identity mapping in this queue. Never put actual participant names, contacts, IDs, financial data, or addresses into browser storage or fixtures.
- If a focused check fails, investigate the cause before changing code. After two distinct reasonable hypotheses fail, stop rather than cycling retries; report the exact command/error, the smallest blocker/decision, and the last green commit. If your partial changes cannot be made green safely, revert only your own uncommitted task changes after confirming their diff; never undo earlier work.
- Keep commits small and independently pushable. Run `npm test` and `npm run verify:build` at the milestones named in tasks and before final handoff. Do not run repeated full suites when focused tests answer the question.
- **Current browser-test concurrency:** `npm test` runs Node test files sequentially (`--test-concurrency=1`) because real-Chromium/CDP suites can contend for DevTools targets under parallel execution. This replaces the earlier “run the browser file alone” workaround; the 2026-12-03 CI diagnosis is tracked in Task 26 below. If the serialized full suite fails, reproduce the failing test and investigate rather than assuming harmless flakiness.

## Verified current baseline (already present; not new queue tasks)

- [x] Svelte/Vite static application with Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio pages; query-based navigation and mobile drawer/navigation.
- [x] Public browser-local simulation with explicit no-login, no-sharing, no-security, and no-real-financial-data warnings; local reset control and confirmation are present (ordinary reset/cancel behavior is implemented; storage-failure hardening is queued separately).
- [x] Separate public alias/club-role roster store that starts empty in development (`src/features/public-roster/store.js`, `src/pages/AdminPage.svelte`). This is distinct from the five fictional local practice personas seeded by `app.js` for simulation testing; those fixtures are not the real participant roster.
- [x] Local onboarding UI/store for alias, learning interests, borough/neighborhood interests, career lenses, accent, and light/dark mode (`src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`).
- [x] Three shared learning prompts with choices, profile-specific opportunities/twists, saved per-profile local progress, and reflection (`src/sim/shared-scenarios.js`, `src/pages/OverviewPage.svelte`). Saving now requires both the first-step choice and opportunity response; it records scenario progress only, without changing wallet, savings, or activity.
- [x] Fictional monthly cash-flow calculation and manual month advance, borough rent rules, jobs/career training with visible course/payroll milestones, housing, savings interest, a read-only income/bill stress test, savings goals/planner, invented investment assets/trades, fictional property/mortgage/equity, one local business P&L/settlement with estimated post-launch wallet balance, and a personal wealth summary (`src/sim/`, `app.js`, `src/pages/`).
- [x] Admin roster role labels explicitly say Member, Officer, and Treasurer are labels only, not permissions (`src/pages/AdminPage.svelte`).
- [x] Relevant focused test files exist under `tests/` for onboarding, scenarios, cash-flow, stress, savings, investing, property, business, wealth, roster, routes, accessibility, and build artifacts.

### Strict post-roadmap review — current status (2026-12-04)

Tasks 1–12 record the original implementation work, not a guarantee that every acceptance criterion survived later strict review. The source-checked follow-up queue and dated evidence are recorded in `PROJECT_AUDIT.md`, `QA_CHECKLIST.md`, and Tasks 13–29 below.

- **Confirmed present:** local fictional simulation, blank real roster, fictional life backgrounds/events, the three approved goals, NYC market indicators, balanced fixture purchases, pending loan requests, local admin aggregates, resumable profiles, and the strict persisted-onboarding gate.
- **Completed frontend follow-ups:** Tasks 13–28 record repairs to business drafts, canonical onboarding profiles/goals/appearance, marketplace accounting, mobile drawer access, NYC context, reset failures, event previews, Admin copy, release QA, cleanup, PWA installation guidance, and safe-area coverage. Task 29's independent review found and the fix commit `58c3983` closed a silent no-op onboarding-write gap; the post-fix suite passed 336/336 and the artifact build passed. That push and later naturally triggered runs are now green (see Current CI status).
- **Still intentionally later or blocked:** Task 9 needs Oumar’s decisions on action categories, thresholds, and reviewer roles. Real-participant identity, authentication, server authorization, cross-device state, and backend services remain outside this frontend queue. Physical iOS/Android and real assistive-technology behavior remain unverified.
- **Current CI status (updated 2026-12-04):** CI is green again. Four consecutive naturally triggered Pages runs completed with **success**: [47411268966](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47411268966) (`b9aaa6d`), [47414873017](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47414873017) (`820f64e`, deployed), [47418384719](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47418384719) (`3804a77`, deployed), and [47420720917](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47420720917) (`cfc21a1`, deployed). The earlier Task 28 failure [47350811436](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47350811436) at `7d37c1c` stays historical with an undetermined cause; it was never retried, cancelled, or manually dispatched. As of this update the live Pages entry serves the `cfc21a1` build (`assets/index-D6jmRAqh.js`, `assets/index-BkLXic-u.css`), byte-identical to a fresh local build, and the live bundle contains the Task 27 install-guidance, Task 28 safe-area, Task 30 recovery, and Task 31 navigation markers. Never manually dispatch, cancel, or retry a workflow.

## Queue

### Task 1 — Align reset behavior with the local data it promises to clear (**DONE for ordinary success/cancel paths** — failure-hardening follow-up is Task 20; original commit `c95c444`)

**Goal:** Fix a confirmed mismatch: the reset confirmation says local roster entries are cleared, but `resetLocalDemo()` removes only the simulation state while the public roster uses a separate storage key.

**Prerequisites:** None. Keep all changes local to the existing browser-storage behavior; do not add a backend.

**Likely files:** `app.js`, `src/features/public-roster/store.js` only if needed, `tests/controller-navigation.test.mjs`, and possibly `tests/public-roster.test.mjs`.

**Acceptance criteria:**
- After the user confirms reset, both the simulation data and browser-local public roster are cleared, matching the existing confirmation. The roster returns to its blank default.
- If the user cancels, neither store changes.
- Saved scenario progress and Look Studio settings remain intact.
- The status/result message accurately reflects what was cleared. If storage fails, do not claim the persistent reset succeeded.
- Add regression coverage for a populated roster, confirm/cancel behavior, and preservation of scenario and appearance data. No real identity, network call, or backend is introduced.

**Focused checks:** `node --test tests/controller-navigation.test.mjs tests/public-roster.test.mjs`; `git diff --check`.

**Commit:** `fix: clear local roster when resetting simulation`

**Copy-ready prompt:**

> Implement TODO.md Task 1 only. Source evidence: the UI reset confirmation says local roster entries will be cleared, but `resetLocalDemo()` currently removes only `mh-orbs-local-demo-v1`; the separate roster key is `mh-orbs-public-roster:v1`. First extend the reset regression test to create a local roster entry and verify that confirmed reset clears it while preserving scenario progress and Look Studio settings; verify cancelling preserves both simulation and roster data. Then make the implementation and status message match the existing promise, with honest failure handling if browser storage cannot be changed. Do not add identity data, auth, backend, network calls, or unrelated UI work. Run the focused checks above, commit this fix alone, and push the verified commit to `origin/main`; leave the normal Pages workflow unchanged and do not manually dispatch it.

### Task 2 — Canonical local learner profile and simulation state (**DONE** — commit `dac5107`; verified 2026-12-01)

**Goal:** Make an onboarding-created fictional local profile the same durable identity used by the existing simulation, without adding a backend or collecting real identity.

**Prerequisites:** Task 1 reset behavior is corrected and tested. Preserve the current blank real roster, existing fictional development fixtures, UI, and local-only warnings.

**Likely files:** `src/features/onboarding/store.js`, `src/components/OnboardingWelcome.svelte`, `app.js`; add a small profile/data-layer module only if it reduces coupling; focused tests such as `tests/onboarding-store.test.mjs`, `tests/controller-navigation.test.mjs`, and/or a new profile-state test.

**Acceptance criteria:**
- A stable local fictional profile ID is canonical across onboarding, the core simulation, and saved scenario progress.
- At least two user-created local profiles can each hold independent wallet/savings, economy/history, goals, investments/trades, business, proposals/activity, and scenario progress; switching and reload do not cross-contaminate them.
- Existing saved browser state is preserved or migrated safely; malformed/unavailable storage is reported without destructive overwrite. Reset/switch behavior stays visible and documented.
- Existing test/admin/sample fixtures remain clearly fictional development fixtures; the separate real roster stays blank. No legal-identity field, secure-auth claim, network call, or backend is introduced.
- Focused tests prove profile isolation, onboarding-save/reload/switch behavior, migration compatibility, reset behavior, and no network dependency.

**Focused checks:** `node --test tests/onboarding-store.test.mjs tests/shared-scenarios.test.mjs tests/controller-navigation.test.mjs`; add/run the new profile-state test if created; `git diff --check`.

**Commit:** `feat: unify local profiles and simulation state`

**Copy-ready prompt:**

> Implement TODO.md Task 2 only. Read PRODUCT.md and SCOPE.md. First inspect the current `main` tree and keep all work on `main`; do not dispatch other agents. The concrete gap is that `OnboardingWelcome.svelte` saves `practice-${memberId}` records to `mh-orbs-onboarding-profiles:v1`, while `app.js` owns a separate `mh-orbs-local-demo-v1` member list and simulation state. Make one stable fictional local profile ID the source of truth for onboarding and simulation. Preserve old local saves safely, the existing fictional fixtures, separate scenario state, the blank real roster, all current privacy language, and Look Studio settings. Add focused tests proving two onboarding-created profiles remain isolated across switch/reload and that bad/unavailable storage does not destroy data. Do not add auth, backend, real participant identities, network requests, or a broad rewrite. Run the focused checks above, review the diff, commit this task alone, and push the verified commit to `origin/main`. The normal Pages workflow will start on push; do not manually trigger or modify it. Report SHA, checks, push, and any blocker.

### Task 3 — Individual fictional origins and starting circumstances (**DONE** — commit `c5951ae`; verified 2026-12-01)

**Goal:** Give each local learner a distinct, respectful fictional starting life that can support different outcomes.

**Prerequisites:** Task 2 complete; keep new backgrounds fictional and deterministic.

**Likely files:** new/updated `src/sim/` profile/scenario model; `app.js` only for wiring; `src/pages/OverviewPage.svelte` or a focused profile/life component; new focused `tests/` module.

**Acceptance criteria:** Each profile has a stable, reproducible fictional life setup for age 19 or 20, born-in-NYC or moved-to-NYC origin, family circumstances, and starting financial class/resources. Profiles may begin across a wide range of wealth; use invented values and no guaranteed salaries. Choice of profile seed controls deterministic results for tests and reloads. Avoid stereotypes, sensitive real-world inference, and live NYC prices. The sample profiles are development fixtures only.

**Checks:** focused life-profile model/UI tests; related profile persistence tests; `git diff --check`.

**Commit:** `feat: add individual fictional life backgrounds`

**Prompt:** Build Task 3 after Task 2 only. Add a small deterministic, per-profile fictional life-background model and a clear way for the student to understand their starting circumstances. Cover age 19–20, born/moved NYC origins, varied family dynamics and starting financial class/resources. Respect the content/privacy guardrails in SCOPE.md; do not derive anything from real participants, promise salaries, or add a backend. Add focused repeatability, diversity, validation, and reload tests. Commit and push only this task after checks pass.

### Task 4 — Choice-driven opportunities and life events (**DONE** — original commit `40f8583`; NYC-context follow-up completed by Task 19, commit `286d564`)

**Goal:** Move from isolated prompt choices to an understandable ongoing fictional life in which choices and random events can change outcomes.

**Prerequisites:** Tasks 2 and 3 complete; do not change the unresolved simulation time cadence.

**Likely files:** `src/sim/shared-scenarios.js` or a focused `src/sim/life-events.js`; Overview or a focused scenario component; profile persistence; focused model/UI tests.

**Acceptance criteria:** Events and opportunities belong to the selected profile and relevant NYC market context; they are reproducible from a saved seed/state for testing and reload, but still create varied life paths. Choices have visible trade-offs and consequences. A saved event cannot advance the wrong profile or duplicate its financial effects. The currently manual month control remains as-is until time-advance rules are decided; do not invent automatic turns or synchronous shared-city changes.

**Checks:** scenario/life-event unit tests; UI flow tests for switch/reload/one-time consequence; related local-state tests.

**Commit:** `feat: add profile-specific life events`

**Prompt:** Build Task 4 only after the profile and life-background models exist. Add a testable choice/event cycle whose state, opportunities, and consequences belong to one local profile, remain reproducible after reload, and cannot settle twice. Keep agency, luck, age-appropriate content, and fictional NYC rules clear. Do not change the product's unresolved game-time cadence. Add focused tests, commit one task, and push after verification.

### Task 5 — Integrate the three approved learning goals (**DONE** — commit `38387e4`; verified 2026-12-01)

**Goal:** Make the three approved goals visible, personalized, and trackable without replacing them with unrelated onboarding preferences.

**Prerequisites:** Task 2 complete so goal progress can be attached to one canonical local profile.

**Likely files:** `src/features/onboarding/store.js`, `src/sim/budget-stress.js`, Overview/Profile components, `app.js` state wiring, focused goal tests.

**Acceptance criteria:** The exact three goals are represented: (1) positive monthly cash flow after scenario bills; (2) reserve target equal to one month of the active scenario's bills; (3) an income-drop/cost-increase stress test showing the changed shortfall. Progress uses the active profile's current fictional data, survives reload, and does not leak between profiles. Stress sliders remain read-only/temporary unless a separate approved requirement changes that. Provide understandable success/shortfall states; never imply real financial advice.

**Checks:** goal-progress and budget-stress unit tests; onboarding/profile switch/reload tests; focused Overview UI test.

**Commit:** `feat: track the approved finance learning goals`

**Prompt:** Implement Task 5 only. Preserve the three approved goals verbatim in scope. Connect existing monthly cash flow, available reserve, and stress simulation to profile-specific progress. The reserve target must equal one month of that profile's scenario bills. Do not write stress-slider changes into balances or add goals/rankings in place of the approved set. Test positive/zero/negative cash flow, reserve below/equal/above one month of bills, both shocks, profile isolation, and reload.

### Task 6 — NYC neighborhood, borough, city, and market layers (**DONE** — commit `f9ef327`; verified 2026-12-01)

**Goal:** Extend current borough-level fictional policies into clearly separated geographic/economic analysis layers.

**Prerequisites:** Tasks 2 and 3 complete; do not use live-market data or exact addresses.

**Likely files:** small `src/sim/` geography/market model, existing `src/sim/monthly-economy.js`, Overview/Profile or a focused analytics component, tests.

**Acceptance criteria:** Personal figures remain distinct from neighborhood, borough, NYC-wide, and broader-market indicators. Use fictional, documented rules and deterministic fixtures; no live prices, exact addresses, or unsupported claims about actual NYC economics. A profile's neighborhood interests are preferences, not a claim about where a real student lives. Keep class-wide participant analytics out of student views.

**Checks:** pure model tests for layer aggregation and profile isolation; responsive/accessibility test for the new view.

**Commit:** `feat: add fictional NYC market context`

**Prompt:** Implement Task 6 only. Add a small fictional data model and user-facing analysis for personal, neighborhood, borough, NYC, and broader-market scales. Label invented values as fictional; do not fetch live data or infer a participant's address. Keep personal state and any group aggregation separate and preserve the admin-only class-analytics boundary. Test aggregation, empty/missing layers, and clear labels.

### Task 7 — Student businesses and peer marketplace (**PARTIAL after strict review** — fixture purchases exist but seller accounting is incomplete, and business setup bypasses the draft rule; follow-ups are Tasks 13 and 17; original commit `3016f2c`)

**Goal:** Evolve the current one-business P&L and local idea form into a student-run fictional products/services market.

**Prerequisites:** Tasks 2 and 6 complete. Until Task 9, new student businesses remain drafts; only fictional development fixtures may be tradable.

**Likely files:** `src/sim/small-business.js` or focused marketplace model; `src/pages/BusinessPage.svelte`; `app.js` or a local repository adapter; focused marketplace/business tests.

**Acceptance criteria:** Students can create a fictional product/service listing, review price/cost/trade-offs, and complete a practice peer transaction with inventory/cash/activity updated consistently. Ordinary student-to-student trades execute without admin approval. Until Task 9 implements the owner-decided launch-review workflow, student-created businesses remain drafts and listings cannot become tradable; use only fictional development fixtures for local marketplace testing. After approval exists, approved listings may trade without another review. During the browser-only phase, counterparties/listings are clearly local fictional profiles and cannot be represented as shared with another device. No actual money, delivery, external contact, or legal business activity.

**Checks:** tests for listing validation, available inventory, purchase/sale conservation, duplicate submission, insufficient funds, profile isolation, and browser-local notice; focused Business UI test.

**Commit:** `feat: add a local student business marketplace`

**Prompt:** Implement Task 7 only. Build on existing business math, not a replacement. Add fictional product/service listings and ordinary peer trades, which must not wait for admin approval. Until Task 9's owner-approved launch-review flow exists, keep new businesses as drafts and use only fictional development fixtures for tradable listings; never bypass business-launch approval. In the current no-backend app, keep all listings/counterparties local and visibly fictional; do not imply another student's device can see them. Make wallet, seller proceeds, inventory, and activity updates consistent and atomic. Test both success and failure paths and preserve the existing business P&L.

### Task 8 — Fictional banking and loan learning flow (**DONE** — commit `81c4331`; verified 2026-12-02)

**Goal:** Teach banking and borrowing trade-offs in the simulation without creating real financial services.

**Prerequisites:** Tasks 2, 5, and 6 complete; keep loan requests pending until the review policy is decided and implemented.

**Likely files:** a small `src/sim/` account/loan model; Overview or focused Banking page/component; local profile persistence; tests.

**Acceptance criteria:** Deposits/transfers remain fictional internal ledger movements. A loan offer/application shows principal, rate, payment, duration, and consequences in plain language. Loan request/approval is a pending consequential action, not an automatic cash grant. No real bank, payment, credit check, legal agreement, or actual interest rate claim. Admin thresholds/roles remain configurable only after the open policy decision is settled.

**Checks:** model tests for amortization/repayment, limits, invalid inputs, default/early payoff if included, and profile isolation; UI tests for disclosure and pending state.

**Commit:** `feat: add fictional banking and loan practice`

**Prompt:** Implement Task 8 only after its dependencies. Add a fictional, age-appropriate banking/loan learning flow with transparent assumptions and no real financial connection. Route any loan through a visible pending-review state; do not decide thresholds or reviewer permissions on your own—use a safe default/configuration point and note the unresolved decision. Test exact arithmetic, invalid/edge values, repayment, and no duplicate funding.

### Task 9 — Consequential admin approval queue (**BLOCKED** — needs owner decisions on action categories, thresholds, and reviewer roles; see BLOCKERS.md)

**Goal:** Add a transparent review path for exceptional actions while preserving ordinary no-approval peer trades.

**Prerequisites:** Tasks 7 and 8 complete, plus explicit owner decisions on action categories, thresholds, and reviewer roles. Stop here if those decisions remain open.

**Likely files:** focused approval model/store, `src/pages/AdminPage.svelte`, `BusinessPage.svelte`, loan/investment flows, tests.

**Acceptance criteria:** Business launch requests, loans, and explicitly designated high-value asset/investment actions can be submitted, reviewed, approved/rejected with a reason, and audited in the fictional simulation. Ordinary peer trades bypass this queue. Any approval thresholds and reviewer roles must come from an explicit owner decision; do not assume local role selection is secure. Until backend auth exists, label this as a local workflow prototype, not enforceable club control.

**Checks:** approval state-machine tests (pending/approve/reject/retry), ordinary trade bypass tests, duplicate/idempotency tests, admin UI accessibility tests.

**Commit:** `feat: add consequential simulation approvals`

**Prompt:** Implement Task 9 only after the owner has decided the action categories, thresholds, and reviewer roles. If those decisions are still open, stop this task and report exactly what is needed; do not invent policy. Ordinary peer trades must remain instant. Build a local-only approval prototype for allowed consequential requests, with reasons and an audit trail, and label its non-security boundary. Test the state machine and bypass path.

### Task 10 — Personal progress and admin-only class insights (**DONE** — commit f76117b; verified 2026-12-02)

**Goal:** Help students analyze their own progress and provide aggregate class insight only in the Admin area.

**Prerequisites:** Tasks 2, 5, and 6 complete. Personal-only student progress and admin-only aggregates may proceed; comparative student views require owner approval of the coordinator proposal.

**Likely files:** `src/pages/ProfilePage.svelte`, `src/pages/AdminPage.svelte`, a focused analytics model, tests.

**Acceptance criteria:** Students see only their own profile's progress and personal data. Any whole-class rollup is only in Admin and is shareable only by an admin action. Never rank students by wealth or disclose real identities. The student-view policy in the current approved scope is personal-only; optional anonymous comparisons are a coordinator proposal requiring owner approval first.

**Checks:** tests for profile scoping, admin-only visibility, aggregate privacy/empty data, and no rankings; accessibility tests for charts/labels if charts are added.

**Commit:** `feat: add private progress and admin insights`

**Prompt:** Implement Task 10 only. Add profile-specific student progress plus admin-only aggregate simulation insights. Enforce visibility in the model and UI (not only hidden styling). Do not create peer rankings. Do not add anonymous comparison unless the owner has approved the coordinator proposal. Use fictional simulation records only and test student/admin boundaries and empty cohorts.

### Task 11 — Calm onboarding and local profile controls (**PARTIAL after strict review** — setup UI exists; seeded-profile alias integration, exact financial-goal choices, active appearance wiring, and accessible mobile navigation follow-ups are Tasks 14–16 and 18; original commit `dbe8bad`)

**Goal:** Refine the existing onboarding into a clear, resumable flow while preserving the secure identity step for the later backend phase.

**Prerequisites:** Task 2 complete; use the already implemented profile/goal preferences from earlier queue tasks. Do not collect real identities.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`, `src/AuthenticatedApp.svelte`, profile/navigation controls, focused UI tests.

**Acceptance criteria:** A student can create/edit a fictional pseudonym/profile, select goals, neighborhood interests, career lens, and theme, save progress, resume the last local profile, switch profiles, and access a visible reset. The development roster stays blank and onboarding never asks for real legal identity. Document the future secure flow as: select real participant identity, then create pseudonym; implement that step only with a later approved secure backend and private admin mapping. No exact addresses.

**Checks:** UI tests for first run, resume/incomplete progress, switching, reset confirmation, keyboard/mobile accessibility, and local-only notices.

**Commit:** `feat: polish local student onboarding`

**Prompt:** Implement Task 11 only after Task 2. Make the local fictional-profile setup calm, personal, and resumable, including goals, NYC interests, career lens, appearance/theme, profile switch, and visible reset. Do not add real identity selection or identity fields to local storage; that final launch step is backend-blocked by design. Keep the real roster empty and test the complete local path.

### Task 12 — Release and content-safety verification (**DONE for CI/build/deploy** — exact main SHA and 276/276 tests recorded in QA_CHECKLIST.md; current browser/accessibility checks remain separate follow-up in Task 23; Task 9 excluded as owner-blocked)

**Goal:** Confirm the approved frontend scope is coherent, accessible, and safe to hand over before a release decision.

**Prerequisites:** Tasks 1–11 complete, or any owner-blocked item is explicitly reported and excluded from completion claims; the public artifact must match the scope of what actually shipped.

**Likely files:** relevant tests, `QA_CHECKLIST.md`, and only focused corrections to product files.

**Acceptance criteria:** Relevant tests, full `npm test`, `npm run verify:build`, `git diff --check`, GitHub Pages base/artifact checks, and a deliberate privacy/content/accessibility pass are green. Documentation matches actual behavior. No backend/network connector, real data, secret, accidental roster, ranking, unsafe content, or false sharing/security claim appears in the public artifact. This task does not manually dispatch Pages workflow or claim a live-site deployment is verified.

**Checks:** `npm test`; `npm run verify:build`; `git diff --check`; review the built artifact and matching tests.

**Commit:** `test: verify frontend roadmap completion`

**Prompt:** Run Task 12 only after earlier frontend items are complete. Verify the actual artifact and user-visible language against PRODUCT.md and SCOPE.md; fix only relevant, evidenced problems. Do not implement the future backend, change hosting, manually run Pages deployment, or call a deployment verified from a local build. Report exact checks and any remaining owner decisions.

## Later, separately approved work — not part of Tasks 1–12

- Secure authentication and an admin-managed launch roster of about 30–35 real participants.
- Private server-side real-identity-to-pseudonym mapping and any code-based verification.
- Shared cross-device simulation state, peer trades, market layers, approval enforcement, admin class analytics, and audit logging.
- Backend/database selection, security/privacy review, data retention, account recovery, and deployment architecture.
- AI provider research and implementation with no recurring paid API usage; deterministic guidance remains available without AI.
- The later redesign of agent workflows for about ten concurrent contributors. First complete and review the single-writer sequential phase; do not assume ten agents may safely push the same `main` branch.


## Post-completion strict-review follow-up queue

These tasks were added after reviewing the actual code on `main` at `ae1a4a2a88cdc0925ae89c12f46f07fee220e061` and reconciling the owner-supplied audits. Follow them in order. They are frontend/local-simulation corrections; none authorizes backend, authentication, remote data, real identity, or a Task 9 policy decision. Before each task, verify the `main` working tree is clean and preserve changes you did not create. Each task gets its own focused tests, diff review, meaningful commit, and push; do not batch unrelated work.

### Task 13 — Keep new student businesses as drafts until Task 9 (**DONE** — commit `eb9c8f5`; controller-navigation 55/55, small-business 6/6, `npm run verify:build` green; pushed 2026-12)

**Goal:** Stop the existing Business setup form from creating an operating business and charging startup/permit costs before the owner-approved launch-review workflow exists.

**Acceptance criteria:**
- A student can save a local business idea/plan as an unlaunched draft; submitting a plan does not create an operating business, debit the wallet, record a startup activity, or imply approval.
- Existing business math, the local idea form, and non-launch planning remain usable.
- Preserve Task 9’s `BLOCKED` status. Do not invent approval categories, reviewers, thresholds, or a shortcut that calls `approveLoan`.
- Tests prove both the draft path and that the wallet/business/activity remain unchanged until an explicit later, owner-approved flow exists.

**Likely files:** `app.js`, `src/pages/BusinessPage.svelte`, business/controller tests, `PROJECT_AUDIT.md` if behavior changes.

**Prompt:** Implement TODO Task 13 only. Correct the business setup/launch behavior against Task 7’s current draft-until-Task-9 rule. Keep idea submission and planning educational and browser-local, but do not create an operating business or charge startup/permit costs before an approved launch workflow exists. Add focused regression tests for both the saved draft and no-charge/no-launch result. Do not invent Task 9 policy or add a backend. Run the focused tests and `npm run verify:build`, inspect the diff, make one commit, and push it to `main`.

### Task 14 — Make onboarding use the active canonical practice profile (**DONE** — commit `707ce5a`; controller-navigation 56/56, onboarding-store 9/9, `npm run verify:build` green; pushed 2026-12)

**Goal:** Ensure first-run setup saves the nickname and preferences against the actual local simulation profile the student is using.

**Implementation note:** Deliberately mapped the alias to the selected simulation member (including seeded `test-student`) via the `mh-orbs:local-profile-alias` listener in `app.js`; onboarding records keep the canonical `practice-<memberId>` ID. The test harness now injects `localStorage` so `app.js` resolves onboarding records like a real browser. The harness renders Svelte via SSR without hydration, so the first-run regression test exercises the component's save contract (canonical record + alias event) at the app.js layer.

**Acceptance criteria:**
- A newly created `practice-*` profile resumes, switches, and reloads with the same nickname/preferences and simulation state.
- The seeded `test-student` path cannot silently save setup to `practice-test-student` and then have the app reject its alias event. Either direct first-run setup to a newly created practice profile or deliberately map the alias to the selected profile; keep seed fixtures clearly fictional.
- Switching profiles cannot apply one profile’s nickname or preferences to another. The development roster remains blank and contains no real identities.
- Update the existing test that currently asserts the mismatched alias behavior; add a regression test for the intended first-run profile path.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`, `app.js`, `tests/controller-navigation.test.mjs`, `tests/onboarding-store.test.mjs`.

**Prompt:** Implement TODO Task 14 only. Trace the current first-run profile ID end to end. Make the onboarding record and selected simulation member share one stable fictional ID; ensure alias saves update the correct visible profile and switch/reload restores the same profile. Keep seeded test personas fictional and separate from the real roster. Do not collect real identities or add a backend. Replace tests that encode the current mismatched seeded alias with tests for the intended path. Run focused checks, inspect the diff, commit and push this task alone.

### Task 15 — Put the three approved finance goals in onboarding (**DONE** — commit `8650b47`; onboarding-store 13/13, controller-navigation 56/56, design-system + mobile-ux 20/20, `npm run verify:build` green; pushed 2026-12)

**Goal:** Give students the exact goal choices Oumar approved, rather than presenting generic learning interests as those goals.

**Implementation note:** Onboarding goal IDs now match `src/sim/learning-goals.js` (`positive-cash-flow`, `one-month-reserve`, `stress-test`) so onboarding choices and tracked goals cannot drift. Old generic picks (`budgeting`, `saving`) are not goals and normalize away from existing browser-local records; broader interests (`investing`, `business`, `career`, `explore`) persist as a separate capped optional list. The progress model itself is unchanged.

**Acceptance criteria:**
- Onboarding offers these three choices with their exact meaning: positive monthly cash flow after the active scenario’s bills; a reserve equal to one month of those bills; and an income-drop/cost-increase stress test that shows how the shortfall changes.
- Chosen goals persist with the active fictional practice profile and survive reload and profile switching.
- The progress model continues to calculate from that profile’s actual fictional policy and reserve; the stress control remains read-only and does not move balances.
- Any broader interests such as investing, entrepreneurship, or exploring work are clearly separate optional learning interests, not substitutes for or renaming the three approved goals.
- Tests cover all three choices, persistence, profile isolation, and empty/partial selection states.

**Likely files:** `src/features/onboarding/store.js`, `src/components/OnboardingWelcome.svelte`, `src/sim/learning-goals.js` only if needed, focused onboarding/controller tests.

**Prompt:** Implement TODO Task 15 only. Use the three exact approved finance goals from `PRODUCT.md` and `SCOPE.md` as onboarding choices. Do not invent income/salary assumptions, replace them with generic interests, or change the existing progress calculations. Persist the selection with the active local practice profile and test reload/profile isolation. Keep the app frontend-only and the roster blank. Run focused tests and the build check, review, commit, and push only this task.

### Task 16 — Apply onboarding appearance to the actual app (**DONE** — commit `4e352fc`; controller-navigation 58/58, onboarding-store 13/13, look-studio + design-system + mobile-ux + pwa 49/49, `npm run verify:build` green; pushed 2026-12)

**Goal:** Make the accent and light/dark choices students select during onboarding visibly affect the established Look Studio appearance.

**Implementation note:** Scope is intentionally device-wide (the existing Look Studio contract: one `mh-orbs-product-look-studio:v1` key per browser), so the look does not change when switching profiles — documented and tested. This task also added the missing startup application of saved Look Studio preferences in `app.js`; previously a saved look was only applied while the Look Studio page was mounted and reverted visually on reload.

**Acceptance criteria:**
- Onboarding appearance selections are applied through the existing Look Studio preference/application path, not saved only in an unrelated onboarding record.
- The selected look is visible immediately, persists across reload, and does not leak across profiles unless the current product intentionally treats appearance as device-wide; document and test whichever scope the UI promises.
- Reset/switch behavior preserves the existing approved Look Studio settings contract unless the student explicitly chooses another look.
- Tests prove the appearance actually changes and that stored values remain valid; no parallel preference store is introduced unnecessarily.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`, `src/features/look-studio/store.js`, `src/features/look-studio/apply.js`, focused tests.

**Prompt:** Implement TODO Task 16 only. Wire onboarding’s accent and mode to the current Look Studio settings so the chosen appearance truly applies and persists. Preserve the existing customizable liquid-glass direction and reset contract. Pick a consistent, testable profile-versus-device scope based on the existing Look Studio contract; do not create a second active theme store. Add tests for actual application and reload. No backend or broad restyle.

### Task 17 — Balance fictional fixture marketplace transactions (**DONE** — commit `1ff090e`)

**Goal:** Make the local fixture-purchase path financially and inventory-consistent without pretending students on different devices share a market.

**Acceptance criteria:**
- A successful local fixture sale consistently updates buyer funds, a clearly fictional seller ledger/proceeds, available fixture stock, purchase/sale history, and activity; a failed or duplicated attempt changes none of them.
- Inventory is tracked once for the browser-local practice market rather than allowing each buyer profile to buy the same complete fixture stock independently.
- Student-created listing drafts remain untradable until Task 9’s business-launch policy/workflow exists. Ordinary trades do not gain an approval requirement.
- Every local-only screen/message says this market is confined to the current browser; it does not promise another device was paid or inventory changed there.
- Tests cover success, seller credit, inventory exhaustion across two local practice profiles, insufficient funds, duplicate submission, and draft rejection.

**Likely files:** `src/sim/marketplace.js`, `app.js`, local market-state storage boundary, `tests/marketplace.test.mjs`, `tests/controller-navigation.test.mjs`.

**Prompt:** Implement TODO Task 17 only. Fix the buyer-only fixture transaction and per-buyer stock flaw using an explicit, small browser-local practice-market ledger. Keep the counterparties fictional, ordinary fixture trades instant, and new student listings as drafts until Task 9. Ensure buyer debit, seller proceeds, stock, histories, and activities move consistently and idempotently; keep failure atomic in the model. Do not claim cross-device sharing or add a backend. Add focused tests for two local profiles and all failure paths.

**Evidence (commit `1ff090e`):** `src/sim/marketplace.js` adds a browser-local practice-market ledger (`emptyMarketLedger`, `normalizeMarketLedger`, `remainingMarketStock`, `seedMarketLedgerFromMembers`) and atomic `applyPracticeMarketPurchase` that moves buyer wallet, buyer history, shared stock, and the fictional seller ledger together or not at all; drafts stay untradable and ordinary trades need no approval. `app.js` uses the shared ledger for stock views, the buy handler, and a new aggregated “Practice market ledger (this browser)” section on the Business page (fictional proceeds only; no cross-device claims). Migration seeds the ledger from purchases saved before it existed. `tests/marketplace.test.mjs` (7 tests) covers atomic success, seller credit, cross-profile stock exhaustion, insufficient funds, duplicate submission, draft rejection, normalization, and legacy migration; `tests/controller-navigation.test.mjs` (58 tests) exercises the UI flow across two profiles and reloads. Checks: `node --test tests/marketplace.test.mjs` 7/7; `node --test tests/controller-navigation.test.mjs` 58/58; `npm test` 285/285 (EXIT 0; one earlier run had 2 flaky real-Chromium failures in `tests/mobile-savings-geometry.test.mjs` — both passed when the file ran alone at the pre-change HEAD and with these changes, and the full suite was green on rerun, so they were parallel-launch contention, not a regression); `npm run verify:build` green; `git diff --check` clean.

### Task 18 — Keep the mobile drawer gesture-first and accessible (**DONE** — commit `e68238b`)

**Goal:** Preserve the requested stationary app + dim overlay drawer and swipe opener while giving keyboard and screen-reader users a working way to open the page list.

**Acceptance criteria:**
- Keep the bottom “More” button removed; do not bring it back as a workaround.
- Preserve edge-swipe opening, stationary underlying content, dim scrim, focus management, and close behavior.
- Add a practical non-bottom keyboard/screen-reader entry point to the full navigation (the exact visual placement is an implementation choice); it must have an accessible name, visible focus, and valid focus return.
- Update the first-run hint so it only claims interactions that have a working path.
- Add keyboard/navigation accessibility tests; perform a browser check where the test harness allows it. Do not claim physical-device/screen-reader QA unless it was actually run.

**Likely files:** `src/components/TopBar.svelte` or another existing navigation shell, `src/components/SideNavigation.svelte`, `app.js`, `src/AuthenticatedApp.svelte`, `tests/nav-gestures.test.mjs`, `tests/portal-shell.test.mjs`.

**Prompt:** Implement TODO Task 18 only. Retain the owner-approved gesture-first overlay drawer and permanently remove the bottom More button. Add an accessible keyboard/screen-reader way to open the drawer without shifting the page, and update first-run copy to match. Test focus, opening/closing, inert background, and mobile layout. Do not regress the overlay into a push-page animation or claim untested assistive-tech/device support.

**Evidence (commit `e68238b`):** `src/components/TopBar.svelte` adds an icon-only `#nav-toggle` button (aria-label “Navigation menu”, `aria-controls="portal-nav"`, `aria-expanded`) as the first top-bar control, hidden on wide screens where the side rail is always visible (`shell.css`) and visible at ≤760px (`responsive.css`). `app.js` syncs `aria-expanded` in `setMobileNav`, tracks the invoking element (`mobileNavOpener`), and returns focus to it on Escape/backdrop/toggle close; swipe-opened drawers still return focus to the bottom quick routes. Edge-swipe open, stationary content, scrim, close swipe, Tab trap, and bottom-bar More removal are unchanged. To keep the measured-to-capacity 390px top bar overflow-free, the New-profile button collapses to its already-aria-labeled icon at ≤760px like the reset button, and the first-run hint names the menu button, swipe, and Escape paths. Real-Chromium measurement (scratchpad script, 390px and 360px): `.topbar-inner` scrollWidth == clientWidth, no document overflow. Checks: `node --test tests/nav-gestures.test.mjs tests/portal-shell.test.mjs` 10/10 (new keyboard/opener test covers open, aria-expanded, inert/aria-hidden, focus into drawer, Escape/backdrop focus return, swipe-open fallback); `tests/controller-navigation.test.mjs` 58/58; `tests/mobile-savings-geometry.test.mjs` 10/10 real Chromium; `npm run verify:build` green; `git diff --check` clean. Physical-device and screen-reader QA not performed (no device/AT in this environment).

### Task 19 — Feed relevant NYC context into deterministic opportunities (**DONE** — commit `286d564`)

**Goal:** Make profile-specific events/opportunities respond to relevant fictional NYC context as required by Task 4.

**Acceptance criteria:**
- Event/opportunity selection can use the active practice profile’s relevant fictional neighborhood/market context as an explicit input, along with profile/month/resolved history.
- The same saved state/context remains reproducible in tests and reload; a different relevant context can lead to a different eligible opportunity where the model intends it.
- Resolved events remain one-time and profile-scoped. Do not alter the owner-unresolved manual month cadence.
- Use no live NYC prices, precise address, real participant inference, or cross-device state.

**Likely files:** `src/sim/life-events.js`, `src/sim/shared-scenarios.js`, the fictional market model, relevant tests.

**Prompt:** Implement TODO Task 19 only. Add an explicit, small fictional NYC-context input to the profile’s deterministic event/opportunity selection. Preserve seeded reproducibility, one-time resolution, profile isolation, and the manual month button. Add focused tests showing same inputs repeat and relevant context is used. No live-market service, exact address, backend, or unrelated new events.

**Evidence (commit `286d564`):** `getNextLifeEvent(profileId, monthId, resolvedIds, contextId)` now folds an explicit fictional-context ID into the deterministic seed; `app.js nycContextIdFor(member)` derives it from saved profile data — the onboarding neighborhood interest, else the scenario borough, else `city` — and passes it in `renderLifeEvents`. Same saved state/context reproduces the same event after reload; a different context can surface a different eligible event (verified across profiles/months in tests); resolved events stay one-time and profile-scoped; the manual month cadence is untouched; no live prices, addresses, or cross-device state. The scenario-plan opportunity assignment in `shared-scenarios.js` was deliberately left keyed to the profile alone: its saved progress reconstructs `opportunityId` on load, and re-keying it to context would desynchronize saved progress; Task 4’s context gap was the event selector. `tests/life-events.test.mjs` (7 tests) adds context reproducibility, context sensitivity, and resolved-exclusion coverage, and replaces an old isolation assertion that had passed only by hash coincidence with the real contract (a profile’s pending event depends only on its own seed and resolved state). Checks: `node --test tests/life-events.test.mjs` 7/7; `tests/controller-navigation.test.mjs` 58/58 (includes the life-event settle-once/reload flow through the new context path); `npm run verify:build` green; `git diff --check` clean.

### Task 20 — Make reset failure handling non-destructive (**DONE** — commit `d061833`)

**Goal:** Handle browser storage failures without writing defaults over surviving data or reporting a complete reset after a partial key deletion.

**Acceptance criteria:**
- Add failure-injection tests for `localStorage.removeItem` failing at each relevant key, including after an earlier key was removed.
- A partial failure does not call the normal save path in a way that overwrites remaining saved records with fresh defaults.
- The status message accurately says whether all stores, only some stores, or none were cleared; do not claim persistent success when it did not occur.
- Confirm and cancel behavior and preservation of scenario plans/Look Studio settings remain covered. Do not remove unrelated keys or weaken the warning that local storage is not secure.

**Likely files:** `app.js`, `tests/controller-navigation.test.mjs`; optionally a small tested storage helper if it reduces coupling.

**Prompt:** Implement TODO Task 20 only. Reproduce reset with a browser-storage stub that throws on `removeItem` at each point. Prevent the render/save path from silently persisting reset defaults after a partial failure, and report the actual result without overwriting surviving unrelated data. Preserve existing confirm/cancel and scenario/look settings behavior. No broad storage rewrite or backend. Add focused tests first, then fix.

**Evidence (commit `d061833`):** `resetLocalDemo` now attempts every removal, records which of the four stores cleared and which `removeItem` refused, and never saves fresh defaults over surviving records: when the simulation key survives, the visit runs in protected mode (`savedDataUnreadable`, saving blocked, banner: “could not be read or cleared … left unchanged … try again”), and in-memory roster state keeps loaded data for stores that survived. The portal status message states exactly what was cleared, what was refused, and that nothing was overwritten (full-success copy unchanged). `saveDemoState` no longer forces `storageAvailable=false` in protected mode (that conflated a policy block with a broken API), and `localSavedMessage` gained an accurate protected-mode branch. Confirm/cancel and scenario-plan/Look-Studio preservation are unchanged and still tested. `tests/controller-navigation.test.mjs` adds “a reset that storage refuses stays non-destructive and reports exactly what happened”: `removeItem` refusing at each of the four keys (including after earlier keys cleared), the fully refused case (nothing cleared, nothing overwritten, every record byte-identical), fresh-default re-save only when the simulation key actually cleared, and surviving stores keeping their bytes. Checks: `node --test tests/controller-navigation.test.mjs` 59/59; look-studio/onboarding-store/public-roster/shared-scenario-overview 56/56; `npm run verify:build` green; `git diff --check` clean.

### Task 21 — Preview life-event wallet impact (**DONE — commit `ab8b302`**)

**Goal:** Show each event’s exact fictional Orb change and the possible resulting shortfall before the student resolves it, while preserving meaningful negative-cash-flow learning.

**Acceptance criteria:**
- Each choice displays its signed Orb delta, and when the active wallet is known the expected resulting wallet/shortfall is clear before submission.
- Negative wallet outcomes are not silently clamped, rejected, or reframed as a loan; a negative close remains an explicit fictional liability/shortfall under current model rules.
- Tests cover low-wallet expenses, positive outcomes, no-change outcomes, and saved activity/totals. Add only the UI affordance needed for clarity.
- Do not delete life events or invent overdraft/credit policy; escalate any change to that rule to Oumar.

**Likely files:** `app.js`, `src/sim/life-events.js`, `src/pages/OverviewPage.svelte`, focused life-event/controller tests.

**Prompt:** Implement TODO Task 21 only. Add a pre-submit preview of the life-event Orb change and resulting fictional wallet/shortfall. The current model allows negative wallet values and treats them as a liability; preserve that teaching rule unless Oumar separately changes it. Test low-balance expenses and normal outcomes. Do not delete events, grant loans, or add backend behavior.

**Evidence (commit `ab8b302`):** Each choice row in `renderLifeEvents` now ends with its signed wallet change (`(−◈93.00)` or `(no wallet change)` for zero-delta choices), and a new `#life-event-preview` status line (`src/pages/OverviewPage.svelte`, `role="status" aria-live="polite"`, hidden when no event is pending) shows the pre-submit projection for the checked choice: `Preview: −◈93.00 → wallet ◈1,407.00 after this fictional event.` It re-computes on selection via a form-level change listener and after every re-render. For a negative projection the preview states: “The simulation keeps a negative wallet visible as a fictional shortfall — not a loan; nothing is clamped or forgiven.” `onLifeEventSubmit` is untouched: the negative wallet is stored and displayed exactly as before (no clamping, rejection, or loan framing). `tests/controller-navigation.test.mjs` adds two tests: “life-event choices preview their signed Orb change and resulting wallet before submission” (per-choice signed deltas; preview follows the checked choice, including re-projection on change without submitting; a forced no-change event previews the unchanged wallet and settles with zero wallet movement recorded in activity) and “a low-wallet expense previews a negative wallet as a fictional liability and stays unclamped” (wallet ◈10.00 + ◈127.00 expense previews ◈−117.00 with shortfall/not-a-loan wording; submitting saves wallet_cents −11700 unclamped; the expense and negative wallet survive reload in storage and activity). Test note: `formatOrbs` places the minus sign after the ◈ symbol (`◈−117.00`); the new `formatWalletForTest` helper mirrors it. Checks: `node --test tests/controller-navigation.test.mjs` 61/61; life-events + progress-insights 10/10; Svelte autofixer run on `OverviewPage.svelte` (only pre-existing `$:` legacy flags at lines 266–284 remain, unrelated to this change); `git diff --check` clean.

### Task 22 — Correct local-simulation and product wording (**DONE — commit `9a7d91a`**)

**Goal:** Stop implying that existing fictional local capabilities are absent, connected to real club systems, or merely a disposable demo.

**Acceptance criteria:**
- Admin copy distinguishes fictional local jobs/rent/payroll/tax/property/banking models from real or connected club services.
- The PWA manifest describes MH Orbs as a fictional, browser-local learning app/product, not an “interface demo.”
- Privacy/security copy remains plain and accurate: no account, real payment, live market, secure role, shared server data, or actual club approval is provided.
- Keep this a focused copy pass. Do not change the approved Svelte/Vite architecture or add white-label features.

**Likely files:** `src/pages/AdminPage.svelte`, `public/manifest.webmanifest`, relevant text tests.

**Prompt:** Implement TODO Task 22 only. Correct the verified stale Admin and manifest language described in `PROJECT_AUDIT.md`. Preserve explicit local-only/security limits and distinguish fictional learning models from real connected club services. Do not remove fictional capabilities from the product or convert the project to plain HTML/white-label architecture. Add/update copy assertions.

**Evidence (commit `9a7d91a`):** `AdminPage.svelte` audit item 10 fixed: the “Other club systems” card (was “Jobs, rent, payroll, taxes, rewards, proposals, real-estate, and shared membership services are not connected…” with chip “Not available here”) is now “Real club systems” with chip “Not connected” and copy stating no real or connected club job board, payroll, housing, tax, or membership service exists while the simulation’s own jobs, rent, payroll, taxes, and property features are fictional local learning models; the “Fictional Orbs only” safeguard card (was “There is no cash, payment, live market, brokerage, tax, rent, or bank functionality.”) now says Orbs are fictional tokens with no cash value, no real payment/live market/brokerage/connected banking-tax-rent service exists, and the simulation’s tax, rent, and banking features are fictional practice models. `public/manifest.webmanifest` description now reads “MH Orbs — a fictional, browser-local Business & Finance Club learning app.” (was “…interface demo.”). All explicit local-only/security limits kept verbatim (no accounts/permissions, storage not secure, no shared data/audit trail, no remote controls, blank-roster warnings, admin-only aggregate insights). New `tests/admin-copy.test.mjs` asserts the manifest wording, both rewritten cards, the absence of “Not available here”, and that the preserved privacy limits remain. Checks: admin-copy + pwa 7/7; portal-shell/shared-scenario-overview/build-artifact/design-system 34/34; Svelte autofixer clean on `AdminPage.svelte`; `git diff --check` clean.

### Task 23 — Verify current browser/accessibility paths after repairs (**DONE 2026-12-03**)

**Goal:** Capture repeatable user-path evidence for the repaired build without confusing CI success with mobile, screen-reader, or live-deployment evidence.

**Acceptance criteria:**
- Run full `npm test`, `npm run verify:build`, and `git diff --check` after focused repairs are complete.
- Run the repository’s browser-QA script if its supported environment is available, or document the exact manual setup and paths if not. Cover first-run onboarding, profile switch/reload, mobile drawer by swipe and keyboard, reset failure outcome, marketplace accounting, business draft behavior, Admin aggregate gate, base-path navigation, and no horizontal overflow at supported sizes.
- Record exact commit/SHA and whether browser checks were run locally or on the deployed Pages site. Never describe historical viewport checks as current-main checks.
- Do not manually dispatch Pages; the normal push workflow handles publication. Do not add a browser dependency solely to claim QA if the owner has not approved the cost/maintenance.

**Evidence:** Full `npm test` 297/297, `npm run verify:build` (dist 215.03 kB, base path verified), and `git diff --check` all green at `2394c3e`. 33 automated headless-Chromium CDP checks against the local dev server under the real `/Business-and-Finance-Club/` base path: 32 pass, 1 known defect (drawer keyboard choice leaves focus on `<body>`; browser-proven version of the `PROJECT_AUDIT.md` self-review note, fix queued as Task 24 cleanup). Covered flows: first-run onboarding → active-member alias, goals; profile switch + reload persistence; exact marketplace debit with atomic ledger/purchases/activity; business draft untradable and uncharged; life-event Orb preview + resolve; admin gate both directions; protected-mode notice + non-destructive refused reset (refusal simulated in-browser); mobile drawer keyboard open/choice + swipe-close; no horizontal overflow at 390px/320px across all six student pages. Actions: latest green code run 47039488186 at `c61e369` (build+deploy success); run 47039611652 at docs-only `2394c3e` failed 1/297 on the timing-sensitive Chromium process test (`mobile-savings-geometry.test.mjs:209`) — docs-only diff, 3/3 local reruns, green in all 11 prior runs: recorded as a CI-environment flake, superseded by the next run. Live Pages URL HTTP 200 with correct title/manifest (curl only; no live DOM interaction). No physical-device or screen-reader pass was performed and none is claimed. Full record: `QA_CHECKLIST.md` "Task 23 release QA".

**Likely files:** `QA_CHECKLIST.md`, existing browser tests/config only as needed.

**Prompt:** Implement TODO Task 23 only after Tasks 13–22. Re-run relevant tests and inspect the exact built artifact. Use the existing browser-QA script if the environment supports it; otherwise report the limitation and the manual checks performed. Record exact SHA and evidence in `QA_CHECKLIST.md`. Do not manually dispatch deployment or infer physical-device/screen-reader success from unit tests.

### Task 24 — Optional legacy cleanup, only with reference evidence (**DONE 2026-12-03**)

**Goal:** Remove only proven-unused preview tooling or simplify maintenance where a focused change has a clear benefit.

**Acceptance criteria:**
- Check every candidate against the package scripts, workflow, build artifact checker, notices, tests, and runtime references before deleting.
- `scripts/copy-preview.mjs` may be removed only after confirming it has no active consumer. Do not delete `icons.svg` solely because that script references it; `THIRD_PARTY_NOTICES.md` also discusses it.
- Keep `approveLoan` as an intentional future configuration point, keep active `app.js`, and keep `public/sw.js` unless fresh reference/runtime evidence says otherwise.
- Do not bulk-remove test-only exports, old CSS selectors, or ID generators; one cleanup topic per commit with focused tests.

**Evidence:** Three focused commits, one topic each, all with reference audits before removal:
- `18aea98` — defect fix from Task 23 QA: choosing a page in the drawer restores focus to the opener (was dropping focus on `<body>`); regression test in `tests/nav-gestures.test.mjs`.
- `dcaab02` — removed `scripts/copy-preview.mjs`: its only source directory `business-finance-public/` was retired before the current app (see `CHANGES.md` history note), and no package script, workflow, test, build-artifact check, or doc consumed the module.
- `ff6759b` — removed the root `icons.svg` (a symbol sprite for the retired preview; unreferenced by any active source/page/script/test and never present in dist) and rewrote `THIRD_PARTY_NOTICES.md` to attribute the dependency the app actually ships: the `lucide` and `@lucide/svelte` npm packages (ISC, with Lucide's retained Feather MIT notice).
- Kept, per the criteria: `approveLoan` (future configuration point), active `app.js`, `public/sw.js`. No test-only exports, CSS selectors, or ID helpers were bulk-removed.
- Final-tree checks: full `npm test` 297/297 (exit 0), `npm run verify:build` green, and the 33-check browser QA re-run 33/33 (Actions runs 47043529747 / 47044286287 / 47044347317 all success, deploy success; live Pages URL HTTP 200).

**Likely files:** `package.json`, `scripts/copy-preview.mjs`, `icons.svg`, `THIRD_PARTY_NOTICES.md`, and the specific tests/runtime files a verified cleanup touches.

**Prompt:** Implement TODO Task 24 only after the behavior queue is complete. Inspect references and consumers before removing any alleged dead file/symbol/style. Treat each candidate independently; retain code with a deliberate future role or third-party notice. No broad cleanup, refactor, hosting change, or backend.

### Task 25 — Guided, resumable student setup (**DONE 2026-12-03**)

**Goal:** Replace the current one-screen profile form with an optional five-stage setup inside Overview, preserving browser-local profiles and returning users directly to the simulator.

**Acceptance criteria:**
- Show Welcome, Personalization, Goals and interests, Preferences, Review, and a transient completion state; persisted progress remains within the existing five-step schema.
- Provide Back/Continue, visible semantic progress, inline nickname validation, focus management, optional Skip, best-effort save/resume, and a direct return to Overview.
- Keep shell and persistent navigation usable. Completed setup opens directly to Overview and offers Edit setup; switching profiles never mixes drafts and Admin never receives the student wizard.
- Preserve the exact three approved goals, existing choice limits, NYC neighborhood interests (not addresses), career lenses without salary promises, local-only privacy boundary, and Look Studio mapping.
- Show storage failures honestly without blocking navigation or claiming completion; keep failed drafts only in memory for the current session and under the canonical profile ID.
- Add smooth, purposeful stage-entry transitions using the existing motion tokens and only opacity/transform; ensure reduced-motion settings remove movement and keep keyboard focus/completion immediate.
- Verify keyboard/focus and accessibility semantics, responsive bounds, profile switch/reset behavior, exact goal labels, and GitHub Pages base-path compatibility.
- Update README, SCOPE, PROJECT_AUDIT, QA_CHECKLIST, and this TODO entry with current evidence; preserve historical audit/QA records and make no backend or dependency changes.

**Verified completion evidence (2026-12-03; feature commit `23c9b712321617df846c7d2407f8129f0f5ba14c`):** Hydrated onboarding regression `node --test --test-name-pattern="guided onboarding supports profile-scoped optional setup" tests/mobile-savings-geometry.test.mjs` passed 12/12; navigation/profile/reset `node --test tests/controller-navigation.test.mjs` passed 63/63; focused mobile geometry `node --test --test-name-pattern="budget-stress jump|mobile Savings submit|mobile scenario save" tests/mobile-savings-geometry.test.mjs` passed 3/3; `npm test` passed 309/309; `npm run verify:build` passed the canonical Svelte entry, five-asset, `/Business-and-Finance-Club/` base, and no-backend artifact checks; `git diff --check` was clean. The independent read-only review of `5f89b2195c9f89ba9f3aa45c366b098947c2fd09..23c9b712321617df846c7d2407f8129f0f5ba14c` found no Critical, Important, or Minor issues. The one-time Impeccable detector on the three changed UI files returned `[]`. Browser evidence is hydrated headless Chromium/CDP against local Vite; physical-phone checks, real screen-reader/assistive-technology passes, other browser engines, and live-Pages DOM interaction were not performed.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/pages/OverviewPage.svelte`, `src/AuthenticatedApp.svelte`, `tests/mobile-savings-geometry.test.mjs`, `README.md`, `SCOPE.md`, `PROJECT_AUDIT.md`, `QA_CHECKLIST.md`.

**Prompt:** Implement Task 25 only from `docs/superpowers/specs/2026-12-03-guided-onboarding-design.md` and `docs/superpowers/plans/2026-12-03-guided-onboarding.md`. Add hydrated Chromium regression coverage and observe the intended RED before any production UI edit. Keep the existing browser-local schema and product boundaries. Run the Impeccable manual detector exactly once after UI edits. Update docs with evidence, run the focused browser test, `npm test`, `npm run verify:build`, and `git diff --check`; complete an independent read-only review; commit verified work directly on the user-authorized `main` and push normally to `origin/main`.


### Task 26 — Stabilize real-Chromium CI tests (**DONE — the FAILED-run header note below is historical; later naturally triggered runs 47411268966/47414873017/47418384719/47420720917 all succeeded**)
**Goal:** Fix the observed GitHub Pages workflow test failures without skipping browser tests, changing product behavior, or editing the Pages workflow.

**Confirmed causes:** The pre-fix run 47257479367 had a DevTools target-list timeout: each `connectToPage()` fetch consumed the full remaining connection deadline, so an abort could not be retried. Six nested onboarding checks used a generic readiness predicate that accepted pre-hydration state rather than the expected profile state. Parallel test files also allowed Chromium suites to contend. Review follow-up exposed two additional harness gaps: WebSocket opening was not deadline-bounded, and a completed-profile Edit card could render before the parent state unhides the simulator.

**Implementation:** `connectToPage()` bounds each target-list request, retries eligible timeouts while the overall deadline remains, and bounds/cleans up a stalled WebSocket open. Onboarding reload readiness now requires the exact expected visible stage/control and the corresponding simulator visibility. `npm test` uses Node `--test-concurrency=1`; the old parallel-run workaround above has been replaced with the current policy. The workflow file is unchanged, and no tests are skipped.

**Verified locally (working tree based on `b55e806`, updated 2026-12-03):** Target-list, delayed-response-body, and stalled-WebSocket regressions were observed RED then GREEN; the focused `connectToPage` checks now pass 6/6 and hydrated onboarding 12/12. The delayed-body test flushes HTTP 200 headers and delays the body; parsing now remains inside the retry handler so a body timeout is retried. The WebSocket cleanup assertion observes peer EOF via the server-side `end` event before forced cleanup. Fresh serialized `npm test` passed 312/312 with zero skips in 181.3 seconds; `npm run verify:build` passed the Pages base/artifact/no-backend checks; `git diff --check` passed. A fresh independent read-only review of `b55e806..27bf940` found no actionable findings; the reviewer independently reran the focused `connectToPage` check (6/6, zero skipped). Normal push and push-triggered Actions verification remain pending. Physical-device, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.

**Latest follow-up (2026-12-04; working tree based on `338c562`):** The normal-push Pages run [47266818386](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47266818386) failed in `Test application` on two nested onboarding assertions: Welcome did not find `.app-shell`, and completed-profile reload did not show the simulator. Build, artifact upload, and deployment were skipped. The targeted delayed-shell regression was observed RED before the helper fix and GREEN afterward. A subsequent independent review found that readiness could still accept a CSS-hidden Overview or the wrong active profile; new regressions were observed failing before the hardening and passing afterward. Readiness now requires rendered visibility for shell, Overview, expected content, and simulator; the active `?page=overview` route; the explicit expected member ID and completion state; and it tolerates the existing blocked-onboarding-storage test. The post-review focused onboarding parent passed 15/15. The one serialized `npm test` run passed **314/314 with zero skips** and `npm run verify:build` passed before this final test-harness-only hardening; the full suite was not repeated, and no production or build input changed afterward. No production component or workflow file changed. `README.md` and `SCOPE.md` remain accurate and unchanged. Push-triggered CI verification is still required; local evidence does not establish that CI is fixed. Physical-phone, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.


**Post-review corrections (2026-12-04; supersedes the verification-status sentence above):** The reviewer raised missing-profile ambiguity and paused-document cleanup. `src/features/onboarding/store.js` confirms an absent onboarding key loads as `emptyState()` with `profiles: []`, so missing data is valid only for a genuinely empty first-run store (or unreadable storage when incomplete setup is expected); readable populated data must contain the expected profile and exact completion state, and completed-state readiness requires readable saved data. The paused-document waiter resolves instead of rejecting on timeout/cancellation, clears its timer/listener on every settlement, and `Fetch.enable` is guarded by `try/finally`. The two focused helper regressions were observed failing before implementation and pass 2/2; the hydrated onboarding browser parent passes 15/15. The earlier 314/314 suite and build predate this final hardening and are not exact-final-tree evidence. One full serialized `npm test`, `npm run verify:build`, and `git diff --check` remain pending after independent review. No production component, build input, or workflow changed; `README.md` and `SCOPE.md` remain accurate and unchanged. Push-triggered CI remains pending, so do not call CI fixed. Physical-phone, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.


**Second independent review (2026-12-04):** The fresh read-only review found (1) a valid serialized empty profile list was misclassified as populated, and (2) null onboarding diagnostics could throw while reporting the original simulator failure. Both were verified and fixed in the test harness. The readiness snapshot now follows the store's version and profile-normalization rules for empty/loaded/invalid data, rejects a missing expected profile in a populated store, and retains the deliberate blocked-storage exception for incomplete onboarding; diagnostic lookup is null-safe. New helper regressions were run first and failed while the helpers were absent. The combined focused browser/helper command passed **18/18, zero skipped**: `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate' tests/mobile-savings-geometry.test.mjs`. The exact final-tree full `npm test`, `npm run verify:build`, and `git diff --check` remain pending. The normal push-triggered Pages workflow remains pending; do not call CI fixed before it passes. No production component, build input, or workflow changed.


The exact focused command was rerun after adding a deferred `localStorage` provider, so a property-getter exception is caught inside the readiness reader; it again passed **18/18, zero skipped**.


**Independent-review follow-up — reload-trace diagnostics (2026-12-04):** The reviewer found that the injected trace still used an unsafe inline profile lookup. It now embeds the exact null-safe finder source exercised by the regression with null onboarding, null/non-array `profiles`, and null profile entries. The corrected focused command `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate|reload trace profile lookup tolerates' tests/mobile-savings-geometry.test.mjs` passed **19/19, zero skipped** on the uninstrumented tree. One earlier focused run returned `Inspected target navigated or closed` in the final mobile/reduced-motion case; two later focused runs passed 19/19, but the specific CDP command/root cause remains unidentified, so do not dismiss it as harmless. Exact-final full checks and the normal push-triggered Pages workflow remain pending.


**Latest local verification checkpoint (2026-12-04; harness worktree based on `338c562`, before this evidence entry):** Serialized `npm test` passed **320/320 with zero skips** (171.6 seconds); `npm run verify:build` passed the canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` Pages base, and no-backend artifact checks; `git diff --check` was clean. A focused independent reviewer found no actionable issue in the null-safe reload-trace lookup; the browser trace injects the same helper source the regression compiles and exercises. No production component, build input, or workflow changed. One earlier focused run returned `Inspected target navigated or closed`; two later 19/19 runs passed, but its exact CDP command/root cause remains unidentified, so it is not treated as harmless. The last observed normal-push Pages run [47266818386](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47266818386) failed before build/deploy. A new normal push-triggered Pages run must pass before CI can be called fixed; physical-phone, actual screen-reader/assistive-technology, other-engine, and live-Pages DOM checks remain unperformed.


**Latest normal-push CI and reload-freshness follow-up (2026-12-04):** Normal-push Pages run [47277641347](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47277641347) at `a52887f602cc0d3f404e802e095f7247d91f0f69` failed in `Test application`: **317/320 passed, 3 failed, 0 skipped**. Two nested onboarding subtests failed and the parent suite was marked failed: `welcome stays inside Overview with privacy and shell navigation` captured `shell:false` while `readyState:"loading"`; `completedProfileEditCanResumeAfterConfirmedDraftWrite` could not find `#onboarding-back`. Artifact upload and Pages deployment did not run. The common harness gap was reproduced: acknowledging `Page.reload` does not guarantee the old document has been replaced, and the readiness predicate could still accept that document. A new regression was observed failing against the old predicate because readiness resolved before reload began; it now requires a different `performance.timeOrigin`. `reloadAndWaitForOverview` captures the prior origin, waits for a fresh document, and passes the four readiness-state arguments explicitly before the origin. All normal onboarding reload paths use it; raw reloads remain only in controlled freshness tests. The first focused rerun exposed an argument-order error that passed the origin as expected simulator visibility; this was corrected, and the focused command `node --test --test-concurrency=1 --test-name-pattern='guided onboarding supports profile-scoped optional setup|profile readiness requires|readiness preserves normalized|failure diagnostics tolerate|reload trace profile lookup tolerates' tests/mobile-savings-geometry.test.mjs` passed **20/20, zero skipped**. This remains test-harness-only: no production component, build input, or workflow changed. Exact-final serialized `npm test`, `npm run verify:build`, `git diff --check`, and independent review remain pending; do not call CI fixed until the next normal push-triggered Pages run passes.


**Independent review disposition (2026-12-04; supersedes the pending-review clause above):** The fresh read-only reviewer found no Critical or Important implementation, test, accessibility, workflow-boundary, or documentation issues. One Minor suggestion is deferred: readiness timeout diagnostics do not name the prior `performance.timeOrigin`. This does not affect readiness correctness, and the failure already includes the last observed browser snapshot. The reviewer’s “With fixes” assessment reflects the still-pending exact-final verification and a new passing normal-push workflow run, not a blocking code finding.


**Pre-final verification checkpoint (2026-12-04; commands ran before this note):** The full serialized `npm test` passed **321/321, zero skipped** (194.3 seconds). `npm run verify:build` passed the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks; `git diff --check` was clean. This evidence paragraph changes the tree, so the required exact-final checks must be rerun after it and before pushing. The independent review is complete as summarized above; CI remains unverified until a new normal push-triggered Pages run passes.


**Latest full local check set before the status-heading updates (2026-12-04 01:25):** Serialized `npm test` passed **321/321, zero skipped** (190.2 seconds); `npm run verify:build` validated the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact checks; `git diff --check` was clean. A final post-status-edit check set is required before push, with its result reported in the task handoff. No local result changes the failed normal-push Actions evidence; CI is not called fixed.


### Task 27 — Close the PWA install-onboarding gap (incremental) (**DONE — install guidance is live; `beforeinstallprompt` and Share → Add to Home Screen markers verified in the served `cfc21a1` bundle**)

**Goal:** Improve mobile installation onboarding from the supplied PWA transformation prompt without rewriting the app or claiming full native equivalence.

**Audit findings:** The existing static PWA already has a standalone portrait manifest, `any` and `maskable` icons, iOS metadata, an Apple touch icon, and a service worker with app-shell offline fallback. Task 27 added install guidance; Task 28 then added `viewport-fit=cover` and four edge-specific safe-area tokens/offsets. Remaining gaps are dynamic `theme-color` synchronization and broader touch/input checks; real notch/gesture-bar behavior remains unverified. Preserve bundled DM Sans and Liquid Glass styling despite the supplied prompt's system-font suggestion. *(Historical: the font-preservation half still holds; the Liquid Glass chrome half is superseded by the 2026-12-06 design authority note and Tasks 33–36.)*

**Implementation:** Added `src/components/InstallGuidance.svelte` and mounted it in `src/AuthenticatedApp.svelte`. iOS Safari receives two ordered Share → Add to Home Screen steps; Android only receives an install card after `beforeinstallprompt`; the guide hides in standalone/installed mode, responds to `appinstalled`, supports dismissal, and returns focus to the app region. Added a visible theme-aware focus ring and hydrated Chromium regression coverage. No backend, authentication, user-data collection, dependency, manifest, service-worker, Pages-base, or workflow change.

**Focused evidence:** The PWA install-guidance regression passed **1/1, zero skipped**. iOS Safari and Android Chrome browser-profile renders at 390×844 had 390px document width, 366px guide width, and no horizontal overflow. The requested Impeccable detector ran once on the three changed UI files and returned `[]`. QA screenshots and exact checks are recorded in `QA_CHECKLIST.md`.

**Completion record:** The final serialized full-suite, production build/artifact, diff, independent-review, commit/push, and any observed normal-push workflow results are supplied in the completion handoff. Physical-device, real assistive-technology, other-engine, and live-Pages DOM checks remain unverified. The latest previously observed normal-push failure (run 47277641347 at `a52887f`) is historical evidence, not proof of the result for this task's push; no workflow is manually dispatched, cancelled, or retried.


**Task 27 verification update (2026-12-04; before documentation/review closeout):** The focused hydrated Chromium regression passed **1/1, zero skipped** on the current implementation. Serialized `npm test` passed **322/322, zero skipped** (194.98 seconds); `npm run verify:build` passed the canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` Pages base, and no-backend artifact checks; `git diff --check` was clean. These checks preceded this evidence-only documentation update. A fresh independent read-only review, final post-documentation verification, normal commit/push, and any push-triggered workflow result remain pending. No manual workflow action is authorized. Physical-device, actual assistive-technology, other-engine, and live-Pages DOM checks remain unverified.


**Task 27 independent review disposition (2026-12-04):** A fresh read-only review of the complete working-tree change found no Critical or Important issues. One Minor suggestion is deferred: Chromium desktop may also emit `beforeinstallprompt`, while the component's internal `data-platform` value and current QA descriptions say Android. The visible card text is generic, the supplied prompt specifically requested Android/Chrome onboarding, and the browser event itself gates the card; desktop eligibility and UX were not tested. This is non-blocking for the mobile onboarding increment and is recorded for a future platform-coverage pass. No source change was made from review. Final post-review verification, commit/push, and any resulting normal-push workflow status remain pending; no manual workflow action is permitted.




### Task 28 — Complete viewport and safe-area coverage (**DONE — `env(safe-area-*)` tokens verified in the served Pages CSS at `cfc21a1`; the run-47350811436 push failure below is historical and superseded by later successful runs**)

**Goal:** Add `viewport-fit=cover` and consistent safe-area behavior to the existing PWA shell without changing app flows or the product's DM Sans/Liquid Glass identity.

**Implementation:** Define zero-fallback top/right/bottom/left safe-area tokens; apply them to the sticky header, desktop app/public rail offsets and top/bottom-aware height limits, shared content wrappers, document scrolling, mobile drawer, bottom navigation, public floating controls, and the Look Studio toast's side-aware width. Preserve the full-bleed drawer backdrop. No modal/dialog component exists in the current UI, so none was introduced or changed. The install test fixture now mirrors the production viewport metadata.

**Initial checkpoint evidence (before the later unit-test and simulated-device expansion):** `node --test tests/safe-area.test.mjs` passed **5/5**; combined safe-area, PWA, and mobile UX tests passed **19/19**; serialized `npm test` passed **327/327, zero skipped** (199.72 seconds); `npm run verify:build` passed with the canonical Svelte entry, five app assets, `/Business-and-Finance-Club/` Pages base, and no-backend artifact checks; `git diff --check` was clean; the Impeccable detector returned `[]`. Those earlier checks are historical, not final-tree evidence. The tests did not establish physical-device behavior. The initial review's stale 92px rail offsets and the follow-up review's missing bottom rail inset and toast width cap were confirmed by failing assertions and fixed.

**Status since that checkpoint:** The fresh read-only review has completed with no Critical or Important source findings. Normal commit/push and the naturally triggered Pages status remain pending. Native iOS/Android inset values and physical cutout/gesture-bar behavior, actual assistive technology, other engines, and live-Pages DOM remain unverified. The reviewer also noted that public-control and visible Look Studio toast bounds have declaration-level assertions only, not browser measurement. No manual workflow dispatch/retry is permitted.


**Task 28 final local verification (2026-12-04; pre-push):** The expanded safe-area suite passed **8/8**; combined safe-area/PWA/mobile-UX tests passed **22/22**; the hydrated Chromium PWA test passed **1/1** with simulated iOS Safari and Android Chrome user-agent profiles at 390×844. It injected representative CSS inset tokens (top 28px, right 14px, bottom 24px, left 10px) and measured the topbar, main content, drawer padding, bottom navigation, and horizontal overflow. The serialized full suite passed **330/330, zero skipped** (193.95 seconds); `npm run verify:build` passed the canonical Svelte entry, five app assets, Pages base `/Business-and-Finance-Club/`, and no-backend artifact check. The UI detector returned `[]`; independent review found no Critical or Important source issues. Public floating controls and a visible Look Studio toast have declaration-level tests only, not live bounds measurements. The device profiles ran in Chromium with injected token values; this does not verify native `env()` values, physical iOS/Android hardware, real Safari/Android Chrome engines, screen readers, other browsers, or live-Pages DOM. `git diff --check` passed after the final evidence updates. The normal commit/push and naturally triggered Pages workflow remain pending; no manual workflow action is permitted.


**Task 28 push follow-up (2026-12-04):** Task 28 was pushed normally to `main` at `7d37c1ce7d75a0ed130b3e81ef0f1a1ce2415f6d`. Its naturally triggered Pages workflow [47350811436](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47350811436) completed with **failure**; the cause is undetermined. It was not retried, cancelled, or manually dispatched. This workflow result does not invalidate Task 28's local test/build evidence, but no successful deployment is claimed for that commit.

### Task 29 — Require persisted onboarding before portal access (**DONE — gate is live at `cfc21a1`; see the page-loading race fix below**)

**Goal:** Keep the no-login, browser-local PWA while requiring each student to complete and save the existing five-stage setup before opening any non-Overview portal route.

**Implementation:** `app.js` checks persisted onboarding completion for the active local profile before allowing a non-Overview route. Incomplete, missing, malformed, or unavailable profile data stays on Overview; `test-admin` is the explicit fixture bypass and the ordinary student-to-Admin role boundary remains. `OnboardingWelcome.svelte` presents the five existing stages in a native modal dialog while incomplete, blocks Escape, exposes no Skip action, and does not close until completion is saved and the user chooses Overview. A failed or unconfirmed save stays visibly unsaved with a retry path and does not unlock the portal. The existing profile-scoped draft/store schema, five-stage choices, fictional profile model, GitHub Pages base, and no-backend boundary remain unchanged.

**Local verification (2026-12-04; exact Task 2 source tree at `70fc71a`):** Serialized `npm test` passed **334/334, 0 failed, 0 skipped**. Node reported `duration_ms 197323.492255` (197.323 seconds); Bash wall time was 197.551 seconds. `npm run verify:build` passed; the artifact checker validated the canonical Svelte entry, five application assets, Pages base `/Business-and-Finance-Club/`, and no backend connectors in the published bundle. The full suite includes regressions for incomplete direct/navigation/history routes, completed-profile access, `test-admin` bypass and student Admin denial, fail-closed missing/corrupt/unavailable storage, and hydrated dialog/Escape/focus behavior. Physical iOS/Android and real assistive-technology behavior remain unverified; Chromium profile emulation does not prove native safe-area behavior.

**Task 2 documentation checkpoint:** The strict-gate documentation and local evidence are recorded in `README.md`, `SCOPE.md`, `PROJECT_AUDIT.md`, and `QA_CHECKLIST.md`. Independent whole-change review, final review disposition, normal push, and the naturally triggered Pages result are pending Task 3; do not treat the current local check set as CI evidence.

**Task 29 page-loading race fix (2026-12-04; commit `820f64e`):** The recurring `Inspected target navigated or closed` failure was reproduced deterministically and traced to readiness `Runtime.evaluate` calls issued immediately after `Page.reload`, while Chrome destroys the old execution context. The readiness poll now retries only known navigation-race errors inside its existing bounded budget; all other evaluation errors still fail, real failures are preserved, and a never-settling navigation still times out. Focused onboarding/helper checks passed 20/20 three times, the full `tests/mobile-savings-geometry.test.mjs` passed 39/39, serialized `npm test` passed 339/339, `npm run verify:build` passed, and `git diff --check` was clean. Normal-push Pages workflow [47414873017](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47414873017) succeeded and deployed `820f64e`; the live Pages entry returned HTTP 200 with the current local asset hashes before Task 30 began.

### Task 30 — Local profile recovery controls inside the strict gate (**DONE — delivery verified, see update below**)

**Goal:** Let a student switch, create, reopen, or reset browser-local profiles from inside the gated setup, without weakening the strict onboarding gate or exposing the blocked portal shell.

**Implementation:** `src/components/OnboardingWelcome.svelte` adds a collapsed, clearly labelled “Profile and data options” `<details>` surface below the active stage. The selector separates shared practice fixtures from locally created profiles and deliberately omits the `test-admin` bypass. Students can switch to another local profile, create a new local practice profile, reopen the saved setup for the active profile, and reset this browser’s simulation data. Reset stays behind an explicit arm/cancel warning; a confirmed reset runs the same local-only controller path, while a refused reset reports the failure, stays gated, and does not overwrite the previous onboarding bytes. `app.js` now accepts `resetLocalDemo({ skipConfirm: true })`, dispatches `mh-orbs:local-data-reset` with an outcome message, and handles `mh-orbs:request-new-profile` and `mh-orbs:request-reset` from the gated surface. Switching flushes the outgoing draft first, and the reset-in-flight guard prevents the old draft from repopulating storage during a confirmed reset. No backend, identity collection, real student data, salary forecast, new dependency, Pages-base change, or workflow change was introduced.

**Evidence (working tree based on `820f64e`):**
- `node --test --test-concurrency=1 --test-name-pattern='guided onboarding enforces profile-scoped required setup' tests/mobile-savings-geometry.test.mjs`: **19/19 passed, zero skipped** (42.6 seconds), including current-profile switching, new local profile creation, saved-setup reopening, armed/cancelled/confirmed reset, refused reset that keeps storage bytes unchanged, fixture/local optgroup separation, no Admin option, and responsive overflow/44px/accessibility checks with the recovery surface open.
- `node --test --test-concurrency=1 tests/controller-navigation.test.mjs`: **68/68 passed, zero skipped** (56.5 seconds), including the static recovery-surface boundary and unchanged no-identity/no-email/textarea onboarding field constraints.
- Serialized `npm test`: **342/342 passed, 0 failed, 0 skipped** (286.5 seconds).
- `npm run verify:build`: passed; the artifact checker validated the canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` Pages base, and no backend connectors.
- `git diff --check`: clean after removing an accidental extra blank line at EOF in `tests/controller-navigation.test.mjs`.

**Boundary:** Profile data remains browser-local; practice fixtures are shared samples and user-created profiles belong only to this browser. The public roster remains blank and no real student or financial data is used. This is Chromium/CDP verification, not physical iOS/Android, native safe-area, real screen-reader/assistive-technology, other-engine, or live-Pages DOM evidence.

**Delivery:** Normal commit/push and verification of the naturally triggered Pages workflow are performed after this documentation update; the result is reported in the completion handoff. Until that fresh workflow succeeds and the live site serves the new assets, Task 30 is not claimed live.

**Task 30 delivery update (2026-12-04):** Task 30 was committed normally as `3804a77d89754557103a0b892941f36b1479987f` and pushed to `main`. Its naturally triggered Pages workflow [47418384719](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47418384719) completed with **success** in both `build` and `deploy` jobs. The live Pages entry returned HTTP 200 with title `MH Orbs — Business & Finance Club`; live asset hashes `assets/index-DaiGnbTZ.js` and `assets/index-BkLXic-u.css` matched the local build, and the live `app-DhLyqzvM.js` chunk contained the new `mh-orbs:request-new-profile` and `mh-orbs:request-reset` boundaries. Task 30 is therefore verified as served by Pages.

### Task 31 — Navigation and shell consistency (**DONE — commit `cfc21a1`; delivery verified, see update below**)

**Goal:** Validate the four-tab phone quick bar, overlay drawer, focus return, deep links, route announcements, and state preservation, and fix any user-facing inconsistency found.

**Finding and fix:** The router returned early when a navigation button targeted the already-active page. On mobile, that meant choosing the current page inside the open drawer did nothing: the drawer stayed open and focus stayed inside it. `src/lib/page-routes.js` now still notifies the shell for a same-page choice so `showPortalPage()` can close the drawer and restore focus to its opener, while deliberately skipping `pushState` so no duplicate history entry or URL change is created.

**Regression coverage:**
- `tests/nav-gestures.test.mjs` adds a browser-level case that opens the drawer on the active route, chooses that same route, and asserts the drawer closes, focus returns to `#nav-toggle`, the URL is unchanged, and history length does not grow.
- `tests/page-routes.test.mjs` adds a router-level case proving same-page navigation reaches the shell without pushing history.
- `tests/controller-navigation.test.mjs` adds an all-route check that exactly one page view is visible and every `[data-portal-target]` correctly adds or clears `aria-current="page"` for overview, savings, investing, business, activity, profile, and Look Studio; it also checks each destination’s live-region announcement. A second regression proves an unsaved Savings draft survives navigating away and back.

**Evidence (working tree based on `3804a77`):**
- `node --test --test-concurrency=1 tests/page-routes.test.mjs tests/nav-gestures.test.mjs`: **10/10 passed, zero skipped** (31.2 seconds). The new drawer case was observed failing before the router fix with the drawer still open.
- `node --test --test-concurrency=1 tests/controller-navigation.test.mjs`: **70/70 passed, zero skipped** (56.8 seconds).
- Serialized `npm test`: **346/346 passed, 0 failed, 0 skipped** (286.7 seconds).
- `npm run verify:build`: passed; the artifact checker validated the canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` Pages base, and no backend connectors.
- `git diff --check`: clean.

**Boundary:** This validates Chromium/happy-dom navigation behavior; physical touch hardware, real screen-reader/assistive-technology behavior, other browser engines, and live-Pages DOM interaction remain unverified. No backend, data collection, real roster data, salary forecast, dependency, Pages-base change, or workflow change was introduced.

**Delivery:** Normal commit/push and the naturally triggered Pages result are reported in the completion handoff. Task 31 is not claimed live until a fresh successful run serves the new assets.

**Task 31 delivery update (2026-12-04):** Task 31 was committed normally as `cfc21a14359f08084ca04b22bbedfbde695fcb00` and pushed to `main`. Its naturally triggered Pages workflow [47420720917](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47420720917) (run 247) completed with **success**. The live Pages entry was fetched on 2026-12-04 and serves `assets/index-D6jmRAqh.js` + `assets/index-BkLXic-u.css`; a fresh `npm run build` from the same commit reproduced both hashes, and the live CSS is byte-identical to local `dist`. The live bundle contains the Task 30 `mh-orbs:request-new-profile` / `mh-orbs:request-reset` boundaries, Task 27 install-guidance markers, and Task 31 `aria-current` navigation; the live CSS contains the Task 28 `env(safe-area-*)` tokens. Task 31 is therefore verified as served by Pages.

### Task 32 — System appearance follows the OS and theme-color stays in sync (**DONE — commit `a51c858`; delivery verified, see update below**)

**Goal:** Make the "System" appearance mode follow the OS light/dark scheme on startup, during onboarding, in Look Studio, and on live OS scheme changes, and close Task 27's recorded remaining gap by keeping `<meta name="theme-color">` in step with the resolved mode so installed-PWA browser chrome matches the app surface.

**Findings (source-checked before the fix):**
- Startup applied saved preferences through `applyPreferences` alone (`app.js`); its internal system resolution defaults to dark on a fresh document, so a student who chose "System" with a light OS got the night look on every load until Look Studio was opened.
- OS scheme changes were handled only while Look Studio was open (`controller.js` media listener); no other path re-resolved the scheme.
- `<meta name="theme-color">` was static (`#090d18`) and never followed the resolved mode.

**Implementation:** New `src/features/look-studio/system-mode.js` is the single source for OS-scheme resolution (`resolveSystemMode`, dark fallback when matchMedia is unavailable), theme-color mapping (light `#f8fafd` = day top-bar color, dark `#090d18` = existing static value), `applyResolvedMode` (resolved dataset pair + meta sync), and `watchSystemMode` (change subscription with legacy listener fallback and cleanup). Startup in `app.js` applies saved preferences through one `applySavedAppearance()` path that resolves "system" through the OS and registers the watcher so OS changes re-apply the saved look on any page. The Look Studio controller syncs browser chrome only when applying the real document surface; the preview canvas resolves its own mode without touching it. Onboarding's appearance step resolves "system" through the OS at apply time. No backend, dependency, manifest, service-worker, Pages-base, or workflow change.

**Focused evidence (working tree on top of `8ab90fd`):**
- `tests/system-mode.test.mjs` (new): **6/6 passed, zero skipped** — scheme resolution including the missing-matchMedia dark fallback, theme-color mapping, meta sync including a missing meta, dataset+chrome application, and watcher fire/cleanup/tolerance cases.
- `tests/look-studio.test.mjs`: **27/27 passed**, including new regressions proving the controller syncs chrome from the document look and never from the preview canvas.
- `tests/controller-navigation.test.mjs`: **71/71 passed, zero skipped** (57.7 seconds), including a new startup regression seeding mode `system` under both OS schemes: light scheme resolves the day look with theme-color `#f8fafd`, dark scheme the night look with `#090d18`.
- Adjacent suites (page-routes, onboarding-store, design-system, mobile-ux, pwa, safe-area): **54/54 passed**.
- `npm run verify:build`: passed; canonical Svelte entry, five application assets, `/Business-and-Finance-Club/` Pages base, no backend connectors.
- Full serialized `npm test`: **355/355 passed, 0 failed, 0 skipped** (290.8 seconds); `git diff --check` clean.

**Boundary:** Chromium/happy-dom evidence only; physical devices, real assistive technology, other engines, and live-Pages DOM interaction remain unverified. System mode with unavailable matchMedia keeps the historical dark default.

**Task 32 delivery update (2026-12-04):** Task 32 was committed normally as `a51c8589f90134a0e4bce6545c3362583a6e9dfc` and pushed to `main`. Its naturally triggered Pages workflow [47430074536](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47430074536) (run 249) completed with **success** and also supplied the follow-up evidence that the docs-only run 248 failure was intermittent: run 249 passed the same suite. The live Pages entry was fetched on 2026-12-04 and serves `assets/index-BpLMcr7b.js` + `assets/index-BkLXic-u.css`; the live JS is byte-identical to the local `dist` build of `a51c858` and contains the light theme-color value `#f8fafd` plus the `(prefers-color-scheme: dark)` watcher. Task 32 is therefore verified as served by Pages.


### Task 33 — Adopt the iOS shell and shared primitives (**DONE** — commit `3891c38`)

**Goal:** Replace the remaining glass/editorial chrome with the shell and primitives in `DESIGN.md` §5.1 and §1.2. Tokens are already migrated; this task changes structure and component CSS only.

**Scope:**
- Sticky header: 44px bar + safe-area top, `--color-topbar` material, `blur(20px) saturate(180%)`, `inset 0 -0.5px 0` hairline, centered 17/600 title, 44×44 icon buttons.
- Bottom tab bar: exactly 4 destinations, `height: var(--tabbar-total)`, 24px icons, 12/500 labels, tint-only active state, no pill background.
- Shared `.panel` → `--color-surface-solid`, `1px` `--color-border-strong`, `--radius-panel`, **no** `backdrop-filter`, **no** shadow.
- `.btn` → `min-height: 50px`, `--radius-button` (14px), 17/600; primary uses `--color-accent` / `--color-on-accent`.
- Inputs/selects → `min-height: 50px`, `--radius-control`, `--color-control`, focus `3px` `--color-focus-ring` at `3px` offset.
- Remove `backdrop-filter` and `box-shadow` from every static card, row, input, and button.

**Likely files:** `src/styles/shell.css`, `src/styles/components.css`, `src/styles/responsive.css`, `src/components/TopBar.svelte`, `src/components/MobileBottomNavigation.svelte`.

**Acceptance:**
- `rg -n "backdrop-filter" src/styles` returns only header, tab bar, sheet, segmented thumb (Look Studio skin selectors may retain theirs).
- No literal `#hex`, `rgba()`, or `cubic-bezier()` outside `tokens.css`.
- Header, tab labels, and icon buttons meet 44px targets at 320px width; no horizontal overflow.
- Existing shell/nav/safe-area tests pass; update only assertions that encode the retired glass values.

**Do not:** add a 5th tab, hide the tab bar on scroll, reintroduce `--screen-atmosphere` art, or touch simulation logic.

### Task 34 — Rebuild money surfaces: Overview, Activity, Savings (**DONE** — commit `000ceaf`)

**Goal:** Apply `DESIGN.md` §5.3 and §2 to the three highest-traffic money screens.

**Scope:**
- Overview: one hero balance block (34/41 Manrope 700, tabular), one 8px budget track, no second hero number.
- Activity: date-grouped lists (`Today`, `Yesterday`) inside `--radius-card` containers; 64px rows; 40px badge; 12px gap; amount right-aligned tabular; 0.5px separators inset 68px.
- Savings: goal cards use the lesson/checklist geometry, `4px` progress, 50px CTA; "Add money" opens the Task 35 keypad sheet, not an inline form.
- Empty states: one 20/600 heading, one 15/400 sentence, one secondary action.

**Likely files:** `src/pages/OverviewPage.svelte`, `src/pages/ActivityPage.svelte`, `src/pages/SavingsPage.svelte`, `src/styles/pages.css`.

**Acceptance:**
- `rg -n "#[0-9a-fA-F]{3,8}|rgba?\(" src/pages src/styles/pages.css` returns zero hits.
- Every currency/percentage node has `font-variant-numeric: tabular-nums` and the `--font-financial` family.
- Rows are keyboard reachable; the whole row is one link/button, not nested buttons.
- Contrast: all text pairs meet 4.5:1 in both themes (reuse the design-system contrast helper).
- Existing savings/activity/overview tests pass.

**Do not:** show more than one hero balance, use colored full-row fills, add per-page background washes, or change any simulation math.

### Task 35 — Rebuild movement and Business: keypad, status, switcher, KPIs (**DONE** — commit `ce60ec0`)

**Goal:** Apply `DESIGN.md` §5.4 and §5.5 to transfers, marketplace checkout, receipts, and the Business page.

**Scope:**
- Amount entry: centered 48/56 Manrope 700 tabular, `$` prefix, 3×4 keypad, 64px keys, 8px gap, `--radius-button`, pressed scale 0.97.
- Status: one 24px pill per transaction (`Completed`, `Pending`, `Declined`) plus one plain-English reason sentence ≤90 characters. No codes.
- Business: 44px segmented track (36px thumb) for Personal/Business; 2-column 96px KPI cards; itemized receipt rows.
- Pending/declined states must be visually distinct without color alone (label + dot).

**Likely files:** `src/pages/BusinessPage.svelte`, `src/pages/ActivityPage.svelte`, `src/pages/InvestingPage.svelte`, relevant marketplace UI in `app.js` or a focused component, `src/styles/components.css`.

**Acceptance:**
- Keypad keys and segmented items meet 44px effective touch height.
- No `alert()`/`confirm()` for status; status is rendered inline and announced via `role="status"`.
- Personal and Business ledgers never share a KPI card.
- Existing business/marketplace/banking tests pass; add one test per status state.

**Do not:** add confetti, sounds, countdowns, "Buy now" urgency, or green/red row fills.

### Task 36 — Rebuild learning and watchlist: lessons, glossary sheet, sparklines (**DONE** — commit `7296ceb`)

**Goal:** Apply `DESIGN.md` §5.2, §5.6 and §5.7 to onboarding, learning cards, glossary terms, and Investing.

**Scope:**
- Onboarding: one concept per card, 4px segmented progress, 50px primary CTA, no streak/timer/guilt copy.
- Glossary: dotted-underline inline trigger with a 44px hit area; opens one bottom sheet with the term as 22/700, exactly two sentences at 17/22, and one "Got it" button.
- Bottom sheet: 36×5 grabber, 24px top radius, scrim, spring 420ms, focus trap, Escape/scrim close, focus return, body scroll lock, no stacked sheets.
- Investing: 56px watchlist rows (ticker 15/600, name 12/400, 64×24 inline SVG sparkline, 24px neutral change pill), calm 0.5px detail gridlines, scrubbed tooltip.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/pages/InvestingPage.svelte`, `src/pages/OverviewPage.svelte` learning cards, new `src/components/BottomSheet.svelte`, `src/styles/components.css`.

**Acceptance:**
- `prefers-reduced-motion: reduce` removes sheet travel and all press scaling.
- No image requests for charts; sparklines are inline SVG with `viewBox`.
- Sheet focus trap/return covered by a browser test.
- No streak, heart, timer, or celebratory animation exists in the diff.
- Existing onboarding/investing/accessibility tests pass.

**Do not:** add external chart libraries, remote icons, or a second sheet layer.

## Globe branch-only bounded note — skeleton shimmer duration tokenization (2026-12-06)

This isolated follow-up is not a numbered queue task and does not change the next READY task (Task 37). Its scope is limited to:
- Add `--duration-skeleton-shimmer: 1.4s` in `src/styles/tokens.css` and reference it from `.empty.is-loading::before` in `src/styles/motion.css`, preserving the existing cadence.
- Add `tests/skeleton-motion-token.test.mjs` to assert the token, its consumption, and the one-iteration system and Look Studio reduced-motion safeguards.
- Record the clean-base comparison and exact verification in `QA_CHECKLIST.md`; the full-suite failure set was checked against detached base `d3d43d262e055f166077cde09af58fa6eefcb038`.

### Task 37 — Complete PWA viewport and browser-chrome metadata (**DONE — Globe implementation 2026-12-06**)

**Goal:** Match the entry document's viewport and initial browser-chrome metadata to `DESIGN.md` §1.4, while keeping runtime theme-color synchronization correct.

**Scope:**
- Add `interactive-widget=resizes-content` to the existing viewport content; preserve `viewport-fit=cover` and existing width/scale values.
- Replace the single static theme-color tag with the dark/light media-specific values from §1.4: dark `#000000`, light `#f2f2f7`.
- Update `syncThemeColor()` to synchronize both theme-color tags for the resolved mode, preserving the existing return value and missing-meta behavior.
- Add focused PWA markup and runtime synchronization tests only.

**Likely files:** `index.html`, `src/features/look-studio/system-mode.js`, `tests/pwa.test.mjs`, `tests/system-mode.test.mjs`.

**Acceptance:** The viewport and two scheme-specific tags match §1.4 exactly; runtime light/dark updates keep both tags aligned; absent theme-color tags still return `null`; unrelated metadata remains untouched.

**Focused checks:** `node --test tests/pwa.test.mjs tests/system-mode.test.mjs`; `git diff --check`.

**Do not:** change theme tokens, install UI, the manifest, service worker, Pages base, or unrelated appearance behavior.


**Globe completion evidence (2026-12-06):**
- The branch already had the required viewport, light theme-color tag, and runtime synchronization across both theme-color tags. This increment changed only the static dark tag from `#080d18` to `#000000`, plus its tests; `src/features/look-studio/system-mode.js` needed no modification.
- Test-first: the PWA dark-tag assertion was changed first and failed on the old `#080d18` value. The existing mixed PWA test then exposed its stale browser-chrome expectation; its isolated red run confirmed the exact mismatch. The updated test now expects dark browser chrome `#000000` while preserving manifest `theme_color`/`background_color` at `#080d18`.
- `node --test tests/pwa.test.mjs tests/system-mode.test.mjs`: 13/13 passed. The targeted existing PWA assertion: 1/1 passed. `npm test`: 390 tests, 377 passed, 13 failed; those are the same 13 baseline failures listed in `QA_CHECKLIST.md` from the clean `d3d43d262e055f166077cde09af58fa6eefcb038` base (389 tests, 376 passed, 13 failed), so no failure regression. `npm run verify:build` passed; it emitted three non-blocking Svelte accessibility warnings for `tabpanel` sections in `BusinessPage.svelte` and a `dialog` section in `BottomSheet.svelte`.
- Reference note: this queue item points to `DESIGN.md` §1.4, but the current `DESIGN.md` has no numbered §1.4 or PWA metadata values. The queue itself specifies the exact dark/light values, and the existing runtime mapping agrees; this mismatch did not block the bounded implementation.


### Task 38 — Align fresh Look Studio defaults with the approved solid-first baseline (**DONE — Globe, 2026-12-06**)

**Priority and source:** This is the highest-priority explicit remaining production mismatch in `DESIGN.md` §15/§71 and `DESIGN_RULEBOOK.md` rule 4/§93: shared tokens are solid-first, but newly initialized/default runtime preferences still select Liquid Glass. Liquid Glass must remain available as an optional preset.

**Goal:** Make only newly initialized/default preferences select an existing solid-first preset while preserving all 14 style IDs, the current preference key/schema, existing saved preferences, global/page override behavior, and Liquid Glass availability.

**Acceptance checks after unblock:** (1) a first-run/no-saved-preferences test proves the approved solid-first default; (2) existing saved preferences load unchanged; (3) all existing style IDs remain available and the preference key/schema are unchanged; (4) page-specific overrides still merge over global preferences and reset restores inheritance; and (5) Liquid Glass remains explicitly selectable. Write the focused tests first, then make the smallest runtime change.

**Resolution (2026-12-06):** Both blockers cleared. Audi shipped its solid-first default in commit `72042cb` using the existing `minimalism` preset ID, and Globe's own `src/features/look-studio/catalog.js` contains the same 14-style registry with `minimalism` first — no new preset ID was needed and no owner guess was required. The standing constraints below still hold.

**Completion evidence (Globe, 2026-12-06; test-first):** The runtime change is exactly one line — `DEFAULT_STYLE_ID = 'liquid-glass'` → `'minimalism'` in `src/features/look-studio/catalog.js` (the store derives `DEFAULT_PREFERENCES`, `defaultCopy()`, and normalization fallbacks from it, so no schema/key/save change was needed). Tests were updated first and observed RED (7 default-dependent look-studio assertions plus the renamed design-system default assertion failed against the old `liquid-glass` default), then GREEN after the one-line change. Coverage added in `tests/look-studio.test.mjs`: (1) empty/no-saved-preferences starts on solid-first `minimalism` with the storage key `mh-orbs-product-look-studio:v1` and schema version `1` unchanged; (2) existing saved Liquid Glass preferences and page overrides load unchanged with no storage rewrite; (3) all 14 style IDs remain available; (4) page overrides still merge over global preferences (existing deep-merge test) and reset-all restores the solid-first default while page reset restores inheritance (existing controller tests, updated expected default); (5) Liquid Glass remains explicitly selectable and applies when chosen. Focused results after the change: `node --test --test-concurrency=1 tests/look-studio.test.mjs` **29/29**; `tests/design-system.test.mjs` 20/28 with only its 8 known baseline failures remaining; onboarding-store + system-mode + page-routes + mobile-ux **37/37**; portal-shell + shared-scenarios **24/24**; controller-navigation **74/74**; nav-gestures + shared-scenario-overview 7/10 with only the 3 known baseline failures; mobile-savings-geometry 40/41 with only the known PWA-install baseline failure. `npm run verify:build` passed (canonical Svelte entry, five application assets, Pages base, no backend connectors). Full `npm test` rerun with complete output capture: **393 tests, 381 passed, 12 failed, zero skipped** — identical failure names to the recorded 12-failure baseline at `d04e53a`, so **no new failures**. (A first full-suite run reported 13 failures, but the extra failure did not reproduce in the full rerun or in any isolated file run; consistent with the documented real-Chromium contention flake class, it is recorded as transient, not a regression.)

**Standing constraints:** do not create a new preset ID, alter saved data/schema or the storage key, remove any of the 14 style IDs, change the unresolved menu-control placement, or implement from superseded documentation.


## Globe branch-only follow-up — define the mobile menu's minimum touch target (**DONE — commit `d04e53a`, 2026-12-06**)

**Canonical requirement:** `DESIGN.md` → “Motion, feedback, and accessibility” requires at least 44px targets for primary controls; `DESIGN_RULEBOOK.md` rule 13 aims for at least 44 × 44 CSS-pixel touch targets. The exact Globe baseline failure is `mobile menu button keeps a 44px minimum touch target at narrow phone widths`.

**Bounded implementation:** `responsive.css` already sizes `.nav-toggle` from `var(--touch-min)`, but the token was absent from `tokens.css`, leaving computed width and height empty at phone width. Define the shared `--touch-min: 44px` token. Preserve the existing menu position, swipe/drawer behavior, and other functionality; do not edit the shared design-system test file.

**Acceptance checks:**
- `tests/mobile-menu-touch-target.test.mjs` verifies the actual resolved `.nav-toggle` width and height are each at least 44px at 390px viewport width; observe the test fail before the token change and pass after.
- The existing named mobile-menu assertion in `tests/design-system.test.mjs` passes unchanged.
- Run `npm test`, compare its failures with the recorded 13-failure baseline in `QA_CHECKLIST.md`, run `npm run verify:build`, and run `git diff --check`.

**Boundary:** This does not choose or change the unresolved location of the accessible menu control, resize the bottom tab bar, or touch Audi’s worktree or `main`.

**Completion evidence (commit `d04e53a`, 2026-12-06):** `src/styles/tokens.css` defines the previously missing `--touch-min: 44px` token consumed by the narrow-phone `.nav-toggle` rules in `src/styles/responsive.css`. `tests/mobile-menu-touch-target.test.mjs` was added first and failed on the empty computed width before the token existed; it passes after. The existing named assertion in `tests/design-system.test.mjs` passes unchanged. Focused runs: `node --test --test-concurrency=1 tests/mobile-menu-touch-target.test.mjs` 1/1 and the named design-system assertion 1/1. Full `npm test`: **391 tests, 379 passed, 12 failed, zero skipped** — versus the pre-change baseline (390 tests, 377 passed, 13 failed), the only removed failure is the touch-target one and there are no new failures. `npm run verify:build` passed (with the three previously recorded non-blocking Svelte accessibility warnings), and `git diff --check` was clean. Full records: `QA_CHECKLIST.md` → “Globe branch-only verification — mobile menu touch target” and its “Exact final verification delta”.


## Globe branch-only follow-up — bind the drawer scrim test to the canonical token (2026-12-06)

**Canonical requirement:** `DESIGN.md` → "Navigation and responsive behavior" requires the drawer overlay to dim the stationary app with a scrim; `tokens.css` owns that color as `--color-scrim: rgba(2, 5, 12, 0.64)` (dark `:root`). The recorded Globe baseline failure `an inboard horizontal swipe opens a dimmed overlay while the app stays in place` failed only on a stale hard-coded test literal (`rgba(0, 0, 0, 0.6)`), while production correctly uses `var(--color-scrim)` (`src/styles/responsive.css`, `components.css`, `pages.css`).

**Bounded implementation (test-only):** `tests/nav-gestures.test.mjs` now parses the dark `:root` `--color-scrim` value from the same tokens.css text it already injects and asserts the computed backdrop color against that token value, so the assertion can never drift from the token again. No production CSS or component changed; no assertion was deleted or weakened — the dim-scrim behavioral check is intact and now token-bound.

**Evidence:** Production verified token-first: the drawer/backdrop, dialog, and page-scrim rules all reference `var(--color-scrim)`, so the computed dark value is `rgba(2, 5, 12, 0.64)` and the old test literal was the defect. After the change: `node --test --test-concurrency=1 tests/nav-gestures.test.mjs` **4/4** — this also cleared the second recorded nav-gestures baseline failure (`choosing the already-active page inside the drawer closes it without adding history`), whose failure was a heap-pressure cascade of the stale scrim assertion's diff output in the shared happy-dom process, not an independent behavior bug. Combined `node --test --test-concurrency=1 tests/nav-gestures.test.mjs tests/shared-scenario-overview.test.mjs`: 9/10, leaving only that file's separate `the shared learning flow appears before the single balance hero` baseline failure. `npm run verify:build` passed. Remaining recorded baseline failures after this slice: the 8 named design-system failures, `PWA install guidance adapts to iOS Safari, Android install prompts, and standalone mode`, and `the shared learning flow appears before the single balance hero containing both balances`.


## Globe branch-only follow-up — restore the adopted shell motion vocabulary (2026-12-06)

**Canonical requirement:** `DESIGN.md` → "Motion, feedback, and accessibility": use the motion tokens in `tokens.css`; `DESIGN_RULEBOOK.md` rule 13: at least 44px targets with 48px preferred for primary mobile navigation. The recorded baseline failure `PWA install guidance adapts to iOS Safari, Android install prompts, and standalone mode` stacked two production defects introduced when the approved token replacement (`7e77c23`) dropped vocabulary that the adopted iOS shell CSS (`3891c38`) still references: (1) every `var(--ease-out)`/`var(--spring-press)`/`var(--duration-instant)` transition declaration was invalid at computed-value time (drawer animation snapped with browser-default `ease`, press feedback dead), and (2) the Android brand hit-area expansion (`html[data-platform="android"] .brand::after`, `inset: calc(var(--hit-slop) * -1)`) was dead.

**Bounded implementation:** `src/styles/tokens.css` adds the shell-vocabulary compatibility aliases, each resolving to a canonical semantic token or the branch's own documented value: `--duration-instant: 80ms`, `--ease-out: var(--ease-enter)`, `--spring-press: var(--ease-emphasized)`, and `--hit-slop: 2px` (the value from this branch's own iOS-first token alignment commit `00da0a7`; 44px + 2px per edge = the 48px preferred primary-navigation target). No stylesheet call site changed; aliases follow the established "aliases resolve to semantic tokens, never duplicate values" contract and are marked for call-site migration.

**Evidence:** New `tests/motion-token-contract.test.mjs` (3 tests) locks the alias definitions and proves the shared token file defines each name. `node --test --test-concurrency=1 tests/mobile-savings-geometry.test.mjs`: **41/41** (was 40/41) — the drawer now computes `cubic-bezier(0.16, 1, 0.3, 1)` and the Android brand hit area extends above/below the 44px visual target. design-system + skeleton-motion-token: 29 tests, only the 8 known design-system baseline failures. `npm run verify:build` passed.

**Remaining known gap (recorded, not fixed here):** a full-source scan shows ~90 referenced custom properties are still undefined (type-scale names like `--type-headline-*`/`--type-caption-*`, sheet tokens `--sheet-*`/`--duration-sheet`/`--spring-sheet`, keypad/status/segment/KPI tokens, z-layers `--z-tabbar`/`--z-toast`/`--z-sheet`/`--z-sticky`, `--header-height`/`--tabbar-total`/`--color-tabbar`, `--material-blur`/`--material-saturate`, `--control-min-height`, `--font-size-page-title`, `--border-hairline*`, `--radius-*` variants, `--weight-*`, and more). They share one root cause with the eight remaining design-system baseline failures and need a token-by-token reconciliation against `tokens.css`/`DESIGN.md` (some, like `--screen-atmosphere`, must be removed at the call site instead of defined — see the flat-canvas note). Each reconciliation slice must be evidence-backed; do not bulk-define values without a source.

**Reconciliation progress (updated per slice):** since the gap was recorded, `tokens.css` has restored, evidence-backed: `--screen-atmosphere` (flat shared canvas slice), `--font-size-page-title` (page-title slice), and in this slice the shell control/type families `--type-headline-size/line/tracking/weight` (17px / 22px / −0.43px / 600) and `--type-tab-label-size/line/tracking/weight` (12px / 14px / 0px / 500) plus `--radius-button: 14px` and `--control-min-height: 50px` — triple-sourced from this branch's own `00da0a7` iOS-first alignment, the recorded `.btn` spec above (`min-height: 50px`, `--radius-button` 14px, 17/600), and the parallel audi-branch token restoration `db8a5fd` (read-only reference evidence; no files copied between branches). A fresh two-pass scan of `src/**` (59 files) now shows **73 undefined names** still used without fallback (sheet/keypad/segment/status/watchlist metrics, `--border-hairline*`, z-layers `--z-tabbar`/`--z-toast`/`--z-sheet`/`--z-sticky`, `--header-height`/`--tabbar-total`/`--color-tabbar`, `--material-blur`/`--material-saturate`, `--weight-*`, and the remaining type families). The same evidence rule applies to each; the list closely mirrors what audi's `db8a5fd` restored.

**Brand faces restored (this slice):** `tokens.css` now carries the Manrope `@font-face` pair (`assets/fonts/manrope-latin*.woff2`, already committed to the repo) and the `--font-display` / `--font-financial` brand-face tokens ("Manrope carries display type and financial figures; DM Sans carries UI text" per the design authority). The adopted `base.css` heading/financial-figure rewiring (`var(--font-display)` / `var(--font-financial)` with the Look Studio system-typography remap preserved) was already in place — only the definitions were missing, so h1, `.balance-amount`, and `.admin-metric-value` silently fell back to the UI face. Default look typography stays `dm-sans`, so the system remap does not fire by default; Liquid-Glass-era typography opt-out behavior is unchanged.

**Shell z-layers restored (this slice):** `tokens.css` defines the component-scoped layer ladder the adopted shell stylesheets consume: `--z-sticky: 20` (top bar), `--z-tabbar: 30` (mobile bottom nav), `--z-scrim: 40`, `--z-sheet: 45`, and `--z-toast: 46` (toast above page chrome and the tab bar, below the nav drawer's `z-index: 50`, riding just above a bottom sheet). Source: this branch's `00da0a7` ladder, confirmed by `main` (`--z-toast: 46`) and the parallel audi restoration `db8a5fd`. The approved-but-unconsumed `--layer-*` semantic baseline stays untouched; the two vocabularies coexist until call sites migrate.

**Superseded Dark-Era test clauses aligned (this slice):** two stale test expectations in `tests/design-system.test.mjs` were updated to the corrected authority (test-side only; no production behavior changed): (1) `financial headline scale and standard easing…` now asserts the corrected shared ease `cubic-bezier(0.2, 0.75, 0.25, 1)` from `tokens.css` instead of the superseded Dark Editorial ease `(0.22, 1, 0.36, 1)`; the featured-balance scale clause is unchanged (production `clamp(2.5rem, 5vw, 3.5rem)` matches DESIGN.md's "expressive sizes for a small number of featured balances" — Globe docs do not pin the balance to `--font-size-hero`, so audi's token-consumption clause was deliberately NOT adopted here). (2) `shared styles carry no pre-redesign palette remnants` now scans only consuming stylesheets: `tokens.css` is the semantic source that legitimately declares the corrected warm accent `#dfbd76` and its ambient rgba values; the gold-literal ban and retired-hex ban (#54d6a0/#ff8585/#f59e0b/#38bdf8) remain, and the consuming sheets verified clean of both. **Follow-up recorded:** audi's version also bans scattered neutral-gray literals `rgba(127, 127, 127, …)`; Globe still has 6 (pages.css:1269, 1287, 1325; look-studio.css:1156, 1162, 1163 — two of them are `var(--color-border-strong, …)` fallbacks). Fixing those changes hover/focus visuals, so it stays a separate evidence-backed slice.

**Overview ordering test aligned with the balance-first decision (this slice):** the last recorded baseline failure, `the shared learning flow appears before the single balance hero containing both balances`, encoded the scenario-first contract from `14116e5` ("Prioritize shared scenarios on Overview"). The owner's later, current decision `d3d43d2` ("prioritize Home balance and local previews", 2026-12-06, on this branch) reordered Home to lead with the `.mh-balance` hero and updated `tests/overview-section-navigation.test.mjs` + `tests/controller-navigation.test.mjs` to that order, but missed this stale assertion in `tests/shared-scenario-overview.test.mjs`. The test now asserts the current contract — one hero containing both `#wallet-balance` and `#savings-balance` leads, and `#shared-scenario-card` follows — with a comment citing the supersession; all other assertions are unchanged. Renamed to `the single balance hero containing both balances leads Overview, with the shared learning flow after it` (the old failure name is retired with the superseded contract it asserted). No production change: the rendered order already matched `d3d43d2`.

**Full-suite re-baseline (milestone):** `npm test` at tip `fab3dad`: **396 tests, 396 passed, 0 failed, 0 skipped, exit 0** (complete output captured to file; no OOM). All 12 recorded baseline failures from `d04e53a` are resolved; no new failures. Remaining token-reconciliation follow-ups stay recorded above (~68 undefined names, gray literals, `--layer-*` migration).
