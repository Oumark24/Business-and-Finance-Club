# MHS ORBS — local development setup

Status: **local and non-production development only**, based on the unified
`main` application (`d83a318`). This guide covers the dedicated Cloudflare
development resources, the staging/production configuration contract in
`cloudflare.config.ts`, and the local Worker. It does not authorize a staging
or production deployment, a remote migration, a DNS change, real email
delivery, or real member data.

For environment strategy and verified Cloudflare account state, see
[`docs/deployment/environments.md`](../deployment/environments.md). For
verification commands and CI, see
[`docs/development/testing.md`](testing.md).

## Current verification boundary

The checked-in application has hosted unit/build checks and isolated
Miniflare/Chromium browser verification. Resource identifiers below are
configuration, not proof that a remote database was migrated or a Worker was
deployed. This work does not perform remote migrations or deployments
automatically. No production or staging deployment, live Cron execution, live
Cloudflare Turnstile verification, live Resend delivery, or live external AI
provider response has been verified. Confirm the actual state with the
Cloudflare CLI before using a shared development resource; never use these
commands against production without separate reviewed authorization.

## Resources and safety boundaries

| Item | Value |
|---|---|
| Cloudflare account | Thecodeglobe2@gmail.com's Account |
| Account ID | `f25150f3dcbb3d8d5507672e8f0694e1` |
| Development D1 | `nyc-economy-sandbox-dev` |
| Development D1 ID | `db10f037-4ee4-4c5d-ab01-18fea657e3a5` |
| Worker name in `cloudflare.config.ts` | `nyc-economy-sandbox-dev` |
| D1 binding | `DB` |
| Development season | `season-dev-1` |
| Scheduled trigger in the development config | hourly, `0 * * * *` |

The pre-existing Worker `mh-orbs-club` (deployed 2026-12-14) is not verified as
a unified MHS ORBS deployment and was not changed by this documentation. No `nyc-economy-sandbox-dev` Worker
is currently deployed. The legacy browser-local GitHub Pages application
(`index.html`, `dist/`) remains a separate build published by
`.github/workflows/static.yml`; original branches are preserved as
`legacy-main` and `legacy-startover` / `Startover`.

`cloudflare.config.ts` contains non-secret development, staging, and production
configuration. Staging uses `SANDBOX_STAGING_*` resource variables and does not
fall back to development or production resources. Do not put OAuth tokens, API
keys, passwords, or other secrets in that file, in source control, or in chat.
`.dev.vars*` and generated `.cloudflare/` state are ignored by git.

## Prerequisites

- Node.js 22 or newer and npm.
- The Cloudflare CLI `cf` (not a second Wrangler workflow), authenticated to
  the account above.
- Dependencies installed with `npm ci`.

Set the account explicitly for D1 commands:

```sh
export CLOUDFLARE_ACCOUNT_ID=f25150f3dcbb3d8d5507672e8f0694e1
```

## Staging and production contract

`cloudflare.config.ts` has three intentional modes:

| Mode | Resource selection | Identity/provider behavior |
|---|---|---|
| `development` | Existing dedicated development account/D1 | Synthetic identities only with explicit local opt-in |
| `staging` | `SANDBOX_STAGING_ACCOUNT_ID`, `SANDBOX_STAGING_DATABASE_ID`, and related staging variables | No synthetic identities; mandatory Turnstile; Resend adapter |
| `production` | `SANDBOX_PRODUCTION_*` variables; no development fallback | No synthetic identities; mandatory Turnstile; Resend adapter |

Staging requires its own `SANDBOX_STAGING_APP_BASE_URL` (HTTPS),
`SANDBOX_STAGING_EMAIL_FROM`, and `SANDBOX_STAGING_TURNSTILE_SITE_KEY`, plus
secret bindings for `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, and optionally
`AI_REFLECTION_API_KEY`. Optional reflection settings use the corresponding
`SANDBOX_STAGING_AI_REFLECTION_*` variables. Production uses the existing
`SANDBOX_PRODUCTION_*` and common provider variables. The Worker health endpoint
returns `environment_not_ready` with only missing variable names when a deployed
runtime lacks required authentication/email configuration; it never returns
secret values.

No staging or production deployment is performed by this repository guide.
Select a mode only with the Cloudflare CLI's supported deployment workflow after
reviewing `cf deploy --help`, and obtain separate authorization before deploying
or applying migrations.

## Mode 1: local Worker + remote development D1 (default)

This is the mode used for the shared development economy in this checkout.
The browser and Worker run locally, while API reads and writes use the
dedicated remote development D1. It is not a multi-device deployment.

```sh
cd /path/to/Business-and-Finance-Club
npm ci

