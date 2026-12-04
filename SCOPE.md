# MH Orbs Product Scope

`PRODUCT.md` is the stable purpose and project boundary. This document is the detailed agreement for the next frontend increments. `TODO.md` is the source-checked, sequential implementation queue and copy-ready handoff for O1.

## What we are building

Build MH Orbs as a real Business & Finance Club platform with a substantial learning simulation—not a demo-only product. Preserve the current Svelte/Vite app and its Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio pages. Students should be able to use it between meetings to make choices, explore trade-offs, learn core concepts, and see their fictional circumstances change.

The simulation centers on a fictional 19–20-year-old college student living in NYC. Individual lives can differ in whether the student was born in the city or moved there, family dynamics, starting resources, neighborhood interests, career lens, choices, opportunities, and random life events. Those differences should allow realistic paths from very poor to very wealthy, without stereotyping people or promising a particular career or salary. Keep all financial values and rules clearly fictional.

## Learning and simulation requirements

- **Personal finance:** Teach income, expenses, cash flow, saving, reserves, investment risk, assets, liabilities, borrowing, and trade-offs using fictional amounts.
- **Business:** Support student-run fictional product and service businesses, business planning, operating costs, revenue, and eventually a peer marketplace. The current one-business simulator and local idea form are starting points, not the finished market.
- **Markets and scale:** A student's personal life/account remains individual. Related simulation activity may connect across personal, neighborhood, borough, NYC, and broader-market scales. Do not represent today's browser-local records as connected across participants or devices.
- **Jobs and opportunities:** Include age-appropriate work and opportunities as part of the fictional life. Use career paths and choices; do not guarantee specific careers, salaries, or employment.
- **Events and agency:** Choices matter, while luck and random life events can change circumstances. Outcomes should be understandable and replayable enough for learning. Do not invent the overall turn cadence: an explicit manual one-month advance exists today, but the future rules for time advancement, shared state, and between-meeting activity remain open.
- **Three approved goals (use these, not substitutes):** (1) positive monthly cash flow after scenario bills; (2) a reserve equal to one month of those bills; and (3) an income-drop/cost-increase stress test that shows how the shortfall changes. The stress test may remain an estimate and must not silently change balances.
- **Approvals:** Ordinary student-to-student trades do not require admin approval. Build realistic review for consequential or exceptional actions such as business launches, loans, high-value assets, and investment moves. Keep thresholds, action categories, reviewer rules, and any limits on who can approve open until explicitly decided; do not silently invent a universal dollar cutoff.

## Identity, onboarding, and privacy

- The development roster stays blank. At launch, an admin-managed roster of about 30–35 real participants is the planning target. Keep the real-identity-to-pseudonym mapping private to authorized admins.
- The intended first-run sequence is calm and personal: select the real participant identity, create an in-app pseudonym, then choose learning goals, NYC neighborhood interests (never an exact address), a career lens, and appearance/theme. Save progress, reopen the last profile, and provide visible profile-switch and reset controls.
- The current public app has no authentication, backend, shared storage, or secure admin permissions. Do not collect, store, or simulate a secure real-identity mapping in browser storage. Until a later backend phase, develop only with clearly fictional local profiles and keep the real roster empty. The final real-identity selection and private mapping are therefore a future backend-dependent requirement, not a promise that the current frontend can securely deliver it.
- The user is considering code-based identity verification and allowing pseudonym changes. Neither is settled; validate them before implementation.
- Store no real financial details or other sensitive personal data in the simulation. Local role selection is not authorization. Clearly state that browser-local data can be read or changed by anyone using the same browser profile.
- Reset/switch behavior must be visible, tested, and non-destructive to unrelated appearance settings. The intended reset contract preserves saved scenario plans and Look Studio preferences.

## Analytics and sharing

Students may inspect their own simulation data and progress. A local admin-only aggregate-insights panel exists in the current app; it summarizes only fictional profiles in this browser. This is a client-side interface boundary, not secure authorization or shared class data. Whole-class analytics remain unavailable across participants/devices and require the later backend and server-side permissions.

**Coordinator proposal — pending owner approval:** default the student view to personal progress only, with no peer ranking. If comparative or cohort context is later offered, make it anonymous and optional. Do not present this proposal as already approved.

## Current implementation snapshot (verified against source and tests; see Task 25 evidence in `PROJECT_AUDIT.md` and `QA_CHECKLIST.md`)

