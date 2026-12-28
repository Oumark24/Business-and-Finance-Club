# MHS ORBS — Environments and Deployment

**Status:** Development-oriented configuration exists; **no unified MHS ORBS
staging or production deployment has occurred**. GitHub Pages currently
publishes the legacy browser-local application, not the unified MHS ORBS
application.

## Verified current state (read-only inspection, 2026-12-27)

Verified via `cf workers list`, `cf d1 list`, `cf d1 migrations list`, and a
read-only `cf d1 query` on the configured Cloudflare account:

| Item | Verified state |
|---|---|
| Cloudflare account | `Thecodeglobe2@gmail.com's Account` (`f25150f3dcbb3d8d5507672e8f0694e1`) |
| Workers subdomain | `thecodeglobe2.workers.dev` |
| Existing Worker (1) | `mh-orbs-club`, deployed `2026-12-14T21:15:14Z` (`https://mh-orbs-club.thecodeglobe2.workers.dev`) — pre-existing; not verified as a unified MHS ORBS deployment |
| Existing D1 database (1) | `nyc-economy-sandbox-dev` (`db10f037-4ee4-4c5d-ab01-18fea657e3a5`), created `2026-12-21T01:39:57Z` — 45 tables, 13 applied migrations (`0001`–`0013`), 28 pending |
| `nyc-economy-sandbox-dev` Worker | Does **not** exist |
| Staging Worker / D1 | Do **not** exist |
| Production Worker / D1 | Do **not** exist |
| Live Cron / Resend / Turnstile / external AI | **Unverified**; no credentials or provider configuration confirmed |
| Backups | **Not verified**; no backup job or export exists |

GitHub Actions on `main`:

- `.github/workflows/static.yml` — on push to `main`, runs `npm test` and
  `npm run verify:build`, then publishes the **legacy browser-local** `dist/`
  to GitHub Pages (`<https://oumark24.github.io/Business-and-Finance-Club/>`).
- `.github/workflows/startover.yml` — on `main` (after PR #5 adds `main` to
  push/PR triggers), runs unit/integration tests, legacy build check,
  default and staging-mode Cloudflare builds and artifact checks, and Chromium
  E2E. **It has no deployment steps.**

No GitHub Actions workflow currently deploys MHS ORBS to Cloudflare staging or
production. A build passing in CI is not a deployment.

## Intended three environments

| Environment | Purpose | Resources and configuration |
|---|---|---|
| **Development** | Active coding, experimentation, and development testing | Local Vite/Worker with either local-only Miniflare D1 (`SANDBOX_REMOTE_D1=false`) or the dedicated non-production `nyc-economy-sandbox-dev` D1; synthetic identities only with explicit local opt-in. **Configured; remote dev D1 partially migrated.** |
| **Staging** | Test the **actual unified MHS ORBS application** before public release | Its own Worker, D1 database, secrets, and variables via `SANDBOX_STAGING_*` in `cloudflare.config.ts`; no development/production fallback; no synthetic identities; mandatory Turnstile and Resend adapter. **Not provisioned.** |
| **Production** | Used by actual club members | Separate production Worker and D1 via `SANDBOX_PRODUCTION_*`; no development fallback; mandatory Turnstile and Resend adapter; controlled release. **Not provisioned.** |

`src/sandbox/server/environment.js` fails closed in deployed `staging` and
`production` runtimes when required bindings/secrets are missing, returning
only missing variable names (`environment_not_ready`) and never secret values.
Health is checked at `GET /api/sandbox/health`.

## Intended promotion flow: Development → Staging → Approval → Production

1. **Development / feature branches:** Incomplete work stays off `main` so
   club members never see unfinished features.
2. **PR to `main`:** `.github/workflows/startover.yml` is intended to verify
   tests, builds, artifacts, and browser E2E before merge once PR #5 adds
   `main` to its triggers; that trigger is **pending**, not currently active on
   `main`.
3. **Staging release (controlled, manual):** Deploy a specific approved commit
   from `main` to isolated staging resources (`SANDBOX_STAGING_*`), apply
   forward-only migrations to the staging D1, configure staging secrets outside
   source control, and manually verify `/api/sandbox/health`, registration,
   email delivery, Turnstile, onboarding, ledger integrity, Cron ticks, and
   role/school isolation. **This deployment workflow is not implemented yet.**
4. **Approval gate:** Explicit owner review of staging verification results
   before any production promotion.
5. **Production release (approval-gated, manual):** Deploy only the explicitly
   approved commit to separate production resources (`SANDBOX_PRODUCTION_*`)
   through a reviewer-gated release process. Production must **never** update
   automatically from arbitrary development or feature-branch pushes. **No
   production deployment workflow exists yet.**

Google Antigravity's `docs/staging-readiness-plan.md` (PR #5, pending merge and
owner approval) records its read-only Cloudflare inspection, proposed staging
provisioning steps, intended release process, security-header work, hosting
transition, and backup/recovery strategy. Its provisioning and workflow steps
are **plans, not implemented resources**.

## Hosting transition

The intended end state is unified MHS ORBS on Cloudflare Workers/D1. GitHub
Pages should not be cut over until staging passes manual verification. When
production is ready, the legacy Pages site should be disabled or converted to a
clearly labeled legacy archive notice. Until then, GitHub Pages serves the
legacy browser-local application.

Forward-only migrations and Worker version rollbacks are the intended recovery
approach; never run destructive SQL or direct balance updates against staging
or production D1. Backup and Time Travel/export procedures are planned rather
than verified.

## Guardrails

Do not invent or commit production URLs, database IDs, Worker names, or
secrets. Do not run `npm run build:cloudflare:*` commands as a substitute for
reviewed deployment, and do not apply migrations to a database without
confirming its environment identifier first.
