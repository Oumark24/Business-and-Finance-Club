# MHS ORBS decision register

Baseline inspected: `Startover` commit `856c4957aa896d02e6ddd82d0925f3a62deaaf4d`. MH ORBS baseline: `main` commit `7b261ee03b430cfc99313f6f2d5273e05f7ee2f2`.

## Labels

- **CONFIRMED** — founder-approved product direction.
- **VERIFIED** — directly observed in current source, schema, configuration, or tests.
- **PROPOSED** — technical recommendation or implementation assumption; not approved product behavior.
- **OPEN** — product decision or specification still required.
- **BLOCKED** — cannot be resolved safely without more information or access.

## Approved product decisions

### Identity, schools, membership, and privacy

- **C-22 — CONFIRMED:** Public account registration is allowed and must include bot protection. Cloudflare Turnstile is a candidate provider, not a selected provider.
- **C-23 — CONFIRMED:** Account creation does not automatically grant school-economy membership. A user joins a school with its unique six- or seven-digit access code.
- **C-24 — CONFIRMED:** The architecture must support multiple schools, each with an isolated economy, membership, businesses, and data.
- **C-25 — CONFIRMED:** Members cannot view other members' personal financial records.
- **C-26 — CONFIRMED:** Detailed business transactions and internal financial records are restricted to authorized business personnel.
- **C-27 — CONFIRMED:** Business profiles are discoverable by members within their own school economy, not as a global public directory.
- **C-28 — CONFIRMED:** All members can see quarterly business performance reports within their school economy, including revenue, expenses, profit/loss, sales, and growth.
- **C-29 — CONFIRMED:** Leadership can see economy-wide business performance for its own school. Quarterly performance reporting remains distinct from private transaction-level records.

### Unified experience and learning

- **CONFIRMED:** One application named **MHS ORBS**, with one member identity and the main destinations Home, My Finances, Business, The Economy, and My Profile.
- **CONFIRMED:** Home distinguishes available cash from net worth and shows recent financial change/activity without fabricating events.
- **CONFIRMED:** The learning model is hybrid: member investigation, member reflection, then bounded AI analysis of verified records. AI cannot operate the economy or make financial decisions.
- **CONFIRMED:** End-of-life assessment considers learning, investigation, and decision-making in context, not wealth alone. Learning history carries forward; resident money and assets do not.

### Money and financial authority

- **C-30 — CONFIRMED:** The currency is Orbs and fractional Orbs are supported, for example `10.50 Orbs`. Authoritative calculations must use exact decimal handling or integer subunits, never imprecise floating point.
- **C-31 — CONFIRMED:** One financial source of truth is required. Reuse the immutable double-entry ledger where appropriate; cached balances are projections, corrections are traceable, and the frontend cannot directly manipulate authoritative balances.
- **C-32 — CONFIRMED:** Everyday banking remains member-facing. A separate monetary-authority responsibility handles Central Bank lending, interest-rate decisions, and money-supply changes without creating a competing ordinary banking system.

### Continuous economy and residents

- **C-33 — CONFIRMED:** The economy runs continuously at **3.5 simulated days per real calendar day**, including weekends, holidays, and school breaks. Offline members do not stop it. Processing must be idempotent and must not create duplicate financial events.
- **C-34 — CONFIRMED:** Approximately biweekly club meetings are review checkpoints, not clock resets or pauses.
- **C-35 — CONFIRMED:** Members experience assigned residents through approximately three assignments per school year. The planning baseline is approximately 60 NYC school-session days per assignment and 180 per school year; these are not simulated-day durations.
- **C-36 — CONFIRMED:** Residents continue living after a student assignment ends. Their employment, housing, obligations, assets, liabilities, business interests, and history persist. A new assignment does not transfer wealth.
- **C-37 — CONFIRMED:** Resident selection uses hybrid learning diversity, economic balance, and unpredictability. The population model combines detailed residents with a background population that affects actual economic behavior.

### Loans and monetary policy

