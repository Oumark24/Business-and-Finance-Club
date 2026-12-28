# MHS ORBS — Known Limits, Open Decisions, and Verification Boundaries

**Status:** Current for unified `main` (`d83a318`). These are standing limits
and unverified items, not design approvals or proof of deployment.

## Deployment and infrastructure (unverified / pending)

- **No unified MHS ORBS staging or production Worker or D1 database exists.**
  Only a non-production development D1 (`nyc-economy-sandbox-dev`, 45 tables,
  13 applied migrations `0001`–`0013`) and a pre-existing `mh-orbs-club`
  Worker (not verified as a unified MHS ORBS deployment) have been verified.
- GitHub Pages currently publishes the **legacy browser-local** `dist/`
  artifact on pushes to `main`. Public hosting transition to unified MHS ORBS
  is not confirmed complete.
- No GitHub Actions workflow deploys MHS ORBS to Cloudflare staging or
  production. `.github/workflows/startover.yml` runs checks only.
- `cloudflare.config.ts` declares an hourly Cron trigger (`0 * * * *`), but
  **no deployed Cron has been verified**. Local scheduler tests and
  `/cdn-cgi/local/scheduled` are not deployed Cron proof.
- No backups or recovery exports have been verified. Backup/Time Travel
  procedures are planned, not established.

## External services (pending credentials)

- **Email delivery:** the Resend adapter is implemented and mocked-tested,
  but no real Resend key or verified sender is configured. Unconfigured
  delivery fails closed with `email_not_configured` (503); no real member
  email has been sent.
- **Bot protection:** public registration requires bot protection as an
  approved direction, but no provider is selected or configured. Turnstile
  is a candidate. Staging/production config sets `TURNSTILE_REQUIRED=true`,
  yet live Turnstile verification is untested.
- **AI reflection:** optional HTTP adapters exist, but with no external
  provider configured the active behavior is the labeled
  `verified-record-rules` rules fallback. AI never modifies financial
  records. No live external AI provider is configured or verified.
- **PBKDF2 CPU viability:** the default 100000 iterations are verified by local
  Node and local `workerd` benchmarks only, not by a deployed Worker plan.
  Do not silently lower iterations.

## Owner decisions still open

- Final identity/email eligibility policy and bot-protection provider.
- Whether stewards may inspect individual member finances or only aggregate
  data (currently aggregate-only in code).
- Approval matrix for sensitive operations (teacher/two-person confirmations,
  policy/supply changes, season reset/close). Sensitive HTTP mutation routes
  remain fail-closed_pending owner approval; server-side authorized services
  exist for some operations.
- Final monetary-policy, loan, hardship, and business-closure impact
  thresholds. Values in code are configurable implementation assumptions, not
  approved product rules.
- Final production starting-path allocations and season configuration.
- Actual NYC school calendar source/year for hosted use. The leadership
  calendar-import capability is implemented and
  `data/nycps-2026-27-calendar.json` validates locally, but no hosted import
  has been verified.

## Verification boundaries

- Automated tests run against in-memory SQLite, D1-shaped adapters, and local
  `workerd`/Miniflare D1; local Chromium E2E runs against an isolated
  `workerd` instance. Passing tests do **not** prove deployed Cloudflare
  behavior, live Cron, live external services, or production plan limits.
- Physical iOS/Android devices, real assistive technology, and non-Chromium
  browser engines have not been certified.
- No real member accounts, real email delivery, live financial transactions,
  or production data have been processed.

## Legacy browser-local MH ORBS constraints (Deprecated as public product)

The preserved legacy application (`index.html`, `src/main.js`, `app.js`,
`dist/`) remains browser-local with no accounts, backend, shared database, or
cross-device sync. Browser storage is not secure, private, or backed up; local
role selection grants no permissions. GitHub Pages does not apply
repository-configured custom response headers. These constraints do **not**
describe the unified MHS ORBS application.

Historical QA logs, older blocker notes, and Startover-era implementation
records are preserved in [`docs/history/README.md`](docs/history/README.md).
