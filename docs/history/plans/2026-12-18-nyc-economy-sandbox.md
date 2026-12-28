# NYC Economy Sandbox Implementation Plan

> **Historical record (archived).** Original Startover-era task plan, preserved
> for history only. It is **not** the current plan or technical authority for
> unified MHS ORBS. See [`../../README.md`](../../README.md) and
> [`../../development/local-setup.md`](../../development/local-setup.md).

**For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox ( - [ ] ) syntax for tracking.

**Goal:** Add a phone-first, shared fictional NYC economy sandbox with a traceable double-entry Orb ledger, statements, ventures, research notes, and a server-run economy clock, while preserving the current MH Orbs app.

**Architecture:** Keep the existing root Svelte/Vite app and its GitHub Pages build unchanged. Add the companion as a separate `/sandbox/` entry in the same repository, with its own Svelte surface, Cloudflare Worker API boundary, D1 schema/migrations, and a separate Cloudflare build output. Use synthetic identities only in local development/tests; keep production identity and sensitive live operations fail-closed until the owner resolves the stated decisions and approves external setup.

**Tech Stack:** Vite 8, Svelte 5, JavaScript ES modules, npm/package-lock, Node `^22.12.0 || >=24`, Cloudflare Workers + D1 with SQLite semantics, current Cloudflare CLI `cf` for Cloudflare project operations (do not add Wrangler as a second CLI), and Node's built-in test runner.

**Spec:** `NYC_Economy_Sandbox_Blueprint.md` (product and architecture authority). `nyc_economy_unified_blueprint.txt` is historical background only where consistent with the updated blueprint.

## Global Constraints

- Work only on the remote branch named exactly `Startover`, based on the freshly fetched `origin/main`; do not modify main or the dirty checkout at `/home/home/Business-and-Finance-Club`.
- The supplied public main snapshot is `7b261ee03b430cfc99313f6f2d5273e05f7ee2f2`; re-fetch and record the actual remote base before branching. If the remote has advanced, use its current tip and report the difference.
- Preserve the current root app, existing page IDs, browser-local data contracts, accessibility behavior, GitHub Pages base `/Business-and-Finance-Club/`, and its `dist/` artifact contract.
- Keep the current stack: Vite + Svelte + JavaScript ES modules + npm/package-lock. Do not migrate to Next.js, Supabase, or Firebase. Use `cf`; do not introduce a separate Wrangler CLI workflow.
- Follow current repo conventions: tests are `tests/*.test.mjs` using `node:test`; there is no lint or typecheck script. Existing verification scripts are `npm test`, `npm run build`, `npm run check:artifact`, `npm run verify:build`, and `npm run preview`.
- Store all money as safe integer Orbs. The immutable balanced journal is the source of truth; no browser code writes balances or journal lines.
- Use D1/SQLite semantics, unique idempotency keys, and verified D1-supported atomic posting. Do not assume PostgreSQL/RLS/transaction behavior.
- No real members, real emails, production identity provider, Cloudflare resources, production secrets, paid usage, or deployment until specifically approved. Do not put credentials, user data, or secrets in source, browser assets, or logs.
- Keep these owner decisions open: school-email versus any invited email; whether stewards can view individual member finances; and which sensitive operations require teacher/two-person approval. Use synthetic local test identities; keep matching-member privacy enforced, steward views aggregate-only, and sensitive live actions disabled. Continue independent implementation work without treating these decisions as blockers.
- Do not add loans, a stock exchange, complex supply chains, automatic bankruptcy, real-money activity, live market data, or unapproved automatic spending. If baseline demand is built, it must use a capped, explicitly pre-funded City Market account and remain off by default.

## Review Focus

- **Absent identity / production misconfiguration:** every non-local API request fails closed; no client-supplied identity header grants production access. Pin this with a Worker authorization test.
- **Cross-member or steward access to private finances:** a member reads only their own records; stewards see aggregate data only until policy is approved. Pin this with cross-owner API tests.
- **Concurrent/duplicate D1 posting:** two requests with the same idempotency key cannot create duplicate or partially posted journal entries. Pin this with a D1-runtime integration test using the currently supported local runtime.
- **Timezone and daylight-saving boundaries:** UTC storage and America/New_York display/day-boundary logic remain deterministic across DST transitions. Pin this with clock tests for both DST changes.
- **Malformed or hostile user input:** invalid integer amounts, oversized names/aliases, malformed date ranges, and HTML/script-like note text are rejected or safely rendered without mutation or XSS. Pin these cases in the ledger and UI/API tests.