# Example only for an explicitly authorized development D1. Inspect first;
# do not run this against production or an unapproved shared database.
cf d1 migrations list db10f037-4ee4-4c5d-ab01-18fea657e3a5
cf d1 migrations apply db10f037-4ee4-4c5d-ab01-18fea657e3a5 --dir ./migrations
cf d1 migrations list db10f037-4ee4-4c5d-ab01-18fea657e3a5

# Initialize the season and the three synthetic development identities.
# This preserves existing rows and never writes balances directly.
node scripts/sandbox-dev-bootstrap.mjs

# Start the Worker-backed Vite development server.
./node_modules/.bin/vite --config vite.cloudflare.config.js --host 127.0.0.1 --port 5173
```

Open <http://127.0.0.1:5173/sandbox/>. Use the **Test identity (local only)**
selector, then complete all three onboarding stages. The server records the
starting allocation and day review; refreshing the page reloads those saved
stages from D1.

## Mode 2: local-only persistent D1

Use this mode when remote D1 access is unavailable or when an isolated local
experiment is needed. It uses Miniflare persistence under
`.cloudflare/state/v3/`; that directory is ignored by git and is separate from
the remote development D1.

Stop any server using that local state first. Then:

```sh
cd /path/to/Business-and-Finance-Club
export CLOUDFLARE_ACCOUNT_ID=f25150f3dcbb3d8d5507672e8f0694e1

# First start the server once to initialize .cloudflare/state/v3/ local D1 state,
# then stop it and apply migrations locally:
SANDBOX_REMOTE_D1=false ./node_modules/.bin/vite \
  --config vite.cloudflare.config.js --host 127.0.0.1 --port 5174

cf d1 migrations apply db10f037-4ee4-4c5d-ab01-18fea657e3a5 --local --dir ./migrations
# Or use the local migration helper from PR #4 for an isolated local preview DB:
npm run dev:migrate:local

node scripts/sandbox-dev-bootstrap.mjs --local

SANDBOX_REMOTE_D1=false ./node_modules/.bin/vite \
  --config vite.cloudflare.config.js --host 127.0.0.1 --port 5174
