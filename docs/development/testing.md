# MHS ORBS — Testing and Verification

This document covers the repository's test commands, the isolated real-browser
journey, and CI workflows. All verification described here is local or hosted
CI evidence; it is **not** proof of a deployed Cloudflare Worker, live Cron,
live email/Turnstile, or live external AI. See
[`QA_CHECKLIST.md`](../../QA_CHECKLIST.md) for recorded results and
[`blocker.md`](../../blocker.md) for unverified items.

## Commands

From `package.json` (Node.js `^22.12.0 || >=24`, `npm ci`):

| Command | What it checks |
|---|---|
| `npm test` | `node --test --test-concurrency=1 tests/*.test.mjs` — all unit/integration/API/migration/local-`workerd` and Chromium browser suites, sequential to avoid DevTools contention |
| `npm run test:e2e` | `node --test --test-concurrency=1 tests/e2e/*.test.mjs` — isolated real-browser MHS ORBS journey |
| `npm run verify:build` | Legacy Pages `dist/` build plus `scripts/check-build-artifact.mjs` (base `/Business-and-Finance-Club/`) |
| `npm run build:cloudflare` | Unified Cloudflare default-mode build |
| `npm run build:cloudflare:staging` | Unified Cloudflare staging-mode build (requires `SANDBOX_STAGING_*` variables) |
| `npm run build:cloudflare:production` | Unified Cloudflare production-mode build (requires `SANDBOX_PRODUCTION_*` variables) |
| `npm run check:sandbox-artifact` | Validates the unified Cloudflare artifact (base `/`, separate from `dist/`, no backend connector references) |
| `npm run dev:migrate:local` | Local-only Miniflare D1 migration helper (not a test) |
| `npm run benchmark:passwords` / `npm run benchmark:passwords:worker` | Local PBKDF2 timing benchmarks (not deployed-plan CPU proof) |

Build commands never deploy or apply remote migrations.

## Isolated browser verification

`npm run test:e2e` runs the real MHS ORBS browser journey against an isolated,
non-production application instance. It is intentionally separate from the
unit/integration glob in `npm test` and requires Chromium via
`npx playwright install --with-deps chromium`.

## What runs

The harness in `tests/e2e/sandbox-browser-harness.mjs`:

1. Builds the actual Svelte sandbox bundle in production mode. Development
   synthetic identities and hardcoded browser balances are not used.
2. Starts a fresh Miniflare D1 database and applies every migration in order.
3. Loads the real `src/sandbox/worker.js` dependency graph in `workerd`.
4. Initializes an isolated season and a complete test-only academic calendar.
5. Serves the bundle and API through one same-origin local HTTP server so the
   real HttpOnly `sb_session` cookie, CSRF checks, and browser navigation are
   exercised.
6. Launches headless Chromium through `@playwright/test`.

The test-only Worker wrapper has random-token-guarded `/__e2e/outbox` and
`/__e2e/context` routes for reading verification email and the Worker clock. It
also supplies the test email outbox. The
browser Turnstile script and the Worker's outbound Turnstile verifier are
doubles, while registration still performs the real server-side verification
request and fail-closed response handling. Neither test double is present in
the production Worker or production HTML entry.

## Journey and layout coverage

The main browser journey covers:

- public registration and the test verification-link flow;
- sign-in and confirmation that registration did not auto-enroll the member;
- school-code enrollment with the isolated school code `123456`;
- all three saved onboarding stages and resident assignment;
- Home, My Finances, Business, The Economy, and My Profile;
- a real savings transfer, refresh persistence, sign-out, and sign-in again;
- horizontal overflow checks at 320px, 375px, 768px, and 1280px.

`tests/e2e/sandbox-browser-authorization.test.mjs` adds a second real-session
journey for an ordinary member, business owner, employee, steward, teacher, and
a member of another school. It verifies backend denial of cross-member finance
reads, role escalation, unauthorized venture management, and cross-school
access, while allowing owner management and aggregate steward/teacher oversight.
It also opens Home with the ordinary member's real HttpOnly session.

Both tests use authoritative API data; they do not inject a demo balance or a
mock transaction. Savings and ledger assertions wait for their respective
panels independently so a refresh cannot produce a false loading-state failure.

## Commands

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:e2e
```

The `browser` job in `.github/workflows/startover.yml` performs the same steps
on GitHub-hosted Ubuntu and uploads failure artifacts when available. A green
unit suite alone is not evidence that this browser journey passed.

## GitHub Actions

| Workflow | Trigger (on `main` currently) | Actions |
|---|---|---|
| `.github/workflows/startover.yml` | Push/PR to `Startover`, `vibe/mhs-orbs-unified`, and (after PR #5) `main`; `workflow_dispatch` | `npm test`, `npm run verify:build`, `npm run build:cloudflare`, `npm run check:sandbox-artifact`, staging-mode Cloudflare build with placeholder variables, artifact check, and Chromium `npm run test:e2e`. **Checks only; no deployment.** |
| `.github/workflows/static.yml` | Push to `main`; `workflow_dispatch` | `npm test`, `npm run verify:build`, and publish **legacy browser-local `dist/`** to GitHub Pages. **Not the unified MHS ORBS deployment.** |

No GitHub Actions workflow currently deploys MHS ORBS to Cloudflare staging or
production. See [`docs/deployment/environments.md`](../deployment/environments.md).

## Boundaries

This is a local `workerd`/Miniflare integration test, not a deployed Worker,
live Cron run, production D1 migration, or public staging deployment. Live
Cloudflare Turnstile, live Resend delivery, and a live external AI provider
still require their respective credentials and an authorized non-production
deployment. No production data or production resource is used by this harness.