## File Structure

Keep the current application entry (`index.html`, `src/main.js`, `src/App.svelte`) and `vite.config.js` as the GitHub Pages build. Add an isolated companion entry and source tree:

- `sandbox/index.html` — separate HTML entry for the companion.
- `src/sandbox/main.js`, `src/sandbox/App.svelte`, and `src/sandbox/styles.css` — sandbox mount, shell, and page-level styles; reuse shared design tokens where practical without changing root-app appearance.
- `src/sandbox/pages/` — `OverviewPage.svelte`, `FinancesPage.svelte`, `MarketPage.svelte`, `EconomyPage.svelte`, `ResearchPage.svelte`, and role-gated `StewardRoomPage.svelte`.
- `src/sandbox/components/` — focused navigation, transaction detail/review, and reusable statement/empty/loading/error components.
- `src/sandbox/domain/` — pure integer-money, ledger, statement, venture, and clock logic.
- `src/sandbox/server/` — Worker request identity, authorization, API handlers, D1 repositories, and scheduled processing.
- `src/sandbox/worker.js` — Worker module entry (fetch and scheduled handler), only if the verified Cloudflare Vite integration expects this entry shape.
- `migrations/0001_sandbox_core.sql` and `migrations/0002_sandbox_economy.sql` — D1 schema and constraints.
- `vite.cloudflare.config.js` — isolated Cloudflare build configuration, after confirming the supported integration works with Vite 8; keep the current `vite.config.js` and Pages build separate.
- `tests/sandbox-*.test.mjs` — domain, API, migration/runtime, route, and UI behavior tests. Add each test to the existing Node test runner glob; do not add a second test framework.
- Update `package.json` and `package-lock.json` only for the verified minimal Cloudflare build integration and named scripts. Keep existing script names/behavior intact.
- Update `README.md`, `PRODUCT.md`, `SCOPE.md`, `QA_CHECKLIST.md`, and `blocker.md` only where the branch's new companion app requires an accurate description. Do not erase existing operating constraints or replace historic QA results with unverified claims. Create `BLOCKERS.md` only if an actual unresolved implementation blocker needs a durable tracker; otherwise report blockers in milestone/final reports.

Before the first code change, map each item above to actual repo files and note any necessary path adjustment in the Startover branch's implementation notes. Do not reorganize unrelated existing files.

## Task 1: Isolated sandbox entry and build boundary

**Files:**
- Create: `sandbox/index.html`
- Create: `src/sandbox/main.js`
- Create: `src/sandbox/App.svelte`
- Create: `src/sandbox/pages/OverviewPage.svelte`
- Create: `src/sandbox/styles.css`
- Create: `vite.cloudflare.config.js`
- Create: `tests/sandbox-entry.test.mjs`
- Modify: `package.json`, `package-lock.json`, `scripts/check-build-artifact.mjs`, and `tests/build-artifact.test.mjs` only as required to assert both separate build contracts.

**Interfaces:**
- Sandbox entry mounts only the sandbox app at `/sandbox/`; the existing root entry remains MH Orbs.
- Cloudflare build emits to a directory separate from the Pages `dist/` build, uses `/` as its deployment base, and includes both the current root entry and the sandbox entry if the Worker serves both.
- The root Pages build continues to use `/Business-and-Finance-Club/` and its current exact output expectations.

**Step 1:** Add failing entry/build boundary tests. In `tests/sandbox-entry.test.mjs`, assert that the sandbox HTML points to the sandbox entry, the root HTML still points to `src/main.js`, and the Cloudflare build configuration does not alter the Pages base or output directory. Extend artifact tests to assert the existing Pages artifact remains valid and independently identify the sandbox artifact.

**Step 2:** Run `node --test tests/sandbox-entry.test.mjs tests/build-artifact.test.mjs` and confirm the new sandbox assertions fail for missing entry/config.

**Step 3:** Verify the official Cloudflare Vite integration's current Vite 8 support and required configuration. Add only the minimal dependency/configuration in `vite.cloudflare.config.js`; keep `vite.config.js` and its Pages behavior intact. If Vite 8 is unsupported or the required workflow would add an unapproved CLI, report the exact evidence and continue unrelated pure-domain work without changing the app stack.

