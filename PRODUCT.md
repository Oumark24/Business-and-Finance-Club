# MHS ORBS — Product Vision and Approved Decisions

**Authority:** This is the single authoritative product vision for the unified MHS ORBS application. `SCOPE.md` records the feature inventory and status; [`docs/product/decision-register.md`](docs/product/decision-register.md) records the detailed founder-approved decision register with code evidence.

## Identity and purpose

The permanent product name is **MHS ORBS**. Its central idea:

> Business is the art of money moving in and out.

MHS ORBS is a financial-learning environment for the school's Business & Finance Club. Members experience personal financial decisions, operate businesses, investigate economic activity, and understand how their decisions affect a shared simulated economy denominated in **Orbs**.

**NYC Economy** is the shared-economy simulation concept and the development history behind the application, not a separate application that members have to use. **MH ORBS** was the earlier browser-local predecessor. Both histories are consolidated into one MHS ORBS platform.

MHS ORBS is **not** a generic club administration dashboard, attendance tracker, gradebook, or club calendar. It is educational simulation only: no real-money activity, deposits, withdrawals, payments, brokerage trading, live market feed, or financial advice.

## Status vocabulary

Every important product or technical claim in this documentation uses one or more of these labels:

| Label | Meaning |
|---|---|
| **Approved** | A product decision has been made by the owner. |
| **Implemented** | Functionality exists in source code. |
| **Tested** | Automated or manual verification exists (state the scope: local unit, Miniflare, browser E2E, hosted CI). |
| **Deployed** | Running in a real environment (state which: development, staging, production). |
| **Pending** | Work, decision, or verification remains. |
| **Deprecated** | Intentionally retired; preserved only as history. |

A configured environment variable, a passing local test, or a build artifact is **not** proof of deployment, a live external service, or a finalized product rule.

## Approved product direction

### Navigation and experience

- **Approved:** One application, one member identity, five primary destinations: **Home**, **My Finances**, **Business**, **The Economy**, and **My Profile**.
- **Approved:** Additional role-gated and account areas include **Steward Room**, **Account management**, onboarding, and password management.
- **Approved:** **Research** supports evidence-based learning and is documented as a learning/research area, not automatically as a sixth primary destination. Local tests cover all five primary destinations plus Research.
- **Approved:** Home distinguishes available cash from net worth and shows recent financial change/activity without fabricating events.
- **Approved:** Phone-first responsive experience using the shared design foundations adapted from the original MH ORBS design system.

### The shared economy

- **Approved:** The economy continues progressing when members are offline; it is driven by a server-side scheduled clock, not an open browser tab.
- **Approved:** Economic progression is daily-variable, running at approximately **3.5 simulated days per real calendar day** (`DEFAULT_DAYS_PER_REAL_DAY = 3.5` in `src/sandbox/domain/economy-clock.js`).
- **Approved:** Structured learning reviews occur approximately every two weeks. These are review checkpoints, not clock resets or pauses.
- **Approved:** Currency is **Orbs**; **fractional Orbs** are allowed (for example `10.50 Orbs`). Authoritative calculations use exact integer hundredths, never floating-point arithmetic.
- **Approved:** The economy is shared within each school's isolated environment. Simulated residents and businesses persist across student assignments; a new resident assignment does not transfer wealth.
- **Approved:** Member assignments occur through approximately three assignments per school year, with persistent resident employment, housing, obligations, assets, liabilities, business interests, and history.

### Member finances

- **Approved:** Personal financial records are private; members cannot view other members' personal financial records.
- **Approved:** The ledger must remain traceable, with an immutable double-entry journal as the financial source of truth and derived balances reconciled to posted lines.
- **Approved:** Existing banking functionality should be reused rather than creating a competing ordinary banking system; a separate monetary-authority role handles Central Bank lending, interest-rate decisions, and audited money-supply changes.
- **Approved:** Savings, practice portfolios, and member transfers belong in My Finances. Features are documented as implemented only where they exist in code (see `SCOPE.md`).

### Business