```

`npm run dev:migrate:local` (`scripts/sandbox-migrate-local.mjs`) applies
unapplied files from `migrations/` directly to the single local Miniflare
SQLite file under `.cloudflare/state/v3/d1/miniflare-D1DatabaseObject/` and
records them in `d1_migrations`. It requires that local state to exist and
fails if zero or multiple local database files are present. It never touches
remote D1.

Open <http://127.0.0.1:5174/sandbox/>. The bootstrap uses the same Miniflare
persistence root and D1 binding identity as the Vite plugin. Do not run two
servers with different database modes against the same local state.

The bootstrap is idempotent. It initializes the opening supply through the
existing ledger service and inserts only synthetic member/membership rows with
`ON CONFLICT DO NOTHING`; it does not reactivate suspended memberships or
rewrite financial history.

## Synthetic identities

The development-only selector provides:

| Header value | Alias | Development role |
|---|---|---|
| `test-member-ada` | Ada Dev | member |
| `test-member-grace` | Grace Dev | member |
| `test-steward-line` | Line Dev | steward |

These identities have no real email addresses, passwords, or sessions. They
are available only when `SANDBOX_RUNTIME=development` and
`SANDBOX_ALLOW_SYNTHETIC=true` are explicitly configured for the local Vite
development evaluation. Production-mode configuration omits the synthetic
opt-in, and a client-supplied identity header never grants production access.
Do not use these identities to bypass real authentication or to seed real
member accounts.

## NYC calendar dataset and health check

The official NYC Public Schools 2026–27 dataset is checked in at
`data/nycps-2026-27-calendar.json`. Validate it without credentials or a
network request:

```sh
node scripts/import-nyc-calendar.mjs --validate-only
```

To import it through a leadership-authenticated development API, provide the
API origin and session cookie through environment variables (the cookie is not
printed by the script):

```sh
export MHS_API_BASE_URL=http://127.0.0.1:5173
export MHS_SESSION_COOKIE='sb_session=...'
node scripts/import-nyc-calendar.mjs
```

The command uses the dataset's academic year, `America/New_York` time zone,
explicit historical-import flag, and a stable idempotency key. Repeating the
same import is safe; changing the payload with the same key is rejected. No
remote D1 import has been performed by this documentation.

The Worker also exposes an unauthenticated, no-store health check at
`/api/sandbox/health`. It returns `200` only when the required database and
ledger tables are present and deployed-runtime configuration is complete;
otherwise it returns a non-sensitive `503` response. A deployed configuration
failure is reported as `environment_not_ready` with missing variable names
only, never secret values. Local test/development health retains its original
`{status:"ok",database:"connected",ledger:"available"}` shape.

School administrators can rotate a tenant's join code through
`POST /api/sandbox/steward/schools/rotate-code` with an optional `schoolId` in
the JSON body. The route requires an active steward, teacher, or admin
membership in the resolved school. It generates a unique six-digit code,
updates the school and economy atomically, and records an audit event without
storing either code. The new code is returned only to the authorized caller;
the previous code stops working immediately.

## Background population model

Migration `0043_sandbox_background_households.sql` adds one aggregate
`background_households` row per economy and immutable `background_wages`
audit records. The existing 30 lightweight background residents remain
non-login identities and do not receive personal ledger accounts. The first
detailed resident assignment calls `ensureBackgroundPopulation`, which also
activates the aggregate household; repeating that call is idempotent.

The household has `household-cash`, `household-income`, and
`household-purchases` accounts in the existing ledger namespace. It starts
with zero cash. Background labor weights are allocated across all active
ventures in each sector with deterministic capacity-proportional largest-
remainder allocation; the total allocated weight never exceeds the sector's
background workforce. As a transparent initial simulation assumption, one
weighted background worker generates one Orb of daily wage attempts, capped by
each venture's actual ledger cash after reserving its routine operating
expense. Wages debit venture cash and credit household cash; they never create
Orbs, and an unpayable share creates no purchasing power.

Household purchases use the existing `recordSale` service, including inventory
cost basis, COGS, balance updates, and idempotency keys. Household spending is
considered before baseline market demand and shares the same recorded daily
capacity. The scheduler posts the day's wages only after that day's purchases
and operating processing; new wages become spending power on the following
simulated day, never later in the same business loop. Replay does not duplicate
sales, wages, journal entries, or expenses. An explicit
`baselineDemandEnabled: false` policy disables both simulated channels. Existing
economies receive the funded-demand upgrade through the effective-dated policy
migration rather than having historical policy rows rewritten.

This is an aggregate economic model, not a claim that each background person
has a separate bank account. Migration `0043` has been tested on fresh and
upgraded local SQLite schemas; no remote development or production D1 migration
has been performed by this documentation.

## Migrations and scheduled processing

All checked-in migrations (`0001`–`0032` and `0040`–`0048`, 41 SQL files) are
applied by the fresh-database test harness and by the upgraded-database
regression tests. That is local evidence, not proof of remote state. The
verified remote development D1 `nyc-economy-sandbox-dev` currently has 45
tables and 13 applied migrations recorded in `d1_migrations` (`0001`–`0013`);
`cf d1 migrations list` reports the remaining 28 as pending. See
[`docs/database/schema-and-migrations.md`](../database/schema-and-migrations.md).
For an explicitly authorized development D1, inspect the `d1_migrations`
table and `cf d1 migrations list <database-id>` before applying anything;
applying an already-applied chain is a no-op. Local-only migrations use the
explicit `--local` flag above or `npm run dev:migrate:local`. No staging or
production migration has been performed.

The scheduled handler is configured for an hourly trigger in the development,
staging, and production Worker configs, but **no deployed Cron has been
verified**. The local `/cdn-cgi/local/scheduled` trigger follows the local wall
clock. Scheduled tests call `runScheduledTick` with explicit timestamps and
verify idempotent processing, balanced journal entries, and supply
reconciliation. A failed scheduled tick is logged and rethrown through
`waitUntil`; it is not reported as a successful no-op. Do not describe local
scheduler tests as a deployed Cloudflare Cron test.

## Monetary observations

Price inflation is reported only from an explicit inflation measurement or a
trusted `price_index_observation` audit row containing a simulated day and a
basis-point index level. Current venture prices and Orb-supply growth are not
substitutes for a historical price index. Until a reliable basket/feed is
available, the API and Economy page report price inflation as unavailable;
this is intentional rather than fabricated data. No live price feed has been
verified.

## Safe reset and diagnostics

### Local-only reset

This is the only reset procedure provided here, and it is destructive to the
local synthetic experiment. Stop the Vite server, confirm this checkout has no
other local D1 that you need, and move the local D1 persistence directory to a
backup outside source control:

```sh
cd /path/to/Business-and-Finance-Club
mv .cloudflare/state/v3/d1 \
  "/tmp/nyc-economy-sandbox-d1-backup-$(date +%Y%m%d-%H%M%S)"