- **C-38 — CONFIRMED:** Only the Central Bank/monetary authority provides loans. Resident and business loan categories are separate; there are no direct member-to-member loans.
- **C-39 — CONFIRMED:** Loan rates respond dynamically to economic conditions. Fixed and variable rates, selectable repayment periods, qualification, multiple qualifying active loans, early repayment without penalty, additional principal payments, and refinancing through the same loan functionality are approved. No credit-scoring system is approved.
- **C-40 — CONFIRMED:** Scheduled payments are automatic, with essential living expenses processed first. If funds are insufficient, the unpaid amount is recorded and overdue rules apply; a loan payment must not sacrifice essential expenses.
- **C-41 — CONFIRMED:** Overdue handling is graduated: interest continues under original terms, no additional late charges are added, obligations remain recorded, borrowing may become restricted after default, and default appears in financial history. Debt is not erased.
- **C-42 — CONFIRMED:** Borrowers can request repayment adjustments. Small adjustments may use predefined rules; larger economically material adjustments go to authorized leadership. Exact thresholds remain open.
- **C-43 — CONFIRMED:** Monetary policy follows predefined, transparent, safeguarded rules. Rate and money-supply changes must be permanently recorded and explained through existing economic reporting where practical.

### Business system

- **C-44 — CONFIRMED:** Members apply to start businesses; authorized club leadership approves ownership. Businesses use predefined categories with customization, and a member initially owns at most one business. Ownership grants no club-wide administrative power.
- **C-45 — CONFIRMED:** Business profiles support discovery within the school economy. Owners and authorized staff have private management access; owners can invite staff with limited business-specific permissions.
- **C-46 — CONFIRMED:** Businesses use hybrid demand: simulated customers purchase automatically and actual members can also purchase. Simulated demand must be grounded in the economic world.
- **C-47 — CONFIRMED:** Owners set prices. Customer behavior may reflect affordability, competition, demand, and preferences; the system does not arbitrarily dictate all prices.
- **C-48 — CONFIRMED:** Owners can add, remove, and change offerings within their approved category. Major category changes require leadership approval.
- **C-49 — CONFIRMED:** Businesses can hire members through a simple employee-and-wage system and process routine recurring expenses automatically while owners manage important variable spending.
- **C-50 — CONFIRMED:** Competition is limited to price, quality, reputation, and operational efficiency. Reputation changes automatically from customer satisfaction, quality, reliability, and complaints; owners cannot arbitrarily edit a reputation score.
- **C-51 — CONFIRMED:** Routine supplies may be processed automatically, owners make important inventory decisions, and inventory costs affect profitability. Existing inventory functionality should be reused.
- **C-52 — CONFIRMED:** Growth uses predefined investments with clear costs and expected benefits, not an unlimited custom upgrade editor.
- **C-53 — CONFIRMED:** Businesses can experience losses and recovery opportunities. They may use funds, apply for qualifying loans, reduce spending, or face overdue consequences; the system must not automatically create debt.
- **C-54 — CONFIRMED:** Ownership transfers require leadership approval and preserve financial history and obligations.
- **C-55 — CONFIRMED:** Voluntary closure approval depends on actual economic impact, not merely category or a small/large label. Impact considers revenue/financial scale, employees, customers, market share, and wider effects. Exact thresholds remain open. Obligations must be addressed, history preserved, and the business marked closed rather than erased.

## Verified current implementation

