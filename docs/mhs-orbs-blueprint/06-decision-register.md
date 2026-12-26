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

- **VERIFIED:** Account registration no longer creates a school membership. Real session cookies support sign-in/sign-out, and authenticated join/select endpoints validate six-/seven-digit school codes and active memberships without accepting a client-supplied role.
- **VERIFIED:** Migration `0017_sandbox_school_tenants.sql` adds persistent `schools`, maps each existing `seasons` row to a school/economy root, adds school markers to memberships, and creates `academic_periods`. Academic periods can share an economy root without resetting its ledger or clock. Legacy migration subsets retain feature-detected compatibility.
- **VERIFIED:** `src/sandbox/server/authorization.js` and the API request gate derive membership and school context from database rows, reject cross-member reads, and reject a membership whose school marker disagrees with its economy.
- **VERIFIED:** Migration `0016_sandbox_fractional_orbs.sql` converts typed money columns to integer hundredths and rebuilds `balance_cache` from scaled journal lines. `src/sandbox/domain/money.js` parses decimal input without floating-point multiplication; the API converts once at the server boundary. Opaque JSON evidence uses explicit Orb-denominated paths, and canonical replay comparison normalizes exact decimal values.
- **VERIFIED:** The immutable journal, reversal entries, atomic posting, derived cache reconciliation, and idempotent scheduler are reused. New policies default to 3.5 simulated days per real day; explicit legacy fixed-duration policies remain supported.
- **VERIFIED:** Home and My Finances read server-backed accounts, ledger lines, available cash, and net worth. `POST /api/sandbox/finances/transfers` posts balanced member transfers with ownership, cash, validation, and idempotency checks. The Finances page exposes a real transfer form.
- **VERIFIED:** Business creation through the public API now creates a pending `venture_applications` row rather than an active venture. Database-backed leadership can approve or reject it; approval invokes the existing ledger-backed venture service, and pending/rejected applications create no owner or financial entries. The Business page exposes application and leadership review controls.
- **VERIFIED:** Migration `0019_sandbox_business_operations.sql` preserves existing sale/expense history while adding owner term history, employee/payroll evidence, append-only reputation events, predefined-investment purchases, and retryable shortfalls. Owner terms, hiring/wage changes, investments, market sales, payroll, routine expenses, reputation, and management authorization are connected to the immutable ledger and Business page. Public directory responses no longer expose private venture financials to unrelated members.
- **VERIFIED:** Migration `0020_sandbox_business_governance.sql` adds leadership-approved ownership transfers and impact-assessed closure records. Calendar-quarter reports are computed from immutable venture ledger lines: public members receive revenue, expenses, profit/loss, sales, and growth; private lines require owner/leadership authorization. Transfers are inert until approval and post sale proceeds through the ledger. Low-impact closure is voluntary; high-impact closure requires leadership review, and open obligations block closure without deleting history.
- **VERIFIED:** Migration `0021_sandbox_inventory_cost_basis.sql` preserves the recorded cost basis of inventory on hand. Terms changes affect future restocks rather than repricing existing stock; zero-basis goods sales fail closed, suspended employees produce retryable payroll shortfalls instead of wedging the clock, co-owners cannot receive employee wages, and member reputation gains are capped per member per day.
- **VERIFIED:** Migration `0022_sandbox_loans.sql` adds inert resident/business loan applications, leadership approval, immutable origination/payment events, derived outstanding principal, scheduled and additional/early payments, overdue/default tracking, and supply/audit records. Essential member and business expenses run before scheduled loan payments. Leadership can version monetary policy and post audited supply adjustments; the scheduler can apply bounded automatic rate/supply actions with deterministic replay. My Finances exposes applications, payments, review controls, and monetary status.
- **VERIFIED:** Migrations `0023_sandbox_residents_learning.sql` and `0024_sandbox_resident_engine.sql` add persistent detailed/background residents, member-scoped assignments, school-session calendar rows, immutable learning records/assessments, and resident-compatible retryable arrears. Residents have ledger-backed accounts but no login credentials or club memberships. Assignment replacement is atomic, previous residents and their history persist, and no resident-to-resident wealth transfer is implemented.
- **VERIFIED:** The resident scheduler reuses the existing daily wage/living/rent/tax event engine with deterministic resident/day keys. Detailed residents have recurring ledger activity; background residents have spending weights but no personal accounts. Assignment selection considers prior-path diversity, economic balance, and deterministic unpredictability, with a three-assignment cap per academic period (or calendar year without one). Learning reflections are visible only to their own member, including to leadership; assessment scores reflect reflections and assignments rather than wealth.
- **IMPLEMENTATION ASSUMPTION:** Initial loan terms use 30-day installments, 30/90/180/360-day terms, a 500-bps default APR, and configurable resident/business limits of 1,000/5,000 Orbs. Interest uses exact integer daily accrual with a 365-day year. Automatic policy initially evaluates at 30-day intervals with configurable thresholds and steps; these are assumptions, not finalized formulas. Refinancing and hardship-adjustment workflows remain implementation work.
- **VERIFIED:** Refinancing requests create inert replacement loans linked by `refinance_of_id`; leadership approval atomically issues the replacement, pays and destroys the old principal, records accrued interest, and marks the old loan `refinanced`. Migration `0025_sandbox_loan_adjustments.sql` preserves hardship requests and decisions. Small payment reductions, term extensions of at most 90 days, and pauses of at most seven days can be automatic; larger changes require leadership. Approved adjustments alter only future scheduling and never erase principal, interest, payments, or loan events.
- **VERIFIED:** Migrations `0026_sandbox_member_cash_requests.sql` and `0027_sandbox_notifications.sql` add inert member deposit/withdrawal requests and persistent record-based notifications. Leadership approval posts balanced simulated Central Bank issuance/destruction entries with engine and steward audit records; insufficient withdrawals fail without posting. Notifications synchronize from real loan events, business distress, cash-request decisions, and completed resident assignments, with idempotent scheduler synchronization and member-only read state. My Finances exposes cash requests and Home exposes the resulting attention items.
- **VERIFIED:** Migrations `0028_sandbox_savings.sql` and `0029_sandbox_portfolio.sql` add server-backed savings and personal practice portfolios. Savings transfers and goal earmarks use balanced ledger entries; goal accounts reject ordinary transfers with `goal_funds_protected`. Savings interest is an audited issuance event. Portfolio quotes, positions, and trades are persistent server records; buys and sells use server quotes, whole shares, exact integer arithmetic, fee-inclusive cost basis, proportional released basis, and balanced realized gain/loss entries. The My Finances page exposes both workflows through authenticated APIs.
- **IMPLEMENTATION ASSUMPTION:** Savings uses the reused MH ORBS planner and 2% APR function with a 30-simulated-day interest interval. Direct catch-up processes every missed interval in order with deterministic per-period keys. Portfolio practice trades charge 50 bps (0.50%) rounded to the nearest minor unit, capitalize buy fees into basis, and use floor proportional basis release on partial sales. Fractional seasons map the original integer-cent quotes directly to hundredth-Orb storage; legacy whole-Orb seasons use a rounded whole-Orb quote projection. These are configurable implementation assumptions, not finalized market or interest-rate product rules.
- **IMPLEMENTATION ASSUMPTION:** Resident starting cash is 100 Orbs allocated from the existing treasury when funds are available. The first detailed assignment provisions 30 lightweight background households with integer spending weights; every five weight units can offset one demand penalty, capped at three units and still bounded by recorded capacity. The initial calendar is a 180-weekday planning baseline, not an imported NYC holiday calendar. Reflection fallback is `verified-record-rules`; `AI_REFLECTION_HANDLER` is optional and is not evidence of a production external AI integration.
- **IMPLEMENTATION ASSUMPTION:** Hardship automation uses a maximum 25% scheduled-principal reduction, a 90-day term extension, and a seven-day pause; pauses are capped at 360 days. These thresholds are configurable implementation assumptions, not finalized product rules. Refinancing derives principal from posted old-loan payments and requires sufficient borrower cash for accrued interest; it does not accept a client-supplied payoff amount.
- **IMPLEMENTATION ASSUMPTION:** Simulated member deposits are capped at 1,000 Orbs per request pending a finalized monetary-authority limit. Cash requests always require leadership approval; they are not open member money creation. Notifications are projections of existing records only, and their read state is private to the member.
- **VERIFIED:** MH ORBS `main` remains a browser-local application with integer cents and mutable local balances. It is not used as a competing authoritative balance store in the unified application.