- **Approved:** Businesses are discoverable by members within their own school economy, not as a global public directory.
- **Approved:** Business management is restricted to authorized owners and invited staff; ownership grants no club-wide administrative power.
- **Approved:** Business applications require leadership approval before an active business is created.
- **Approved:** Large or high-impact business closures require leadership oversight based on actual economic impact, not merely a size label. Obligations must be addressed and history preserved.
- **Approved:** Simulated demand (grounded in the funded economy) and actual member interactions support the shared economy. Competition is limited to price, quality, reputation, and operational efficiency.
- **Approved:** Business management stays appropriately scoped: predefined categories, owner-set prices, predefined investments, routine automated expenses, and simple employee/wage management.

### Learning flow

The intended review flow is:

1. Member investigates the evidence.
2. Member explains what they believe happened.
3. AI provides timely analysis and explanation.
4. Member chooses what they would try next.

- **Approved:** AI supports reflection and learning. It does **not** control the economy and does **not** independently modify financial records.
- **Approved:** End-of-life assessment considers learning, investigation, and decision-making in context, not wealth alone. Learning history carries forward; resident money and assets do not.

### School isolation and privacy

- **Approved:** Each school has its own isolated economy, membership, businesses, and data.
- **Approved:** Members cannot access other schools' private data.
- **Approved:** Personal financial records are not publicly exposed; detailed business transactions are restricted to authorized business personnel.
- **Approved:** Leadership permissions are separate from business-owner permissions (roles: `member`, `steward`, `teacher`, `admin`).
- **Approved:** School enrollment uses the invitation/code approach: account creation does not automatically grant school membership; a six- or seven-digit school access code selects and joins a school.
- **Approved:** Public registration is allowed and must include bot protection (a specific provider remains an open decision).

## Current implementation boundary (verified on `main`)

- **Implemented / Tested (local, Miniflare, and browser E2E):** five-destination shell plus Research and role-gated areas, account registration and email verification flow, HttpOnly cookie sessions, school join/selection by six-/seven-digit code, school-scoped tenants and academic periods, integer-hundredth fractional Orbs, immutable ledger and balance reconciliation, continuous 3.5× clock and idempotent scheduled processing, ledger-backed member transfers, savings goals/transfers/interest, practice portfolios, resident/business loans and monetary policy, business applications/operations/governance, persistent residents and learning records/reflections/assessments, notifications, cash requests, and classroom calendar imports. See [`docs/product/decision-register.md`](docs/product/decision-register.md) and [`SCOPE.md`](SCOPE.md) for exact evidence and scope.
- **Implemented with fallback:** reflection AI adapters exist in code, but with no external provider configured the active behavior is the labeled `verified-record-rules` rules fallback. No live external AI provider is configured or verified.
- **Pending (do not describe as complete):** final production identity/email policy and bot-protection provider; exact monetary-policy, loan, hardship, and closure-impact thresholds; an actual bundled NYC school calendar dataset (the import capability is implemented and the 2026–27 NYC Public Schools dataset is checked in at `data/nycps-2026-27-calendar.json`, but no hosted import has been verified); deployed staging and production Cloudflare resources, Cron execution, live Resend delivery, live Turnstile verification, and backups.
- **Deployed (verified):** GitHub Pages currently serves the **legacy browser-local MH ORBS** build from `main` (`.github/workflows/static.yml`). The unified MHS ORBS application has **no** deployed staging or production Worker/D1. A non-production development D1 (`nyc-economy-sandbox-dev`) and a pre-existing `mh-orbs-club` Worker (not verified as a unified MHS ORBS deployment) exist in the Cloudflare account; see [`docs/deployment/environments.md`](docs/deployment/environments.md).

## Design references

`DESIGN.md` and `DESIGN_RULEBOOK.md` are retained legacy MH Orbs design references. The unified MHS ORBS interface reuses the shared design token foundations (`src/styles/tokens.css`, Manrope/DM Sans, midnight-navy canvas, solid-first surfaces), but those documents are not product authority for MHS ORBS and their browser-local/MH Orbs statements do not describe the unified architecture.
