# MHS ORBS — Application Architecture

**Authority:** This document describes the actual implementation on unified
`main` (`d83a318`). Every claim below is grounded in checked-in source,
configuration, or migrations. For approved product direction see
[`PRODUCT.md`](../../PRODUCT.md); for feature status see
[`SCOPE.md`](../../SCOPE.md).

## Two builds in one repository

| | Unified MHS ORBS (permanent application) | Legacy MH ORBS (preserved / interim Pages site) |
|---|---|---|
| Purpose | Shared Cloudflare/D1 financial-learning economy | Original browser-local simulation |
| HTML entry | `sandbox/index.html` | `index.html` |
| Frontend mount | `src/sandbox/main.js` → `src/sandbox/App.svelte` | `src/main.js` → `src/App.svelte`, with `app.js` |
| Worker entry | `src/sandbox/worker.js` | none |
| API | `/api/sandbox/*` handled by `src/sandbox/server/api.js` | none (browser-local only) |
| Build config | `vite.cloudflare.config.js`, `cloudflare.config.ts` | `vite.config.js` |
| Output | `dist-cloudflare/` and plugin-managed `.cloudflare/output/` | `dist/` (GitHub Pages base `/Business-and-Finance-Club/`) |
| Data | Cloudflare D1, forward-only SQL in `migrations/` | Browser-local storage |

The `/sandbox/` HTML path and `/api/sandbox/*` namespace are retained internal
identifiers from the original companion project; they do not denote a separate
product. The legacy build is **Deprecated** as the intended public application
and is still **Deployed** to GitHub Pages by `.github/workflows/static.yml`.

## Frontend structure

- `sandbox/index.html` mounts `src/sandbox/main.js`; `src/sandbox/App.svelte`
  owns the shell, route resolution (`src/sandbox/domain/onboarding.js`),
  navigation, and session loading.
- Pages: `OverviewPage.svelte`, `FinancesPage.svelte`, `MarketPage.svelte`
  (Business), `EconomyPage.svelte`, `ProfilePage.svelte`, `ResearchPage.svelte`,
  role-gated `StewardRoomPage.svelte`, and `pages/auth/*`.
- Features/onboarding: `src/sandbox/features/onboarding/OnboardingFlow.svelte`
  implements the three required stages; `src/sandbox/api-client.js` wraps
  `fetch` and adds the dev-only synthetic identity header only in local
  development.
- The UI reuses shared design foundations from `src/styles/tokens.css`
  (Manrope/DM Sans, midnight-navy canvas, solid-first surfaces).

Navigation (verified in `src/sandbox/App.svelte`): the five primary
destinations are Home (`#/overview`), My Finances (`#/finances`), Business
(`#/market`), The Economy (`#/economy`), My Profile (`#/profile`). The mobile
bottom bar shows those five. The drawer additionally exposes Research,
role-gated Steward Room (`steward`/`teacher`), and Account links (onboarding,
change password, `admin` account management).

## Worker and API organization

`src/sandbox/worker.js` exports `fetch` and `scheduled`:

- `fetch`: unauthenticated `GET /api/sandbox/health` checks that `journal_entries`,
  `sessions`, and `seasons` exist and that deployed configuration is complete
  (`200 {status:"ok",database:"connected",ledger:"available"}` or non-sensitive
  `503`). Other `/api/sandbox/*` requests adapt the raw D1 binding once via
  `createD1Db` and delegate to `handleSandboxApi`. Non-API paths return 404;
  static assets are served by the Cloudflare assets binding when deployed.
- `scheduled`: delegates to `runScheduledTick` with
  `SANDBOX_MAX_CATCH_UP_DAYS` (default 30), logs only bounded error labels, and
  rethrows failures through `waitUntil`.

`src/sandbox/server/api.js` is the single API router. It delegates to
domain/service modules in `src/sandbox/server/` (for example `auth-service.js`,
`school-service.js`, `ledger-service.js`, `banking-service.js`,
`savings-service.js`, `portfolio-service.js`, `loan-service.js`,
`monetary-service.js`, `business-service.js`, `business-operations-service.js`,
`business-governance-service.js`, `resident-service.js`, `research-service.js`,
`notification-service.js`, `calendar-service.js`, `scheduled.js`). Pure
domain logic lives in `src/sandbox/domain/` (`money.js`, `ledger.js`,
`economy-clock.js`, `economic-events.js`, `statements.js`, `schools.js`,
`onboarding.js`, and others).

API groups: `/api/sandbox/auth/*` (registration, verification, login, logout,
recovery, password change, `me`, school join/select), `/api/sandbox/onboarding*`,
`/api/sandbox/me`, `/api/sandbox/finances/*`, `/api/sandbox/loans/*`,
`/api/sandbox/ventures/*`, `/api/sandbox/residents/*`,
`/api/sandbox/research/notes`, `/api/sandbox/economy/*`,
`/api/sandbox/calendar`, `/api/sandbox/notifications`, `/api/sandbox/admin/*`,
and `/api/sandbox/steward/*`.

## Authentication and sessions

- `src/sandbox/server/identity.js` resolves the actor: verified HttpOnly
  `sb_session` cookie first (D1-backed `sessions`, storing only SHA-256 token
  hashes); synthetic `x-sandbox-test-user` identities only under
  `SANDBOX_RUNTIME=test` or `development` + `SANDBOX_ALLOW_SYNTHETIC=true`, never
  in deployed runtimes.