**Step 4:** Add the sandbox HTML, Svelte mount, minimal page shell, mobile-first navigation landmarks, and distinct visual identity. Keep the root app behavior untouched. Add a local-only synthetic identity selector placeholder only when it is guarded by the development runtime; production must not receive a usable identity bypass.

**Step 5:** Add a dedicated Cloudflare build script and output directory without changing `npm run build`. Run `node --test tests/sandbox-entry.test.mjs tests/build-artifact.test.mjs`, `npm run verify:build`, and the new Cloudflare build command; expected: both build contracts pass independently.

**Step 6:** Commit as `feat(sandbox): add isolated app entry and Cloudflare build`.

## Task 2: D1 schema and immutable integer-Orb ledger

**Files:**
- Create: `migrations/0001_sandbox_core.sql`
- Create: `src/sandbox/domain/money.js`
- Create: `src/sandbox/domain/ledger.js`
- Create: `src/sandbox/server/ledger-service.js`
- Create: `tests/sandbox-ledger.test.mjs`
- Create: `tests/sandbox-d1-ledger.test.mjs`

**Interfaces:**
- `assertOrbAmount(value, { allowZero = true } = {})` returns a safe integer or throws RangeError.
- `validateJournalEntry(entry)` returns a normalized entry with safe integer line amounts, exactly one positive debit/credit side per line, and total debits equal to total credits; otherwise throws.
- `createReversalEntry(original, { id, idempotencyKey, occurredAt })` returns a new entry with debit and credit sides swapped; it never mutates the original.
- `postJournalEntry(db, entry)` atomically inserts the immutable journal entry/lines and idempotency key, or returns an explicit duplicate result without changing balances.

**Step 1:** Write failing tests named `rejects fractional negative and unsafe Orb amounts`, `requires one side per line and an exactly balanced journal`, `creates a reversal without mutating its original`, `rejects updates and deletes to posted records`, and `duplicate idempotency key does not post twice`. Assert valid entries reconcile and invalid/duplicate requests leave all tables unchanged.

**Step 2:** Run `node --test tests/sandbox-ledger.test.mjs tests/sandbox-d1-ledger.test.mjs`; confirm failures identify the missing domain and schema behavior.

**Step 3:** Implement `assertOrbAmount`, `validateJournalEntry`, and `createReversalEntry` in `src/sandbox/domain/`. Use safe-integer checks before sums/products and keep all amounts in whole Orbs.

**Step 4:** Add D1 tables for seasons, members/memberships, policies, accounts, journal entries, journal lines, idempotency, and derived balance cache. Add foreign keys, integer/nonnegative checks, one-sided line checks, unique idempotency, account/season/date indexes, and triggers preventing edits/deletes to posted entries/lines. Keep balancing validation in the posting service because a SQLite row-level CHECK cannot validate a multi-row journal.

**Step 5:** Confirm current D1 batch/transaction semantics in official docs and the supported local runtime, then implement `postJournalEntry(db, entry)` using the atomic supported primitive. Run the targeted tests and verify a failed insertion rolls back every line and the idempotency record.

**Step 6:** Commit as `feat(sandbox): add D1 ledger and balanced postings`.

## Task 3: Worker identity boundary, authorization, and private API

**Files:**
- Create: `src/sandbox/server/identity.js`
- Create: `src/sandbox/server/authorization.js`
- Create: `src/sandbox/server/api.js`
- Create or modify: `src/sandbox/worker.js`
- Create: `tests/sandbox-api.test.mjs`
- Modify: `vite.cloudflare.config.js` only to connect the Worker entry to the verified plugin.

**Interfaces:**
- `resolveActor(request, env)` returns a verified actor or null; synthetic identities are available only in local/test runtime and cannot be enabled by request headers in production.
- `canReadOwner(actor, owner)` permits a member to read only their own private owner records. Steward reads return aggregate-only projections until the owner decides otherwise.
- `handleSandboxApi(request, env, ctx)` routes `/api/sandbox/*`; unknown routes return 404, missing/invalid identity returns 401/403, and disabled production identity/sensitive operations fail closed.