The current app is a public, no-login Svelte 5/Vite frontend hosted on GitHub Pages. `src/AuthenticatedApp.svelte` provides the app shell, notice banner, and persistent navigation around the eight existing product pages. `src/pages/OverviewPage.svelte` hosts the optional five-stage student setup within Overview and shows the simulator when setup is skipped, completed, or not applicable. The Vite base is `/Business-and-Finance-Club/`.

`app.js` is the current browser-local controller and main simulation state. It seeds five explicitly fictional local practice personas, while the separate public roster in `src/features/public-roster/store.js` starts empty and stores only public aliases and club roles in local storage. Keep these two concepts separate: seeded fictional fixtures do not mean the club roster is populated.

Existing code includes:

- An optional five-stage onboarding flow and its existing schema-v1 store (`src/components/OnboardingWelcome.svelte`, `src/features/onboarding/store.js`). It guides students through Welcome, Personalization, Goals and interests, Preferences, and Review, with transient completion; it supports per-profile progress/resume, Skip on each stage, and visible session-only unsaved state when browser storage fails. User-created `practice-*` profiles share their ID with the local simulation member. Onboarding writes the alias and preferences to the **active canonical practice profile** (Task 14, `707ce5a`), offers the three exact approved finance goals and persists them per profile (Task 15, `8650b47`), and sends appearance selections through the existing Look Studio path (Task 16, `4e352fc`). The guided interface preserves those contracts without changing the store schema.
- Three shared educational prompts with per-ID choices, profile-specific opportunities/twists, and local progress (`src/sim/shared-scenarios.js`, `src/pages/OverviewPage.svelte`). The save action now requires both the first-step choice and the opportunity response; saving records scenario progress only and does not change wallet, savings, or activity. This is not yet a complete individual life history or a shared economy.
- A manual monthly household model with fictional jobs, career courses and visible payroll/course milestones, borough rents, housing types, taxes, food, transit, utilities, savings interest, and month settlement (`src/sim/monthly-economy.js`).
- A read-only pay-cut/bill-increase stress calculation and Overview controls (`src/sim/budget-stress.js`).
- Savings goals and a contribution planner; fictional assets/trades; rent-versus-buy and mortgage/property equity; business planning with a monthly P&L; and a local wealth summary (`src/sim/savings-planner.js`, `src/sim/investing-economy.js`, `src/sim/property-economy.js`, `src/sim/small-business.js`, `src/sim/wealth-economy.js`). New business plans stay as **unlaunched drafts**: no setup or permit Orbs are charged and drafts cannot trade until the owner-approved launch-review workflow exists (Task 13, `eb9c8f5`).
- Responsive navigation, a local alias/role roster, and a customizable Look Studio. The Admin roster explicitly says Member, Officer, and Treasurer are labels only and do not grant permissions.

**Reset handling (resolved 2026-12-02/03):** The normal confirmed/cancelled reset paths were fixed in Task 1 (commit `c95c444`). Task 20 (`d061833`) added failure-injection coverage and made partial failures non-destructive: every store's real fate is attempted and reported, surviving records are never overwritten, and a refused simulation key keeps protected mode; `710474c` ends protected mode when the simulation key actually clears. Regression tests live in `tests/controller-navigation.test.mjs`.

