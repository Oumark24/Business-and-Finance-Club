# MHS ORBS — Feature Inventory and Status

**Authority:** [`PRODUCT.md`](PRODUCT.md) defines product identity and approved decisions. This document records what exists in the unified application on `main`, using the status vocabulary defined in `PRODUCT.md`. [`docs/product/decision-register.md`](docs/product/decision-register.md) provides detailed code and migration evidence.

Status labels are deliberately conservative: **Approved** is a decision, **Implemented** means code exists, **Tested** names the verification scope, **Deployed** names a real environment, and **Pending** means work or verification remains.

## Navigation and routes

The five approved primary destinations are implemented in `src/sandbox/App.svelte`:

| Destination | Hash route | Status |
|---|---|---|
| Home | `#/overview` | Approved · Implemented · Tested (unit, Miniflare, Chromium E2E) · Not deployed |
| My Finances | `#/finances` | Approved · Implemented · Tested (unit, Miniflare, Chromium E2E) · Not deployed |
| Business | `#/market` | Approved · Implemented · Tested (unit, Miniflare, Chromium E2E) · Not deployed |
| The Economy | `#/economy` | Approved · Implemented · Tested (unit, Miniflare, Chromium E2E) · Not deployed |
| My Profile | `#/profile` | Approved · Implemented · Tested (unit, Miniflare, Chromium E2E) · Not deployed |

Additional areas:

| Area | Hash route | Status |
|---|---|---|
| Research (case notes, snapshots) | `#/research` | Approved (learning support, not a sixth primary destination) · Implemented · Tested |
| Steward Room | `#/steward` | Approved · Implemented (role-gated to `steward`/`teacher`) · Tested |
| Account management | `#/admin` | Approved · Implemented (role-gated to `admin`) · Tested |
| Onboarding (three stages) | `#/onboarding` | Approved · Implemented · Tested (gate blocks direct URL bypass) |
| Auth pages (`login`, `register`, `verify-email`, `forgot-password`, `reset-password`) | `#/<name>` | Implemented · Tested (local/workerd; live provider pending) |
| Change password | `#/change-password` | Implemented · Tested |

Mobile bottom navigation contains the five primary destinations. The desktop/mobile drawer groups Economy destinations, the role-gated Club area, and Account links.

## Feature inventory

| Area | What exists in code | Status |
|---|---|---|
| Accounts and sessions | Public registration (`member` role only), PBKDF2-SHA256 passwords, email verification, recovery, HttpOnly `sb_session` D1-backed sessions, password change, admin role/suspension/recovery/audit | Approved · Implemented · Tested (unit and local `workerd`/Miniflare D1). **Pending:** real email delivery (Resend), live Turnstile, deployed Worker CPU validation |
| School access and isolation | Six-/seven-digit access codes, school join/selection, persistent `schools` and `academic_periods`, school markers on memberships and economy roots, cross-school denial | Approved · Implemented · Tested (API, Miniflare, browser E2E). **Pending:** hosted multi-school deployment verification |
| Roles and permissions | `member`, `steward`, `teacher`, `admin`; matching-member private reads; aggregate-only steward views; business-owner/staff authorization separate from leadership; suspension enforced server-side | Approved · Implemented · Tested (API and browser authorization E2E). **Pending:** owner decisions on steward visibility and sensitive-action approval matrix |
| Ledger and money | Immutable double-entry journal with SQLite triggers, idempotent atomic posting, reversal and repair services, derived `balance_cache` reconciliation, exact integer hundredths (1 Orb = 100 minor units) | Approved · Implemented · Tested (unit, migration, Miniflare). **Pending:** hosted D1/production verification |
| Economy clock | Server-side `scheduled` handler, versioned policies, 3.5 simulated days per real day, deterministic daily event keys, bounded catch-up (`SANDBOX_MAX_CATCH_UP_DAYS`, default 30), retryable claims, supply reconciliation | Approved · Implemented · Tested (local scheduler/Miniflare). **Pending:** deployed hourly Cron trigger; no live Cron has run |
| Personal finances | Available cash and net worth projections, ledger and statements, balanced member transfers, savings goals/transfers/interest, server-quoted practice portfolios with trades, Central Bank loan applications/payments/refinancing/hardship adjustment, simulated cash requests, notifications | Approved · Implemented · Tested (unit, API, browser savings transfer E2E). **Pending:** finalized rate/interest/hardship thresholds; hosted verification |
| Residents and assignments | Persistent detailed residents and aggregate background households, member-scoped assignments with three-assignment cap, recurring ledger activity, school-session calendar, member-private learning reflections and assessments | Approved · Implemented · Tested (unit, migration, scheduled). **Pending:** hosted calendar import and production season configuration |
| Business system | Application + leadership review/approval, school-scoped discovery, owner/staff management, sales/COGS/restock/expenses/employees/payroll/reputation/predefined investments, ownership transfers, impact-assessed closure, quarterly reports, business loans, funded simulated demand and background labor allocation | Approved · Implemented · Tested (unit, API, browser authorization E2E). **Pending:** final closure/hardship impact thresholds and hosted verification |
| Research and learning | Case notes with immutable cited data snapshots, comments, reflections, rules-based `verified-record-rules` reflection fallback and optional HTTP AI adapters (no financial mutations) | Approved · Implemented · Tested (unit/API). **Pending:** production external AI provider and credentials |
| Stewardship | Read-only aggregate Economy Pulse, business reports, policy history, audit log, school join-code rotation, leadership review queues | Approved · Implemented · Tested. **Pending:** owner approval matrix for high-impact/sensitive operations |
| Calendar data | Leadership-only audited calendar import API and checked-in `data/nycps-2026-27-calendar.json` with `--validate-only` script | Approved (import capability) · Implemented · Tested (unit/API). **Pending:** hosted import and season confirmation |

## Explicit boundaries

- **Not a club administration dashboard:** no attendance tracker, gradebook, or generic club calendar.
- **Not a real financial service:** no real money, payments, bank/brokerage connectivity, live market data, or financial advice.
- **Not publicly deployed as MHS ORBS:** staging and production Cloudflare resources do not exist yet; automated builds and tests do not prove deployment.
- **Sensitive operations remain fail-closed** where no owner approval matrix exists; policy/supply mutation HTTP routes and public reversal/repair routes are not enabled for general use.

## Legacy MH ORBS scope (Deprecated as public product)

The browser-local MH ORBS application (`index.html`, `src/main.js`, `app.js`, `vite.config.js`, `dist/`) is **Deprecated** as the intended public application and **Deployed** on GitHub Pages only as the interim legacy site. Its routes (`overview`, `cash-flow`, `savings`, `investing`, `business`, `activity`, `profile`, `look-studio`, `admin`), five-stage local onboarding, 14 Look Studio presets, local roster, and local-only storage are documented in [`docs/history/README.md`](docs/history/README.md) and the archived legacy QA checklist. Do not use those routes or behaviors to describe unified MHS ORBS.