**Step 1:** Write failing tests named `production rejects missing or client-forged identity`, `local synthetic member can read only matching member finances`, `stewards receive aggregate projections only`, `non-steward cannot call steward endpoints`, and `sensitive live operations remain disabled`. Assert a forged `x-user-id` cannot produce an authenticated actor in production and that unauthorized reads disclose no balances or journal details.

**Step 2:** Run `node --test tests/sandbox-api.test.mjs`; confirm the expected auth/privacy failures.

**Step 3:** Implement `resolveActor`, `canReadOwner`, and the API router. Keep identity provider choice uncommitted; do not provision Access, accounts, or real identities. Add safe JSON parsing, bounded inputs, explicit error codes, and request-origin-safe response handling.

**Step 4:** Wire read/post endpoints through repository services, never direct browser-to-D1 writes. Verify role, ownership, season state, input bounds, and current policy immediately beside each operation. Sensitive season reset/close, treasury policy actions, and approval-dependent operations return a disabled response until approved.

**Step 5:** Run `node --test tests/sandbox-api.test.mjs tests/sandbox-ledger.test.mjs tests/sandbox-d1-ledger.test.mjs`; expected: all auth, privacy, and ledger tests pass.

**Step 6:** Commit as `feat(sandbox): enforce Worker identity and ownership checks`.

## Task 4: Versioned policies and scheduled economy clock

**Files:**
- Create: `migrations/0002_sandbox_economy.sql`
- Create: `src/sandbox/domain/economy-clock.js`
- Create: `src/sandbox/domain/economic-events.js`
- Create: `src/sandbox/server/scheduled.js`
- Create: `tests/sandbox-economy-clock.test.mjs`
- Modify: `src/sandbox/worker.js` to delegate its scheduled event to the tested handler.

**Interfaces:**
- `dueSimulationDays({ nowUtc, lastCompletedAt, dayLengthHours })` returns ordered UTC period descriptors without skipping periods.
- `createDailyEvents({ season, policyVersion, day, members })` returns deterministic events with keys derived from season/day/rule/entity.
- `runScheduledTick({ db, nowUtc })` locks the policy for each day, posts each event idempotently in order, and records the run/snapshot result.

**Step 1:** Write failing tests named `catches up fourteen missed days exactly once`, `replaying the same day produces no duplicate event`, `policy changes apply only after the current day boundary`, `keeps issuance destruction and circulation identity reconciled`, `uses UTC storage across New York DST transitions`, and `shortfalls create visible arrears instead of negative balances`. Assert 14 unique day keys, stable replay counts, and ending = opening + issuance - destruction.

**Step 2:** Run `node --test tests/sandbox-economy-clock.test.mjs`; confirm failures for missing clock/event logic.

**Step 3:** Implement deterministic period calculation and policy version locking. Use UTC timestamps, display dates in America/New_York, and default to one simulated day per 24 real hours.

**Step 4:** Implement hourly scheduled processing in the Worker, with wage/contract income, member-authorized commerce, operating costs, living costs, rent, taxes, and explicit interest only when a source/term exists. Do not enable baseline City Market demand by default.

**Step 5:** Use unique deterministic event keys and the ledger posting service for every financial movement. Store engine runs/snapshots and shortfall/arrears states; never create unexplained Orbs or silently debit member discretionary cash.

**Step 6:** Run `node --test tests/sandbox-economy-clock.test.mjs tests/sandbox-api.test.mjs tests/sandbox-d1-ledger.test.mjs`; expected: catch-up, replay, policy, DST, and supply tests pass.

**Step 7:** Commit as `feat(sandbox): add idempotent scheduled economy clock`.

## Task 5: Onboarding, overview, ledger, and financial statements

**Files:**
- Create: `src/sandbox/features/onboarding/OnboardingFlow.svelte`
- Create: `src/sandbox/features/finances/StatementTabs.svelte`
- Create: `src/sandbox/features/finances/TransactionDetail.svelte`
- Create: `src/sandbox/domain/statements.js`
- Create: `src/sandbox/pages/FinancesPage.svelte`
- Modify: `src/sandbox/App.svelte` and `src/sandbox/pages/OverviewPage.svelte`
- Create: `tests/sandbox-onboarding.test.mjs`
- Create: `tests/sandbox-statements.test.mjs`

