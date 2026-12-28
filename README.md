# MHS ORBS — Business & Finance Club

**MHS ORBS** is the unified financial-learning environment for the school's Business & Finance Club. Its central idea is:

> Business is the art of money moving in and out.

Members experience personal financial decisions, operate businesses, investigate economic activity, and see how their choices affect a shared simulated economy denominated in **Orbs**. It is an educational simulation: Orbs have no cash value, and there are no real deposits, withdrawals, payments, trades, or live market data.

**NYC Economy** is the underlying shared-economy simulation concept and the name of the original backend-oriented development project. It is not a separate application that members use. The earlier browser-local **MH ORBS** project and the **NYC Economy** project have been consolidated into this single application, MHS ORBS.

## What the application does

- **Home** — available cash versus net worth, recent financial change and activity, attention items, and Economy KPI summary.
- **My Finances** — ledger-backed available cash and net worth, statements, transaction history, member transfers, savings goals and interest, practice portfolio trades, loans, and simulated cash requests.
- **Business** — discover businesses in the school economy, apply to start a business, and (for authorized owners/staff) manage sales, offerings, prices, employees, expenses, inventory, investments, reputation, ownership transfers, and closure requests.
- **The Economy** — shared aggregate indicators, Economy Pulse, monetary policy status, and school-level activity. Personal financial records remain private.
- **My Profile** — account, school join/selection, resident assignment, and learning progress.
- **Research** — evidence-based case notes and snapshots supporting the learning loop: investigate evidence, explain what happened, receive timely reflection, then choose what to try next.
- **Role-gated areas** — **Steward Room** (steward/teacher leadership oversight) and **Account management** (admin), plus onboarding and password management.

Required three-stage onboarding (alias/path, recorded starting allocation, simulated-day review) and school enrollment with a six- or seven-digit school code gate normal navigation. See [`PRODUCT.md`](PRODUCT.md) and [`SCOPE.md`](SCOPE.md) for approved decisions and implementation status.

## Architecture at a glance

The permanent unified application is the **Cloudflare-oriented build**:

| Concern | Unified MHS ORBS |
|---|---|
| Frontend entry | `sandbox/index.html` → `src/sandbox/main.js` → `src/sandbox/App.svelte` |
| Worker entry | `src/sandbox/worker.js` (fetch + scheduled handler) |
| API namespace | `/api/sandbox/*` |
| Build config | `vite.cloudflare.config.js`, `cloudflare.config.ts` |
| Build output | `dist-cloudflare/` (and plugin-managed `.cloudflare/output/`) |
| Database | Cloudflare D1 via forward-only SQL files in `migrations/` |

The path prefix `/sandbox/` and the `/api/sandbox/*` namespace are historical internal identifiers retained for compatibility; they are **not** a separate product.

The repository also retains the **legacy browser-local MH ORBS** application, which is a separate build and is **not** the permanent public application:

| Concern | Legacy MH ORBS (preserved) |
|---|---|
| Frontend entry | `index.html` → `src/main.js` → `src/App.svelte`, with `app.js` local state |
| Build config | `vite.config.js` (GitHub Pages base `/Business-and-Finance-Club/`) |
| Build output | `dist/` |
| Storage | Browser-local storage only; no backend, accounts, or shared economy |

See [`docs/architecture/application.md`](docs/architecture/application.md) for the full code-grounded architecture and [`docs/history/README.md`](docs/history/README.md) for the original projects' history.

## Install and run the unified application

Requirements: Node.js `^22.12.0 || >=24` and npm (see `package.json`).

```sh
npm ci
```

Start the unified Cloudflare-oriented local application (Worker + Vite):

```sh
./node_modules/.bin/vite --config vite.cloudflare.config.js --host 127.0.0.1 --port 5173
```

For local-only persistent D1 (no remote database), set `SANDBOX_REMOTE_D1=false` and apply the local migrations:

```sh
SANDBOX_REMOTE_D1=false ./node_modules/.bin/vite --config vite.cloudflare.config.js --host 127.0.0.1 --port 5174
# In another terminal, once local Miniflare state exists:
npm run dev:migrate:local
```

See [`docs/development/local-setup.md`](docs/development/local-setup.md) for remote-versus-local D1 setup, synthetic development identities, bootstrap, and health checks.