- **VERIFIED:** `Startover` uses `seasons` as the only tenant/economy key. Accounts, journal entries, memberships, policies, onboarding, and ventures are season-scoped. There is no school entity or school-code column in migrations `0001`–`0013`.
- **VERIFIED:** `src/sandbox/server/authorization.js` resolves a season from `SANDBOX_SEASON_ID` or the most recently created active season. A member can have multiple membership rows. The new API can select a season with `x-sandbox-school-code`, but session-based selection and shell UI are not yet implemented.
- **VERIFIED:** `src/sandbox/server/auth-service.js` currently creates a member, an active membership in the resolved season, and an email-verification token in one registration batch. Login currently requires membership in the resolved season. This does not yet satisfy C-23.
- **VERIFIED:** Migration `0014_sandbox_schools.sql` adds unique numeric six-/seven-digit `seasons.access_code` values. `src/sandbox/server/school-service.js` implements authenticated, duplicate-safe `POST /api/sandbox/auth/join-school`; the API rechecks active membership after every school selection. No client-supplied role is accepted.
- **VERIFIED:** `src/sandbox/domain/money.js` requires safe integer whole Orbs. The integer schema and exact balance/reconciliation invariants are in `migrations/0001`–`0013`, `src/sandbox/domain/ledger.js`, and `src/sandbox/server/ledger-service.js`.
- **VERIFIED:** The immutable journal, reversal entries, atomic posting, derived `balance_cache`, and idempotent seasonal scheduler already exist. `src/sandbox/server/scheduled.js` claims each season/day and uses deterministic event keys; catch-up defaults to 30 days.
- **VERIFIED:** The current economy policy defaults to `dayLengthHours = 24`; the approved 3.5x speed is not yet the active default.
- **VERIFIED:** The sandbox has server-backed Home/Overview, My Finances, Market/Business, and Economy pages. The working tree now adds a My Profile route/page and aligns visible navigation labels; this is a UI integration slice, not completion of the financial or school systems.
- **VERIFIED:** MH ORBS `main` remains a browser-local application with integer cents, mutable local balances, and no server ledger. It must not become a competing authoritative balance store in the unified application.

## Proposed technical approaches and assumptions

- **VERIFIED:** The implementation reuses each `seasons` row as one school economy and adds a unique six-/seven-digit access code. The join endpoint requires an authenticated actor and validates the code server-side before inserting a membership; it does not accept a client-supplied role.
- **PROPOSED:** Add session-based school selection and a school selector in the shell for members with multiple memberships. The header-based API selection is implemented, but every request must still resolve only a season in which that member has an active membership; environment-based season pinning must not bypass membership checks.
- **PROPOSED:** Use integer minor units with a fixed scale (for example 1 Orb = 1000 minor units) for fractional Orbs. A history-preserving rescaling migration must be designed and tested before any existing financial rows are changed. Do not use SQLite `REAL` for authoritative money.
- **PROPOSED:** Move browser-side financial aggregation such as daily totals and entry amounts to server responses where practical, so fractional arithmetic is not duplicated in Svelte pages.
- **PROPOSED:** Keep Turnstile as a configurable candidate. No bot-protection provider is selected by this document.

## Open decisions and blockers

- **OPEN:** Exact loan rate formulas, inflation and money-supply thresholds, borrowing limits, hardship thresholds, and final monetary-authority branding.
- **OPEN:** Exact business-closure and hardship impact thresholds; final school/resident mapping and deployment details.
- **OPEN:** Production email provider and final bot-protection provider.
- **OPEN:** Precise fractional-Orb rounding/precision rules beyond the requirement to support decimals safely.
- **BLOCKED:** A safe fractional-Orb database migration cannot be considered complete without an inventory of existing financial rows and a history-preserving migration/reconciliation strategy. No production D1 data or deployment access was inspected.
- **BLOCKED:** Production Worker/D1/Cron/email behavior remains unverified without deployment access and authorization.
- **OPEN:** The remaining business demand, reputation, loan, resident-rotation, AI-reporting, notification, and offline-catch-up workflows require implementation and targeted verification; documentation alone does not mark them complete.

## Implementation status

- **VERIFIED:** Five-destination shell labels, a new session-owned My Profile page, the school-code migration, and the membership-checked join/selection API are present in the local integration worktree.
- **NOT YET IMPLEMENTED:** Registration/membership separation, session-based multi-school selection and its shell UI, fractional-Orb storage, 3.5x clock activation, and the remaining financial/economic workflows.