**Interfaces:**
- `buildStatements({ journalLines, ownerAccountIds, period })` returns income-statement, cash-flow, and balance-sheet totals derived only from posted lines.
- Required onboarding stages are alias/path preview, recorded starting-Orb allocation/explanation, and guided simulated-day review; normal sandbox navigation remains locked until all three are complete.
- The overview's Economy Pulse distinguishes currency supply from period transaction volume; personal statements stay private.

**Step 1:** Write failing tests named `income statement distinguishes revenue expenses and net income`, `cash flow uses actual receipts and payments`, `balance sheet reconciles assets liabilities and equity`, `investment is not revenue and debt is not income`, `statement period filters posted journal lines`, and `navigation remains locked until three onboarding stages complete`. Assert every displayed total matches the fixture journal lines and onboarding cannot be bypassed by direct URL selection.

**Step 2:** Run `node --test tests/sandbox-onboarding.test.mjs tests/sandbox-statements.test.mjs`; confirm the missing behavior fails.

**Step 3:** Implement `buildStatements` as a pure projection over journal lines; add cross-checks for cached balances versus ledger-derived balances.

**Step 4:** Implement the three-stage onboarding and an overview with available cash, today's visible inflows/outflows, Economy Pulse, recent transactions, and active ventures. Keep account/path names and amounts in season configuration rather than hard-coding launch policy.

**Step 5:** Implement the personal ledger, statement tabs, period selector, and transaction detail fields: amount, sender, recipient, category, timestamp, related venture, reason/rule, and journal lines. Include labelled empty/loading/error states and signed amounts plus text/icons, not color alone.

**Step 6:** Run `node --test tests/sandbox-onboarding.test.mjs tests/sandbox-statements.test.mjs tests/sandbox-api.test.mjs`; expected: all totals trace to posted lines, privacy holds, and onboarding gates navigation.

**Step 7:** Commit as `feat(sandbox): add onboarding and ledger-backed statements`.

## Task 6: Ventures, sales, equity, and distributions

**Files:**
- Create: `migrations/0003_sandbox_ventures.sql`
- Create: `src/sandbox/domain/ventures.js`
- Create: `src/sandbox/server/venture-service.js`
- Create: `src/sandbox/pages/MarketPage.svelte`
- Create: `src/sandbox/components/TransactionReview.svelte`
- Create: `tests/sandbox-ventures.test.mjs`

**Interfaces:**
- `validateVenture(input)` returns a bounded, normalized venture model with name, sector, borough, offer, price, unit cost, operating costs, status, and ownership.
- `recordSale({ actor, ventureId, quantity, idempotencyKey })` posts both payer and recipient sides through the ledger.
- `recordEquityContribution({ actor, ventureId, amount, ownershipShare, idempotencyKey })` records investor asset and venture contributed capital, never revenue.
- `recordDistribution({ actor, ventureId, amount, idempotencyKey })` rejects amounts above eligible available cash and distributes by recorded ownership share.

**Step 1:** Write failing tests named `venture sale posts payer and venture entries`, `equity contribution is not revenue`, `distribution is pro rata and cannot exceed available cash`, `invalid ownership shares or negative values are rejected`, and `duplicate sale key cannot charge either side twice`. Assert matching ledger totals and no partial postings.

**Step 2:** Run `node --test tests/sandbox-ventures.test.mjs`; confirm failures for missing venture behavior.

**Step 3:** Add D1 venture, ownership, product/service, sales, and distribution tables with constraints and indexes; do not add loans, exchange orders, or complex inventory chains.

**Step 4:** Implement validation and service functions using the ledger posting contract. Validate membership/ownership, available cash, policy version, and idempotency at the Worker boundary.

**Step 5:** Build the venture directory, venture detail/create flow, ownership/capital view, and explicit review screen before sales/investments/distributions. Clearly label revenue, margin, profit, and cash as distinct measures.

**Step 6:** Run `node --test tests/sandbox-ventures.test.mjs tests/sandbox-ledger.test.mjs tests/sandbox-api.test.mjs`; expected: both parties reconcile and invalid/duplicate/over-cash requests leave the ledger unchanged.

**Step 7:** Commit as `feat(sandbox): add transparent venture market flows`.

## Task 7: Research snapshots and restricted stewardship

