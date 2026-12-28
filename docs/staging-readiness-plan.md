# MHS ORBS — Staging Readiness & Release Plan

This document records the verified post-consolidation repository, hosting, and Cloudflare state for `Oumark24/Business-and-Finance-Club` as of 2026-12-27.

**Status labels used here**

- **Implemented:** present in repository configuration/code on this branch.
- **Planned — not implemented:** intended process or workflow; no repository workflow/resource currently performs it.
- **Verified (read-only):** observed by inspection; not a deployment or configuration change.

## Verified Cloudflare account state (read-only inspection)

- **Account:** `Thecodeglobe2@gmail.com's Account` (`f25150f3dcbb3d8d5507672e8f0694e1`)
- **Workers subdomain:** `thecodeglobe2.workers.dev` (no custom domain purchase required)
- **Existing Workers (1):**
  - `mh-orbs-club` — deployed `2026-12-14T21:15:14Z` (`https://mh-orbs-club.thecodeglobe2.workers.dev`). Pre-existing; **not verified** as a unified MHS ORBS staging/production deployment.
- **Existing D1 databases (1):**
  - `nyc-economy-sandbox-dev` (`db10f037-4ee4-4c5d-ab01-18fea657e3a5`) — created `2026-12-21T01:39:57Z`, 45 tables present, 13 entries recorded in `d1_migrations` (behind the full `0001`–`0048` migration sequence in this repo). Development database only.
- **Missing environments (verified):** no staging or production MHS ORBS Worker/D1 exists. No `nyc-economy-sandbox-dev` Worker exists. No staging/production deployment has occurred.

## Implemented now (verified)

- **`.github/workflows/static.yml`** — deploys the **legacy browser-local** `dist/` build to GitHub Pages on pushes to `main` (and guarded manual runs). This is not the unified MHS ORBS Cloudflare application.
- **`.github/workflows/startover.yml`** — runs checks only: `npm test`, `npm run verify:build`, `npm run build:cloudflare`, `npm run check:sandbox-artifact`, `npm run build:cloudflare:staging` (with placeholder CI env vars), artifact check, and Chromium `npm run test:e2e`. It supports `workflow_dispatch` for selecting checks (`all` / `tests` / `builds` / `artifact-checks`). **It does not deploy to staging, does not deploy to production, and does not apply remote migrations.**
- **`cloudflare.config.ts`** — defines development/staging/production build targets and required env/secret names. Staging/production resource IDs/names are supplied by `SANDBOX_STAGING_*` / `SANDBOX_PRODUCTION_*` variables and are not hardcoded as real deployed resources.
- **`src/sandbox/server/environment.js`** — fails closed in deployed staging/production runtimes when required bindings/secrets are missing, returning only missing variable names.

## Planned — not implemented

- **Staging deployment workflow:** does not exist. No GitHub Actions workflow currently deploys an approved commit to a staging Worker/D1.
- **Production deployment workflow:** does not exist. No GitHub Actions workflow currently deploys to production.
- **Staging/production Cloudflare resources:** not created. No staging/production Worker, D1 database, secrets, Turnstile site/key pair, verified Resend sender, Cron verification, or backup/export procedure is in place.
- **Automatic production deploys:** intentionally not implemented and must remain disallowed.

## Intended release process (target; deployment steps are planned)

1. Develop on a feature branch (no incomplete work merged as a released feature).
2. Open a PR against `main`.
3. Run automated tests and builds (`.github/workflows/startover.yml` checks; required before merge).
4. **Planned — not implemented:** deploy an approved commit from `main` to staging using a dedicated manual workflow and a `staging` GitHub Environment. Apply forward-only migrations only to the staging D1 after confirming the target database ID.
5. **Planned — not implemented:** complete staging verification (health, auth, email delivery, Turnstile, onboarding, ledger integrity, Cron tick, role/school isolation, and security headers).
6. Require explicit approval before any production deployment.
7. **Planned — not implemented:** deploy only the explicitly approved commit to production through a separate approval-gated workflow and `production` GitHub Environment with required reviewers and separate `SANDBOX_PRODUCTION_*` resources.

No step above should be described as completed until the corresponding workflow/resource exists and the action has been performed and verified.

## Proposed staging provisioning (requires explicit approval; not performed)

No staging or production resources have been created or modified. If approved later:

1. Create D1 database `nyc-economy-sandbox-staging` in account `f25150f3dcbb3d8d5507672e8f0694e1`.
2. Record its database ID as a GitHub environment/repository variable `SANDBOX_STAGING_DATABASE_ID` (never hardcode a real ID in `cloudflare.config.ts`).
3. Apply migrations `0001`–`0048` only to the confirmed staging D1 after a backup/export/Time Travel bookmark.
4. Configure staging secrets outside source control:
   - `RESEND_API_KEY`
   - `TURNSTILE_SECRET_KEY`
   - Optional: `AI_REFLECTION_API_KEY` (rules-based fallback remains active when unset)
5. Configure staging variables:
   - `SANDBOX_STAGING_ACCOUNT_ID=f25150f3dcbb3d8d5507672e8f0694e1`
   - `SANDBOX_STAGING_DATABASE_NAME=nyc-economy-sandbox-staging`
   - `SANDBOX_STAGING_WORKER_NAME=nyc-economy-sandbox-staging`
   - `SANDBOX_STAGING_SEASON_ID=season-staging-1`
   - `SANDBOX_STAGING_APP_BASE_URL=https://nyc-economy-sandbox-staging.thecodeglobe2.workers.dev` (confirm actual deployed URL)
   - `SANDBOX_STAGING_EMAIL_FROM=<verified Resend sender>`
   - `SANDBOX_STAGING_TURNSTILE_SITE_KEY=<staging Turnstile site key>`
6. **Planned — not implemented:** run a reviewed staging deploy workflow for an approved commit, then verify `GET /api/sandbox/health` returns `200` with the expected non-sensitive payload.

`npm run build:cloudflare:staging` is a **build/check command only**; it does not deploy and does not apply migrations.

## Hosting Transition (GitHub Pages → Cloudflare Workers)

- Currently `.github/workflows/static.yml` deploys the **legacy browser-local** `index.html` (`dist/`) to GitHub Pages, while `vite.cloudflare.config.js` builds the **unified MHS ORBS** app (`sandbox/index.html` → `dist-cloudflare/` + `src/sandbox/worker.js`).
- Keep `legacy-main` (`7b261ee`) and `legacy-startover` (`856c495`) untouched as permanent recovery snapshots.
- Do **not** cut over public hosting until staging passes full manual verification (auth, email delivery, Turnstile, onboarding, ledger, Cron tick, and role/school isolation).
- When production is ready: deploy the unified production Worker to its `*.workers.dev` URL, verify `/api/sandbox/health` and core journeys, then disable or convert GitHub Pages to a clearly labeled legacy archive redirect notice.

## Backup & Recovery

- Before applying any D1 migration on staging or production, run a D1 export / note the Time Travel bookmark.
- Never run `DROP`, destructive rewrites, or direct balance updates against staging/production D1.
- Worker rollbacks use Cloudflare Worker version rollbacks; database changes remain forward-only additive migrations.
