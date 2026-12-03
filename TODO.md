# MH Orbs Sequential Build Queue

> **O1: start with Task 1 and work in order.** Read `PRODUCT.md` and `SCOPE.md` first. This is a fresh, code-checked queue—not a continuation of the example list numbered 1–49 from an earlier discussion. That list was illustrative only: do not claim its items are complete, create task 50, or infer history from it.

## Operating rules for this run

- O1 is the **single writer** on the shared `main` branch. Do not dispatch parallel coding agents, create competing branches, or let other agents push while this run is active. A roughly ten-agent workflow is a later owner discussion.
- Before each task, check `git status --short --branch`. If the tree is not clean, or the current branch is not `main`, inspect and report before touching anything. Preserve work; never reset, force-push, or overwrite changes you did not create.
- Do only the next `READY` task. Implement the smallest independently testable change, add/update focused tests, run the commands listed for that task, review `git diff`, then create one meaningful commit for that task. Do not batch unrelated work or leave broken code on `main`.
- Push each completed, verified task commit to `origin/main`, as requested. A push starts the existing GitHub Pages workflow automatically. Leave the workflow unchanged; do not manually dispatch/cancel/retry it. The owner handles live-site testing and any workflow follow-up. Report a workflow result only if one is already available; do not let its failure silently change product scope.
- Do not add a backend, authentication, remote data, or real identity mapping in this queue. Never put actual participant names, contacts, IDs, financial data, or addresses into browser storage or fixtures.
- If a focused check fails, investigate the cause before changing code. After two distinct reasonable hypotheses fail, stop rather than cycling retries; report the exact command/error, the smallest blocker/decision, and the last green commit. If your partial changes cannot be made green safely, revert only your own uncommitted task changes after confirming their diff; never undo earlier work.
- Keep commits small and independently pushable. Run `npm test` and `npm run verify:build` at the milestones named in tasks and before final handoff. Do not run repeated full suites when focused tests answer the question.

## Verified current baseline (already present; not new queue tasks)

- [x] Svelte/Vite static application with Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio pages; query-based navigation and mobile drawer/navigation.
- [x] Public browser-local simulation with explicit no-login, no-sharing, no-security, and no-real-financial-data warnings; local reset control and confirmation are present (one confirmed scope mismatch is listed below).
- [x] Separate public alias/club-role roster store that starts empty in development (`src/features/public-roster/store.js`, `src/pages/AdminPage.svelte`). This is distinct from the five fictional local practice personas seeded by `app.js` for simulation testing; those fixtures are not the real participant roster.
- [x] Local onboarding UI/store for alias, learning interests, borough/neighborhood interests, career lenses, accent, and light/dark mode (`src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`).
- [x] Three shared learning prompts with choices, profile-specific opportunities/twists, saved per-profile local progress, and reflection (`src/sim/shared-scenarios.js`, `src/pages/OverviewPage.svelte`). Saving now requires both the first-step choice and opportunity response; it records scenario progress only, without changing wallet, savings, or activity.
- [x] Fictional monthly cash-flow calculation and manual month advance, borough rent rules, jobs/career training with visible course/payroll milestones, housing, savings interest, a read-only income/bill stress test, savings goals/planner, invented investment assets/trades, fictional property/mortgage/equity, one local business P&L/settlement with estimated post-launch wallet balance, and a personal wealth summary (`src/sim/`, `app.js`, `src/pages/`).
- [x] Admin roster role labels explicitly say Member, Officer, and Treasurer are labels only, not permissions (`src/pages/AdminPage.svelte`).
- [x] Relevant focused test files exist under `tests/` for onboarding, scenarios, cash-flow, stress, savings, investing, property, business, wealth, roster, routes, accessibility, and build artifacts.

### Partial or absent — do not mark these complete

- Onboarding preferences are persisted separately from `app.js` simulation profiles. A user-created onboarding profile does not yet receive its own wallet, economy, goals, investments, business, and activity record.
- The three approved goals are not yet a unified, persisted progress framework. Cash-flow and stress controls exist; reserve/bills concepts appear in the UI, but the three goals are not fully connected and measured together.
- Current separate scenarios are not complete individual lives with varied origin, family dynamics, starting financial class, and changing random life events.
- Current business simulation is one local business and a local idea form; there are no peer listings, orders, shared inventory, cross-device trade, or review queue.
- Borough fixtures do not provide neighborhood, NYC-wide, or broader-market analysis. No real identity mapping, secure launch onboarding, account system, shared backend, or admin class analytics exists.
- **Confirmed reset mismatch:** the reset confirmation says local roster entries are cleared, but `resetLocalDemo()` removes only the simulation storage key. The separate public roster key is `mh-orbs-public-roster:v1`, so the roster currently persists despite the confirmation; Task 1 corrects this.

## Queue

### Task 1 — Align reset behavior with the local data it promises to clear (**DONE** — commit `c95c444`, pushed; verified 2026-12-01)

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

### Task 4 — Choice-driven opportunities and life events (**DONE** — commit `40f8583`; verified 2026-12-01)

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

### Task 7 — Student businesses and peer marketplace (**DONE** — commit `3016f2c`; verified 2026-12-01)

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

### Task 11 — Calm onboarding and local profile controls (**DONE** — commit dbe8bad; verified 2026-12-02)

**Goal:** Refine the existing onboarding into a clear, resumable flow while preserving the secure identity step for the later backend phase.

**Prerequisites:** Task 2 complete; use the already implemented profile/goal preferences from earlier queue tasks. Do not collect real identities.

**Likely files:** `src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`, `src/AuthenticatedApp.svelte`, profile/navigation controls, focused UI tests.

**Acceptance criteria:** A student can create/edit a fictional pseudonym/profile, select goals, neighborhood interests, career lens, and theme, save progress, resume the last local profile, switch profiles, and access a visible reset. The development roster stays blank and onboarding never asks for real legal identity. Document the future secure flow as: select real participant identity, then create pseudonym; implement that step only with a later approved secure backend and private admin mapping. No exact addresses.

**Checks:** UI tests for first run, resume/incomplete progress, switching, reset confirmation, keyboard/mobile accessibility, and local-only notices.

**Commit:** `feat: polish local student onboarding`

**Prompt:** Implement Task 11 only after Task 2. Make the local fictional-profile setup calm, personal, and resumable, including goals, NYC interests, career lens, appearance/theme, profile switch, and visible reset. Do not add real identity selection or identity fields to local storage; that final launch step is backend-blocked by design. Keep the real roster empty and test the complete local path.

### Task 12 — Release and content-safety verification (**DONE** — commit recorded in QA_CHECKLIST.md; verified 2026-12-02; Task 9 excluded as owner-blocked per BLOCKERS.md)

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