**Files:**
- Create: `migrations/0004_sandbox_research_stewardship.sql`
- Create: `src/sandbox/domain/research.js`
- Create: `src/sandbox/server/research-service.js`
- Create: `src/sandbox/pages/EconomyPage.svelte`
- Create: `src/sandbox/pages/ResearchPage.svelte`
- Create: `src/sandbox/pages/StewardRoomPage.svelte`
- Create: `tests/sandbox-research.test.mjs`
- Create: `tests/sandbox-stewardship.test.mjs`

**Interfaces:**
- `saveCaseNote({ authorId, template, period, references, body })` stores the selected data snapshot at save time; later ledger changes do not alter it.
- Steward views return aggregate Economy Pulse data only; individual member financial records are hidden until the owner approves a different policy.
- Every high-impact operation remains disabled until its approval requirements are decided; tests must verify fail-closed behavior, not guess an approval matrix.

**Step 1:** Write failing tests named `case note retains its referenced snapshot after later postings`, `case-note references are limited to the author and club scope`, `steward aggregate excludes member-level balances`, `sensitive actions stay disabled without an approved matrix`, and `hostile note text is rendered as text`. Assert snapshot data is immutable and no private records are present in steward response payloads.

**Step 2:** Run `node --test tests/sandbox-research.test.mjs tests/sandbox-stewardship.test.mjs`; confirm expected failures.

**Step 3:** Add D1 case-note, reference snapshot, audit, and stewardship metadata tables. Store immutable period snapshots rather than live-only references.

**Step 4:** Implement note templates (Company Analysis, Investment Thesis, Economic Commentary, Financial Review), cited venture/statement/transaction/indicator snapshots, and club-scoped comments only where ownership and role checks are explicit.

**Step 5:** Build aggregate Economy views and a role-restricted Steward Room that is not in member navigation. Keep roster, policy, distribution, reset, and access operations read-only or disabled where policy is unresolved; do not infer teacher/two-person approval rules.

**Step 6:** Add dark/light toggle only, accessible labels, tabular numerals, visible focus, reduced-motion handling, semantic statuses, and responsive states using existing tokens where appropriate.

**Step 7:** Run `node --test tests/sandbox-research.test.mjs tests/sandbox-stewardship.test.mjs tests/sandbox-api.test.mjs`; expected: snapshots remain historically accurate, steward responses are aggregate-only, and disabled actions cannot mutate state.

**Step 8:** Commit as `feat(sandbox): add research snapshots and restricted stewardship`.

## Task 8: Branch-wide integration, QA, and handoff

**Files:**
- Modify: `README.md`, `PRODUCT.md`, `SCOPE.md`, `QA_CHECKLIST.md`, and `blocker.md` as needed to accurately describe the companion and its current boundaries.
- Modify: `tests/` only for verified integration regressions.

**Step 1:** Run `npm test`; expected: all existing and new Node test suites pass.

**Step 2:** Run `npm run verify:build`; expected: original GitHub Pages root app builds and passes its exact artifact check.

**Step 3:** Run the separate Cloudflare sandbox build and its artifact/runtime checks; expected: `/sandbox/` entry and Worker/API assets are emitted in the intended output, with no browser-exposed secrets or usable production identity bypass.

**Step 4:** Run `git diff --check`; expected: no whitespace errors. Review `git status` and `git diff` to confirm only planned files changed and no environment secrets, local user data, or generated credential files are staged.

**Step 5:** Use the repo's supported preview workflow to inspect the root app and `/sandbox/` at 320–375px, 390–430px, tablet, and desktop sizes. Check keyboard navigation, labels/live regions, dark/light, empty/loading/error/permission states, onboarding gate, transaction review/details, role restriction, and no horizontal page overflow. Record commands/results, not unsupported claims about physical devices or real assistive technology.

**Step 6:** Run ledger/supply reconciliation fixtures and verify that all seeded synthetic identities and balances are test-only; production requests remain fail-closed until the identity choice is approved.

**Step 7:** Update QA evidence and list each remaining blocker with evidence, impact, needed decision/authorization, and work that continued around it. Do not create Cloudflare accounts/resources, publish a production Worker, invite students, or configure live identity.

**Step 8:** Commit, push normally to remote `Startover`, and report exact remote base SHA, branch/commit SHA, completed features, tests/build/browser checks with results, unresolved blockers/owner decisions, and any live Cloudflare setup still awaiting approval. Never merge or push to `main`.