## Proposed technical approaches and assumptions

- **VERIFIED / IMPLEMENTATION CHOICE:** Each existing `seasons` row is retained as a persistent economy root, while `schools` is the durable tenant and `academic_periods` represents school years. This is a compatibility-preserving implementation choice, not a claim that resident academic-year workflows are complete.
- **VERIFIED / IMPLEMENTATION CHOICE:** Fractional storage uses **1 Orb = 100 integer minor units**. Decimal Orbs cross the HTTP boundary; authoritative services and ledger rows use storage units. Direct backend callers must declare whether input is `orbs` or `storage` when that distinction matters.
- **VERIFIED / IMPLEMENTATION CHOICE:** Opaque JSON evidence is Orb-denominated presentation history, not an authoritative balance source. Known money paths are converted explicitly; quantities, shares, counts, days, and identifiers are not guessed or rescaled.
- **IMPLEMENTATION ASSUMPTION:** Baseline demand is policy-enabled and uses the existing treasury cash as the shared background-customer pool; it never creates money or a synthetic member identity. The initial deterministic projection is 2 base daily capacity, 1–5 potential units from reputation, lower demand for cheaper competing offers and prices above three times unit cost, and server-owned predefined investments. These thresholds are configurable implementation assumptions, not finalized product rules. Legacy policies remain demand-disabled until explicitly enabled.
- **IMPLEMENTATION ASSUMPTION:** Quarterly reports use UTC calendar quarters. Initial closure-impact review triggers are 1,000 Orbs of recorded revenue, 5 active employees, 100 units sold, or 25% revenue market share; they are configurable assumptions, not finalized product thresholds. Closure does not force a liquidation or erase accounts; open shortfalls, arrears, and active loans must be resolved first.
- **PROPOSED:** Move remaining browser-side financial aggregation, including daily totals and entry amounts, to server responses where practical so fractional arithmetic is not duplicated in Svelte pages.
- **PROPOSED:** Keep Turnstile as a configurable candidate. No bot-protection provider is selected by this document.

