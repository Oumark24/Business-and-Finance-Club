# MHS ORBS — Current QA Verification

**Baseline:** unified `main` at `d83a318c10e980e9f79a1b8b0872c30f1413ddc9`.
**Checked:** 2026-12-27 (documentation audit; no application code changed).

This is the current verification evidence for unified MHS ORBS. Legacy MH
Orbs and Startover-era QA logs are preserved in
[`docs/history/qa-checklist-archive.md`](docs/history/qa-checklist-archive.md)
and are **not** evidence for the unified product.

## Commands run on this tree

| Command | Result |
|---|---|
| `npm ci` | Passed (clean dependency install) |
| `npm run build:cloudflare` | Passed — unified default-mode build (`dist-cloudflare/`) |
| `npm run check:sandbox-artifact` | Passed — base `/`, separate from `dist/`, no legacy connector references |
| `npm run build:cloudflare:staging` | Passed with CI placeholder `SANDBOX_STAGING_*` variables — **build only**, not a staging deployment |
| `npm run verify:build` | Passed — legacy Pages `dist/` build and artifact check |
| `git diff --check` | Clean (whitespace/conflict-marker check) |

`npm run build:cloudflare:*` performs a build only. No `package.json` command
deploys a Worker, applies remote D1 migrations, or creates Cloudflare
resources.

## Read-only Cloudflare inspection

Verified with read-only CLI inspection (no writes, no deployments, no
migrations applied):

- Account `f25150f3dcbb3d8d5507672e8f0694e1`, Workers subdomain
  `thecodeglobe2.workers.dev`.
- One Worker: `mh-orbs-club`, last deployed `2026-12-14T21:15:14Z`. This is a
  pre-existing worker; it is **not** evidence that unified MHS ORBS is deployed.
- One D1 database: `nyc-economy-sandbox-dev`
  (`db10f037-4ee4-4c5d-ab01-18fea657e3a5`), 45 tables, **13 applied**
  migrations (`0001`–`0013` in `d1_migrations`) and **28 pending** migrations
  (`0014`–`0032`, `0040`–`0048` reported by `cf d1 migrations list`).
- **No** staging or production Worker/D1, no deployed Cron trigger, no real
  email/Turnstile/AI credentials, no backups or recovery exports verified.

## Automated test suites

`npm test` (`node --test --test-concurrency=1 tests/*.test.mjs`) and the
isolated real-browser journey `npm run test:e2e`
(`tests/e2e/*.test.mjs`, requires Playwright Chromium) are the authoritative
test entry points. This documentation audit changed no test or application
code and makes no current full-suite pass-count claim; see hosted CI runs for
suite counts, [`docs/development/testing.md`](docs/development/testing.md)
for commands, harness details, and CI triggers, and [`blocker.md`](blocker.md)
for verification boundaries. A passing local test suite is not proof of a
deployed environment.

## Standing limits

- Physical iOS/Android devices, real assistive technology, and non-Chromium
  browser engines have not been certified. Visual checks are measurement-based
  and do not replace human review.
- No deployed Cloudflare runtime, live Cron tick, production D1 migration,
  real email delivery, live Turnstile verification, live external AI provider,
  real member account, or real financial transaction has been verified.
- The legacy GitHub Pages deployment at
  <https://oumark24.github.io/Business-and-Finance-Club/> publishes the
  preserved browser-local `dist/` artifact, **not** unified MHS ORBS.

See [`blocker.md`](blocker.md) for the full list of unverified items and open
owner decisions.
