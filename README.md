# MH Orbs — Business & Finance Club

MH Orbs is a fictional, browser-local Business & Finance Club learning app with an NYC-focused personal finance simulation. The approved live site is:

<https://oumark24.github.io/Business-and-Finance-Club/>

## What the app includes

- **Overview** — a balance-first Home with recent activity, area previews, shared learning scenarios, a budget stress test, and wallet actions.
- **Monthly cash flow** — fictional jobs and career courses, housing and rent, household bills, taxes, and manual month advancement.
- **Savings** — savings goals, progress, and a contribution planner.
- **Investing** — a fictional classroom market with practice assets, trades, and portfolio views.
- **Business** — business planning, a monthly P&L, a ledger, and untradable draft launches.
- **Activity** — a local record of simulation actions and results.
- **Profile** — the active learning profile, setup status, learning progress, and a fictional wealth summary.
- **Club administration** — a separate browser-local roster, aggregate simulation insights, and local-only safety settings.
- **Look Studio** — appearance controls with 14 presets, page-level overrides, and dark, light, and system modes. The default preset is solid-first Minimalism.
- **Onboarding** — a required five-stage setup for student practice profiles: Welcome, Personalization, Goals and interests, Preferences, and Review.

## Local-only by design

The app has no login, account system, connected database, backend service, remote data API, shared records, real money, or live market connection. Everything runs in the browser.

- Simulation balances, profiles, progress, and activity stay in this browser and do not sync across devices.
- The club roster is separate from the fictional simulation profiles. It starts blank and stores only public aliases and club roles in this browser.
- Local role selection is a label only. It grants no real permissions.
- Browser storage is not secure account storage; anyone using the same browser profile can read or change it.
- Do not enter legal names, contact details, student IDs, financial account data, or exact addresses.

**Reset simulation data:** open **Edit setup** on Overview, then **Profile and data options → Reset this browser’s data**. Saved scenario plans and Look Studio settings are kept.

There are no install banners or install instructions. If a browser exposes its own install or **Add to Home Screen** control, that control is browser-owned, and installing does not sync browser-local learning data.

## Run locally

Requirements: Node.js 22.12+ (or 24+) and npm.

```sh
npm ci
npm test
npm run verify:build
npm run dev
```

`npm test` runs test files sequentially because several suites launch real headless Chromium, which avoids DevTools target contention on CI runners.

GitHub Pages is the host, with `/Business-and-Finance-Club/` as the Vite base path. The static workflow builds and tests the app before publishing the `dist/` artifact.

## Project structure

- `src/` — Svelte shell, product pages, navigation, design system, and Look Studio.
- `app.js` — local state, persistence, routes, and interactive simulation operations.
- `src/features/look-studio/` — appearance presets and saved looks, persisted separately in local storage.
- `scripts/check-build-artifact.mjs` — verifies the Pages base path and rejects backend connector references in the published bundle.
- `tests/` — route, simulation, UI contract, accessibility, Look Studio, browser, and build-artifact checks.

## Documentation

- [`PRODUCT.md`](PRODUCT.md) — product purpose, users, and principles.
- [`SCOPE.md`](SCOPE.md) — shipped scope and explicit boundaries.
- [`DESIGN_RULEBOOK.md`](DESIGN_RULEBOOK.md) — visual authority and non-negotiable design rules.
- [`DESIGN.md`](DESIGN.md) — design implementation guidance and token usage.
- [`blocker.md`](blocker.md) — known limits and operating constraints.
- [`QA_CHECKLIST.md`](QA_CHECKLIST.md) — current verification evidence.

## NYC Economy Sandbox companion (PR #3 integration branch)

The `vibe/mhs-orbs-unified` integration branch adds an isolated companion app at `/sandbox/` (entry
`sandbox/index.html`, sources in `src/sandbox/`): a shared fictional NYC
economy using simulated Orbs with an immutable double-entry ledger, financial
statements, ventures, research notes, and a server-run economy clock. It is a
financial-literacy sandbox — not the club admin dashboard, a bank, or a
real-money product — and it is **not** part of the approved GitHub Pages
product above.

- The root MH Orbs app, its Pages base `/Business-and-Finance-Club/`, and its
  `dist/` artifact contract are unchanged (`npm run build` /
  `npm run verify:build` still validate only the Pages app).
- A separate Cloudflare build (`npm run build:cloudflare`, verified with
  `npm run check:sandbox-artifact`) targets Cloudflare Workers + D1 with
  SQLite semantics, using the official `@cloudflare/vite-plugin`. Explicit
  `npm run build:cloudflare:staging` and `npm run build:cloudflare:production`
  commands select the corresponding isolated configuration modes; no build
  command deploys or migrates a remote resource.
- Synthetic local test identities are restricted to tests and explicitly
  enabled local development; production and staging requests fail closed. No
  real members, emails, Cloudflare resources, or deployment without explicit
  owner approval.
- The sandbox includes persistent three-stage onboarding with a recorded
  Treasury allocation and write-once day-review snapshot; atomic ledger
  posting with idempotency, cache reconciliation, and an authorized reversal
  service; venture sales/COGS, restocking, operating expenses, equity
  contributions, and pro-rata distributions; aggregate Economy Pulse,
  research snapshots, and server-restricted stewardship.
- First-season path defaults are configurable in
  `src/sandbox/server/initialization.js` (`DEFAULT_PATH_CONFIG`), not browser
  balances. They require season review before live use.
- Local tests and builds do not prove deployed Worker/D1/Cron behavior. Current
  hosted and isolated browser evidence, migration boundaries, and external
  blockers are recorded in PR #3 and `docs/sandbox-development.md`.

See [`docs/sandbox-implementation-notes.md`](docs/sandbox-implementation-notes.md),
[`docs/sandbox-development.md`](docs/sandbox-development.md),
[`docs/sandbox-auth-setup.md`](docs/sandbox-auth-setup.md), and
[`NYC_Economy_Sandbox_Blueprint.md`](NYC_Economy_Sandbox_Blueprint.md).