## Open decisions and blockers

- **OPEN:** Exact loan rate formulas, inflation and money-supply thresholds, borrowing limits, hardship thresholds, and final monetary-authority branding.
- **OPEN:** Exact business-closure and hardship impact thresholds; final school/resident mapping and deployment details.
- **OPEN:** Production email provider and final bot-protection provider.
- **OPEN:** Precise fractional-Orb rounding/precision rules beyond the requirement to support decimals safely.
- **BLOCKED:** Production Worker/D1/Cron/email behavior remains unverified without deployment access and authorization. The fractional and tenant migrations have only been run in in-memory SQLite tests; no production D1 migration has been applied.
- **OPEN:** The actual NYC school-holiday/break calendar import and a production external AI reflection provider remain unresolved. The current weekday calendar and rules-based reflection fallback are explicit implementation assumptions, not claims of those integrations. Savings and practice-portfolio workflows are implemented and focused-tested; hosted full-suite and production verification remain separate.

## Implementation status

- **VERIFIED:** Five-destination shell, account-only registration, real sessions, school join/selection, persistent school/economy/academic-period separation, fractional integer-hundredth storage, continuous 3.5× clock, and ledger-backed member transfers are present with focused tests. Server-backed savings goals/transfers/interest and persistent practice-portfolio quotes/trades are also present with focused tests.
- **NOT YET IMPLEMENTED:** The actual NYC calendar import, a production external AI provider, and production verification. Core demand, reputation, employee/payroll, routine-expense, predefined-investment, quarterly-report, ownership-transfer, impact-based-closure, resident/business loan origination, repayment, refinancing, hardship adjustment, monetary-policy, leadership-approved simulated cash requests, record-based notifications, resident assignment/continuity, recurring resident ledger activity, member-private learning reflection, learning-assessment, savings, and practice-portfolio workflows are implemented with focused tests; hosted full-suite verification is tracked separately.