- `src/sandbox/server/passwords.js` uses PBKDF2-SHA256 via Web Crypto
  (default 100000 iterations). `email.js`, `tokens.js`, `sessions.js`,
  `rate-limit.js`, `request-security.js`, and `admin-service.js` provide email
  delivery adapters, single-use token redemption, rate limiting, CSRF/origin
  checks, and admin account management.
- School enrollment: registration creates an account with `member` role only;
  six-/seven-digit codes in `school-service.js` select the school economy and
  create/select an active membership.

See [`docs/security/authentication.md`](../security/authentication.md) for
configuration and privacy details.

## School isolation and permission model

- `schools` is the durable tenant (`0017_sandbox_school_tenants.sql`); each
  existing `seasons` row is retained as a persistent economy root;
  `academic_periods` represents school years sharing an economy root without
  resetting its ledger or clock.
- `src/sandbox/server/authorization.js` derives role, status, and school
  context from database rows, rejects cross-school or cross-member private
  reads, and enforces role gates: `steward` + `teacher` for Steward Room,
  `admin` for account management, owner/staff checks per venture for business
  management.
- Personal financial records and learning reflections are member-private;
  stewards receive aggregate views and quarterly business performance reports,
  not private transaction-level records.

## D1 database, ledger, and migrations

See [`docs/database/schema-and-migrations.md`](../database/schema-and-migrations.md)
for the full table groups, money scale, ledger invariants, and migration chain.

Summary: SQLite/D1 semantics, 41 forward-only migration SQL files
(`0001`–`0032`, `0040`–`0048`), immutable double-entry `journal_entries` and
`journal_lines` protected by triggers, derived `balance_cache` reconciled from
lines, atomic posting with idempotency keys, authorized reversal/repair
services, and exact integer-hundredth minor units for fractional Orbs
(1 Orb = 100 minor units).

## Economy engine and background jobs

- `src/sandbox/domain/economy-clock.js` defines `DEFAULT_DAYS_PER_REAL_DAY = 3.5`
  (3.5 simulated days per real calendar day) using exact rational period math;
  legacy explicit `dayLengthHours` policies remain supported.
- `src/sandbox/server/scheduled.js` processes each active season in order:
  claims each due simulated day in D1, locks the policy version, posts
  deterministic event keys idempotently, runs business day processing, loan
  day processing, monetary policy, resident assignments, savings interest,
  portfolio market day, notifications, reconciliation, and a monotonic clock
  update. Failed claims are retryable; stale claims (15 minutes) can be
  reclaimed. Offline members do not stop progression.
- `cloudflare.config.ts` declares an hourly Cron trigger (`0 * * * *`) in
  development, staging, and production config objects. **No deployed Cron has
  been verified.** Local scheduler tests call `runScheduledTick` with explicit
  timestamps and local `/cdn-cgi/local/scheduled` follows the local clock.

## Business systems

Business applications create pending `venture_applications` rows requiring
leadership approval before an active venture exists. Business operations
(sales/COGS, restocking, inventory cost basis, operating expenses, employees
and payroll, owner terms, predefined investments, reputation events,
retryable shortfalls), governance (ownership transfers, impact-assessed
closure, quarterly public reports), business loans, funded baseline/background
demand, and background household labor allocation are implemented as
ledger-backed services. Public directory responses do not expose private
venture financials; private reports require owner/leadership authorization.

## AI integration and fallback

`src/sandbox/server/ai-reflection-service.js` sends only verified summary facts
and the member's explanation to an optional configured provider
(`AI_REFLECTION_PROVIDER`: `openai-compatible`/`openai`, `responses`, or
`generic`). With no provider/credentials (or on provider failure), it returns
a clearly labeled `verified-record-rules` fallback. `AI_REFLECTION_HANDLER` is
a test/custom Worker binding, not a production provider. The reflection
service only writes learning records and never executes financial operations.
No live external AI provider is configured or verified.

## Environment configuration and build/deployment

`cloudflare.config.ts` defines three modes selected by build mode:

| Mode | Resource selection | Identity/provider behavior |
|---|---|---|
| `development` | Dedicated development account/D1 (`nyc-economy-sandbox-dev`) | Synthetic identities only with explicit local opt-in |
| `staging` | `SANDBOX_STAGING_*` variables, no dev/production fallback | No synthetic identities; mandatory Turnstile; Resend adapter |
| `production` | `SANDBOX_PRODUCTION_*` variables, no dev fallback | No synthetic identities; mandatory Turnstile; Resend adapter |

`src/sandbox/server/environment.js` fails closed in deployed runtimes when
required bindings/secrets are missing and reports only missing variable names.

`vite.cloudflare.config.js` uses `@cloudflare/vite-plugin` (2.2.0) with a
string rollup input `sandbox/index.html`, `base: '/'`, `publicDir: false`, and
`outDir: 'dist-cloudflare'`. The Worker entrypoint is supplied via
`cloudflare.config.ts`. `scripts/check-build-artifact.mjs --sandbox` validates
the unified artifact; `npm run verify:build` validates only the legacy Pages
`dist/`. No build command deploys or migrates a remote resource. See
[`docs/deployment/environments.md`](../deployment/environments.md) for actual
deployment status.
