# MHS ORBS — D1 Database, Ledger, and Migrations

**Status:** Implemented and tested on local SQLite/Miniflare; verified remote
state is limited to the non-production development D1. No staging or
production D1 database exists. See
[`docs/deployment/environments.md`](../deployment/environments.md).

## Database engine and money representation

- Cloudflare D1 (SQLite semantics). PostgreSQL-only constructs, RLS, and
  PostgreSQL extensions are not used.
- Authoritative money uses **integer hundredths of an Orb**
  (1 Orb = 100 minor units; `seasons.money_scale = 100`), introduced by
  `0016_sandbox_fractional_orbs.sql`. No `REAL` money columns or floating-point
  money arithmetic are used in authoritative posting. `src/sandbox/domain/money.js`
  parses decimal input without floating-point multiplication, and the API
  converts decimal Orbs to storage units once at the server boundary.
- Opaque JSON evidence columns remain Orb-denominated presentation history,
  not an authoritative balance source; known money paths are converted
  explicitly. Tables without the `money_scale` column are legacy scale-1
  schemas handled with a compatibility fallback.

## Table groups (verified in `migrations/`)

| Group | Representative tables |
|---|---|
| Identity and sessions | `members`, `sessions`, `email_verifications`, `email_verification_locks`, `password_resets`, `auth_rate_limits`, `registration_keys`, `admin_audit_events` |
| Tenants and time | `schools`, `seasons`, `academic_periods`, `policy_versions`, `simulation_clock`, `engine_runs`, `engine_events`, `engine_snapshots`, `calendar_days`, `calendar_imports` |
| Accounting | `accounts`, `journal_entries`, `journal_lines`, `journal_entry_metadata`, `journal_request_payloads`, `balance_cache`, `balance_reconciliation_results`, `balance_repair_audit`, `arrears` |
| Membership and learning | `memberships`, `member_paths`, `onboarding_progress`, `residents`, `resident_assignments`, `learning_reflections`, `learning_assessments` |
| Business | `ventures`, `venture_applications`, `venture_owners`, `venture_sales`, `venture_restocks`, `venture_expenses`, `equity_contributions`, `distributions`, `employees`, `ownership_grants`, `ownership_grant_consents`, `reputation_events`, `investments` |
| Finance | `loans`, `loan_applications`, `loan_events`, `savings_goals`, `savings_transfers`, `portfolio_positions`, `portfolio_trades`, `cash_requests`, `notifications` |
| Research and stewardship | `case_notes`, `note_references`, `comments`, `steward_actions`, `approvals`, `background_households`, `background_wages` |

(Exact columns are defined by the SQL files in `migrations/`; this table is a
grouping guide, not a complete schema listing.)

## Immutable ledger and integrity

- `src/sandbox/server/ledger-service.js` posts balanced entries atomically via
  the D1-shaped db port's `batch` primitive; SQLite triggers prevent editing or
  deleting posted `journal_entries` and `journal_lines`.
- Each line belongs to one account, has exactly one debit or credit side, and
  total debits equal total credits. Balances and statements are derived from
  posted lines; `balance_cache` is a reconcilable projection rebuilt by
  authorized repair (`repairBalanceCache`), never edited directly by browsers.
- Canonical idempotency (`0012_sandbox_ledger_corrections.sql`): exact request
  replay returns the original result; changed financially meaningful fields
  return `409 idempotency_conflict`; legacy rows without canonical evidence
  fail closed on ambiguous replay.
- Corrections use authorized reversal entries followed by replacement entries.
  Public reversal and repair HTTP routes are not enabled.
- Supply identity is preserved and checked: ending Orbs in circulation =
  opening Orbs + audited issuance − explicit destruction.

## Migration chain

41 forward-only SQL files are checked in: `0001`–`0032` and `0040`–`0048`.
Representative milestones:

| Migration | Purpose |
|---|---|
| `0001`–`0004` | Core ledger/accounts, economy clock, ventures, research/stewardship |
| `0005`–`0007` | Identity, atomic verification/reset redemption, verification resend lock |
| `0008`–`0013` | Engine reliability, financial integrity, onboarding, audit integrity, ledger corrections, ownership consent |
| `0014`–`0017` | Schools, session schools, fractional Orbs, school tenants |
| `0018`–`0022` | Venture applications, business operations, governance, inventory cost basis, loans |
| `0023`–`0027` | Residents and learning, resident engine, loan adjustments, cash requests, notifications |
| `0028`–`0030` | Savings, practice portfolios, calendar imports |
| `0031`–`0032` | Resident financial/actor bindings |
| `0040`–`0048` | Calendar provenance, registration idempotency, loan affordability, background households/academic periods/labor allocation, resident assignment periods, closure customer metrics, funded demand upgrade |

**Verification boundary:** all migrations are applied in order by local
fresh-database and upgraded-database tests. The verified remote development
D1 (`nyc-economy-sandbox-dev`, `db10f037-4ee4-4c5d-ab01-18fea657e3a5`) has
45 tables and 13 applied migrations recorded in `d1_migrations`
(`0001`–`0013`); `cf d1 migrations list` reports the remaining 28
(`0014`–`0032`, `0040`–`0048`) as pending. Do not treat that development
database as migrated for staging or production. No staging or production
migration has been performed or verified.

Local-only migration helper (PR #4): `npm run dev:migrate:local` applies
unapplied `migrations/*.sql` files to the single local Miniflare SQLite file
under `.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/` and records them in
`d1_migrations`. It never touches remote D1. See
[`docs/development/local-setup.md`](../development/local-setup.md).
