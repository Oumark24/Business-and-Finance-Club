# MHS ORBS isolated browser verification

`npm run test:e2e` runs the real MHS ORBS browser journey against an isolated,
non-production application instance. It is intentionally separate from the
unit/integration glob in `npm test`.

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

The test-only Worker wrapper has a random-token-guarded `/__e2e/outbox` route
for reading verification email. It also supplies the test email outbox. The
browser Turnstile script and the Worker's outbound Turnstile verifier are
doubles, while registration still performs the real server-side verification
request and fail-closed response handling. Neither test double is present in
the production Worker or production HTML entry.

## Journey and layout coverage

The browser test covers:

- public registration and the test verification-link flow;
- sign-in and confirmation that registration did not auto-enroll the member;
- school-code enrollment with the isolated school code `123456`;
- all three saved onboarding stages and resident assignment;
- Home, My Finances, Business, The Economy, and My Profile;
- a real savings transfer, refresh persistence, sign-out, and sign-in again;
- horizontal overflow checks at 320px, 375px, 768px, and 1280px.

The test uses authoritative API data; it does not inject a demo balance or a
mock transaction.

## Commands

```sh
npm ci
npx playwright install --with-deps chromium
npm run test:e2e
```

The `browser` job in `.github/workflows/startover.yml` performs the same steps
on GitHub-hosted Ubuntu and uploads failure artifacts when available. A green
unit suite alone is not evidence that this browser journey passed.

## Boundaries

This is a local `workerd`/Miniflare integration test, not a deployed Worker,
live Cron run, production D1 migration, or public staging deployment. Live
Cloudflare Turnstile, live Resend delivery, and a live external AI provider
still require their respective credentials and an authorized non-production
deployment. No production data or production resource is used by this harness.
