# MHS ORBS — Staging Readiness & Release Plan

This document records the verified post-consolidation repository, hosting, and Cloudflare state for `Oumark24/Business-and-Finance-Club` as of `2026-12-27`.

## Verified Cloudflare Account State (Read-Only Inspection)

- **Account:** `Thecodeglobe2@gmail.com's Account` (`f25150f3dcbb3d8d5507672e8f0694e1`)
- **Workers subdomain:** `thecodeglobe2.workers.dev` (no custom domain purchase required)
- **Existing Workers (1):**
  - `mh-orbs-club` — deployed `2026-12-14T21:15:14Z` (`https://mh-orbs-club.thecodeglobe2.workers.dev`)
- **Existing D1 databases (1):**
  - `nyc-economy-sandbox-dev` (`db10f037-4ee4-4c5d-ab01-18fea657e3a5`) — created `2026-12-21T01:39:57Z`, 45 tables present, 13 entries recorded in `d1_migrations` (behind the full `0001`–`0048` migration sequence in this repo)
- **Missing environments:** Neither staging nor production Workers/D1 databases exist yet. `nyc-economy-sandbox-dev` Worker also does not exist yet.

## Proposed Staging Provisioning (Requires Explicit Approval)

No staging or production resources have been created or modified. Once approved:

1. Create D1 database `nyc-economy-sandbox-staging` in account `f25150f3dcbb3d8d5507672e8f0694e1`.
2. Record its database ID as GitHub environment/repository variable `SANDBOX_STAGING_DATABASE_ID` (never hardcode in `cloudflare.config.ts`).
3. Apply migrations `0001`–`0048` to `nyc-economy-sandbox-staging` only.
4. Configure staging secrets (outside source control):
   - `RESEND_API_KEY`
   - `TURNSTILE_SECRET_KEY`
   - Optional: `AI_REFLECTION_API_KEY` (rules-based fallback remains active when unset)
5. Configure staging variables:
   - `SANDBOX_STAGING_ACCOUNT_ID=f25150f3dcbb3d8d5507672e8f0694e1`
   - `SANDBOX_STAGING_DATABASE_NAME=nyc-economy-sandbox-staging`
   - `SANDBOX_STAGING_WORKER_NAME=nyc-economy-sandbox-staging`
   - `SANDBOX_STAGING_SEASON_ID=season-staging-1`
   - `SANDBOX_STAGING_APP_BASE_URL=https://nyc-economy-sandbox-staging.thecodeglobe2.workers.dev`
   - `SANDBOX_STAGING_EMAIL_FROM=<verified Resend sender>`
   - `SANDBOX_STAGING_TURNSTILE_SITE_KEY=<staging Turnstile site key>`
6. Deploy `npm run build:cloudflare:staging` and verify `GET /api/sandbox/health` returns `200 { "status": "ok", ... }`.

> `src/sandbox/server/environment.js` fails closed in both `staging` and `production` if any required binding or secret is missing, returning only missing key names.

## Three-Environment Release Model

1. **Feature / Dev branches → PR to `main`:** `.github/workflows/startover.yml` runs full unit/integration tests, `verify:build`, default + staging Cloudflare builds/artifacts, and Playwright Chromium E2E.
2. **Staging deploy (manual `workflow_dispatch`):** Deploys an approved commit from `main` to `nyc-economy-sandbox-staging` using the `staging` GitHub Environment. No automatic production deploys.
3. **Production deploy (separate, approval-gated):** Uses the `production` GitHub Environment with required reviewers, deploying only the explicitly approved commit to its own Worker and D1 database (`SANDBOX_PRODUCTION_*` env vars).

## Hosting Transition (GitHub Pages → Cloudflare Workers)

- Currently `.github/workflows/static.yml` deploys the **legacy browser-local** `index.html` (`dist/`) to GitHub Pages, while `vite.cloudflare.config.js` builds the **unified MHS ORBS** app (`sandbox/index.html` → `dist-cloudflare/` + `src/sandbox/worker.js`).
- Keep `legacy-main` (`7b261ee`) and `legacy-startover` (`856c495`) untouched as permanent recovery snapshots.
- Do **not** cut over public hosting until staging passes full manual verification (auth, email delivery, Turnstile, onboarding, ledger, Cron tick, and role/school isolation).
- When production is ready: deploy the unified production Worker to its `*.workers.dev` URL, verify `/api/sandbox/health` and core journeys, then disable or convert GitHub Pages to a clearly labeled legacy archive redirect notice.

## Backup & Recovery

- Before applying any D1 migration on staging or production, run a D1 export / note the Time Travel bookmark.
- Never run `DROP`, destructive rewrites, or direct balance updates against staging/production D1.
- Worker rollbacks use Cloudflare Worker version rollbacks; database changes remain forward-only additive migrations.