The current tests cover the listed models, UI contracts, browser-local behavior, and static-build rules. Tasks 2–8, 10, and 11 added deterministic fictional life backgrounds and events, per-profile learning-goal calculations, fictional NYC market indicators, fixture purchases, pending loan requests, local admin aggregates, and resumable onboarding. The post-audit frontend queue is complete (2026-12-03): business drafts stay untradable and uncharged (Task 13); onboarding uses the active canonical profile (14); the three approved goals are offered and persisted (15); onboarding appearance reaches Look Studio (16); practice-market purchases are balanced and atomic across buyer, shared seller ledger, history, and activity (17, hardened by an internal stock guard in `applyMarketSale`, `8643eb1`); the mobile drawer has keyboard/screen-reader and gesture access with focus return (18, focus fix `18aea98`); deterministic opportunities use fictional NYC context (19); reset failures are non-destructive (20); life events preview their signed Orb impact and projected wallet without clamping (21); Admin and manifest wording is accurate (22). Tasks 23–24 recorded release QA evidence at the current SHA and performed reference-audited cleanup. Task 9 remains blocked on owner policy decisions. Shared/cross-device state, secure identity mapping, server-side authorization, and live-market connections remain later-phase work.
The current tests cover the listed models, UI contracts, browser-local behavior, and static-build rules. Tasks 2–8, 10, and 11 added deterministic fictional life backgrounds and events, per-profile learning-goal calculations, fictional NYC market indicators, fixture purchases, pending loan requests, local admin aggregates, and resumable onboarding. The post-audit frontend queue Tasks 13–24 was completed (2026-12-03): business drafts stay untradable and uncharged (Task 13); onboarding uses the active canonical profile (14); the three approved goals are offered and persisted (15); onboarding appearance reaches Look Studio (16); practice-market purchases are balanced and atomic across buyer, shared seller ledger, history, and activity (17, hardened by an internal stock guard in `applyMarketSale`, `8643eb1`); the mobile drawer has keyboard/screen-reader and gesture access with focus return (18, focus fix `18aea98`); deterministic opportunities use fictional NYC context (19); reset failures are non-destructive (20); life events preview their signed Orb impact and projected wallet without clamping (21); Admin and manifest wording is accurate (22). Tasks 23–24 recorded release QA evidence at the current SHA and performed reference-audited cleanup. Task 25 adds guided optional setup without changing the local store schema or frontend-only boundary; see the dated evidence appended to `PROJECT_AUDIT.md` and `QA_CHECKLIST.md`. Task 9 remains blocked on owner policy decisions. Shared/cross-device state, secure identity mapping, server-side authorization, and live-market connections remain later-phase work.

## Technical and delivery constraints

- Frontend-only roadmap: do not add or connect a backend, database, hosted service, real account system, real-money movement, live market API, or remote submission in these tasks.
- Keep models small and explicit, with a clean persistence boundary that can later be replaced by a backend adapter. Preserve existing data where practical; add migrations only when required and test them.
- Do not restart or broadly rewrite `app.js` just for architectural neatness. Extract only the boundaries needed to deliver the next task safely.
- Keep the product on GitHub Pages; do not switch hosting. Keep the existing base path, UI direction, accessibility, mobile behavior, and Lucide icon family.
- Use a free/no-recurring-cost AI direction if AI is researched later, but no AI provider is approved and no AI is required for this frontend increment. Provide useful deterministic behavior without an API key.
- Every task should remain independently reviewable, buildable, and pushable, with focused tests. Broader checks run at sensible milestones; do not skip essential verification.
- Real-Chromium test files run sequentially through `npm test` because parallel browser processes can contend for DevTools targets on CI runners. This is test infrastructure only and does not change the product scope.
- Work on `main`, one task and one meaningful commit at a time. O1 is the sole writer in this phase. Do not have multiple agents edit/push the shared working tree concurrently. Revisit a coordinated multi-agent workflow only after the owner returns to that discussion.
- A push to `main` invokes the existing GitHub Pages workflow. Leave that workflow unchanged; do not manually dispatch it or treat it as part of the task. The owner handles live-site testing and any workflow follow-up.

## Open decisions — do not silently settle

1. Whether/how game time advances beyond the current manual one-month control, and which state is individual versus connected.
2. Code-based identity verification details; whether pseudonyms may later be changed; real identity and roster data handling under a secure backend.
3. Exact role permissions, approval categories, and thresholds for loans, business launches, high-value assets, and investment moves.
4. How individual histories connect to fictional market layers and what data is visible across those layers.
5. The coordinator's student analytics proposal (personal-only by default, no ranks; optional anonymous comparisons) requires owner approval before product decisions depend on it.
6. AI provider/architecture and a sustainable no-recurring-paid-API approach.
7. Exact content distributions and narrative examples for origin, family dynamics, starting financial class, and random events. Keep varied and respectful; escalate choices that change the approved product direction.
8. Backend stack, authentication, security/privacy model, and deployment architecture. These belong to a later, separately approved phase.

## Order-of-magnitude effort estimate

The earlier **40–85 focused-hour frontend estimate** predates completion of Tasks 1–12 and is superseded; do not use it as a remaining-work estimate. Re-estimate from the post-roadmap follow-up queue in `PROJECT_AUDIT.md` if useful. The earlier **40–80+ hour backend range** was only an order-of-magnitude placeholder. Backend, authentication, secure identity mapping, shared transactions, and server authorization remain a separate phase and must be estimated after the owner chooses the stack and policies.