**Do not use `npm run dev` when you mean to work on unified MHS ORBS.** `npm run dev`, `npm run build`, `npm run verify:build`, and `npm run preview` all target the legacy browser-local GitHub Pages application (`dist/`), not the unified Cloudflare application.

## Tests and builds

```sh
npm test                     # node:test suite (sequential; includes Chromium browser suites)
npm run test:e2e             # isolated real-browser MHS ORBS journey (needs Playwright Chromium)
npx playwright install --with-deps chromium

npm run build:cloudflare              # unified default Cloudflare build
npm run build:cloudflare:staging      # unified staging-mode build (needs SANDBOX_STAGING_* vars)
npm run build:cloudflare:production   # unified production-mode build (needs SANDBOX_PRODUCTION_* vars)
npm run check:sandbox-artifact        # validates the unified Cloudflare artifact

npm run verify:build         # legacy Pages build + dist/ artifact check only
```

`npm run build:cloudflare:*` performs a **build only**; no command in `package.json` deploys a Worker, applies remote migrations, or creates Cloudflare resources. See [`docs/development/testing.md`](docs/development/testing.md) for the CI workflows and verification boundaries.

## Deployment status

- On `main`, `.github/workflows/static.yml` still builds and publishes the **legacy browser-local** `dist/` artifact to GitHub Pages on every push to `main`.
- `.github/workflows/startover.yml` runs tests, builds, artifact checks, and browser E2E on `Startover` and `vibe/mhs-orbs-unified` (adding `main` is pending in PR #5). It does **not** deploy MHS ORBS.
- Unified MHS ORBS **staging and production Workers/D1 databases do not exist yet**. Only a non-production development D1 and a pre-existing `mh-orbs-club` Worker (not verified as a unified MHS ORBS deployment) have been verified in the Cloudflare account.

Development → Staging → Approval → Production is documented in [`docs/deployment/environments.md`](docs/deployment/environments.md), with the separate staging-readiness and Cloudflare inspection plan in `docs/staging-readiness-plan.md` (PR #5, pending merge and owner approval).

## Documentation

Start at [`docs/README.md`](docs/README.md) for the full index and authoritative-source map.

| Document | Authority |
|---|---|
| [`PRODUCT.md`](PRODUCT.md) | Product identity, vision, and approved product decisions |
| [`SCOPE.md`](SCOPE.md) | Feature inventory and Approved / Implemented / Tested / Deployed / Pending status |
| [`docs/product/decision-register.md`](docs/product/decision-register.md) | Detailed founder-approved decision register with code evidence |
| [`docs/architecture/application.md`](docs/architecture/application.md) | Current code-grounded architecture |
| [`docs/development/local-setup.md`](docs/development/local-setup.md) | Local development setup for the unified application |
| [`docs/development/testing.md`](docs/development/testing.md) | Test commands, E2E harness, and CI checks |
| [`docs/database/schema-and-migrations.md`](docs/database/schema-and-migrations.md) | D1 schema, money representation, ledger, and migrations |
| [`docs/security/authentication.md`](docs/security/authentication.md) | Authentication, sessions, roles, privacy, and secrets |
| [`docs/deployment/environments.md`](docs/deployment/environments.md) | Development, staging, production, and verified Cloudflare state |
| [`blocker.md`](blocker.md) | Known limits, open decisions, and unverified items |
| [`QA_CHECKLIST.md`](QA_CHECKLIST.md) | Current verification evidence |
| [`docs/history/README.md`](docs/history/README.md) | Archived legacy and Startover-era documents |

`DESIGN.md` and `DESIGN_RULEBOOK.md` are retained legacy MH Orbs design references for shared visual tokens, not product authority for unified MHS ORBS. A raw legacy session transcript (`handoff.md`) is preserved only on `archive/local-wip-2026-12-08`, not on `main`, and is not documentation.

## Branch structure

| Branch | Purpose |
|---|---|
| `main` | Permanent unified MHS ORBS application |
| `legacy-main` | Preserved original MH ORBS (`7b261ee`) |
| `legacy-startover` | Preserved original NYC Economy (`856c495`) |
| `Startover` | Preserved original branch (`856c495`) |

The unified consolidation baseline on `main` is `d83a318c10e980e9f79a1b8b0872c30f1413ddc9`. PR #3 and PR #4 were closed after their work was integrated; PR #4 added the Economy KPI summary, improved Home error states/retry controls and empty-state messaging, MHS ORBS branding updates, and the local D1 migration helper.