```

Then rerun the local migration and bootstrap commands. This does not touch the
remote development D1. Restore the backup instead of deleting it if the data
is still needed.

### Remote development reset

There is deliberately no automatic remote reset or delete command. The remote
D1 contains the shared synthetic economy and its immutable history. Do not
delete it or rewrite journal rows to make a test pass. If a fresh shared
experiment is required, request owner approval and create a new dedicated
development database, then update the development configuration explicitly.

### Logs and health checks

- Vite/Worker logs are in the terminal running the command above.
- Check the API with a development identity, for example:

  ```sh
  curl -H 'x-sandbox-test-user: test-member-ada' \
    http://127.0.0.1:5173/api/sandbox/economy/status
  ```

  A missing `DB` binding returns `503 database_unavailable`; an unknown or
  unauthenticated identity returns `401`; a non-member or cross-owner request
  returns a non-revealing `403`.
- Stop a foreground server with Ctrl-C. For a separately managed background
  process, stop that process and its child processes.
- If a remote Worker is deployed later, use the Cloudflare CLI's log commands
  for that exact development Worker; do not confuse its logs with the existing
  `mh-orbs-club` Worker.

## Multi-device and real-account limitation

Two local browser profiles can use the same remote development D1, but this is
not a public multi-device service. The Resend adapter and server-side Turnstile
verification are implemented and unit-tested, but live delivery and live
challenge verification remain blocked until real provider credentials and a
verified sender are configured. No real email has been sent by this work. A
remote development Worker must not be made publicly usable until real
authentication (or an explicitly owner-approved development identity policy) is
configured and authentication, active season membership, suspension,
cross-season isolation, and private-record boundaries have been verified.
Public deployment and any DNS change require the separate approval described in
the mission.

## Verification commands

Useful focused checks are:

```sh
node --test --test-concurrency=1 \
  tests/sandbox-entry.test.mjs tests/sandbox-migrations.test.mjs \
  tests/sandbox-background-population.test.mjs \
  tests/sandbox-onboarding-service.test.mjs tests/sandbox-economy-clock.test.mjs \
  tests/sandbox-worker-miniflare.test.mjs
npm run build:cloudflare
npm run check:sandbox-artifact
npm run test:e2e
git diff --check
```

The full `npm test`, root `npm run verify:build`, Cloudflare build, artifact
check, and browser suite run in `.github/workflows/startover.yml` on
`Startover` and `vibe/mhs-orbs-unified`; adding `main` to that workflow is
pending in PR #5. Browser
tests use GitHub-hosted runners because they build the real app and launch
Chromium. A local build or a green hosted run is not production verification;
current evidence is recorded in [`QA_CHECKLIST.md`](../../QA_CHECKLIST.md) and
open items in [`blocker.md`](../../blocker.md).
