# MHS ORBS — Authentication, Authorization, and Secrets

**Status:** Implemented and tested locally (unit, local `workerd`/Miniflare D1,
browser E2E). **Pending:** real Resend email delivery, live Turnstile
verification, deployed Worker CPU validation, and hosted staging/production
verification. No real secrets, live provider credentials, public MHS ORBS
Worker, staging deployment, or production deployment have been verified.

This document describes the authentication system in the unified application
(including migrations `0005_sandbox_identity.sql`,
`0006_sandbox_auth_redemption.sql`, and `0007_sandbox_verification_lock.sql`).
See [`docs/development/local-setup.md`](../development/local-setup.md) for the
development/staging resource contract and
[`docs/deployment/environments.md`](../deployment/environments.md) for verified
Cloudflare state.

## Architecture summary

- **Passwords**: PBKDF2-SHA256 via Web Crypto
  (`src/sandbox/server/passwords.js`). Stored format:
  `pbkdf2$sha256$<iterations>$<saltB64>$<hashB64>`. Passwords are never stored
  in plaintext or reversibly encrypted, and administrators can never view or
  choose them.
- **Sessions**: D1-backed (`sessions` table). The raw token exists only in the
  HttpOnly `sb_session` cookie (Secure in production/HTTPS, SameSite=Lax);
  only its SHA-256 hash is stored. Tokens are never stored in localStorage.
  Sessions expire (default 7 days), and are revoked on logout, password
  change (other sessions), password reset (all sessions), and suspension.
- **Atomic email verification & password recovery**: tokens are single-use,
  expiring, and stored only as SHA-256 hashes. Migration `0006` adds a unique
  per-attempt `redemption_id`; the token compare-and-swap, account update, and
  session revocation commit in one D1 batch. A concurrent loser changes no
  account rows and receives `invalid_or_expired_token`.
- **Roles**: `member`, `steward`, `teacher`, `admin` (`memberships.role`).
  Public registration always assigns `member`; the client can never submit a
  role. Steward Room = steward + teacher. Account management = admin.
- **Synthetic test identities** (`x-sandbox-test-user`) are isolated to
  `SANDBOX_RUNTIME=test`, or `SANDBOX_RUNTIME=development` with
  `SANDBOX_ALLOW_SYNTHETIC=true`. They are hard-disabled for production and
  staging runtimes; the staging configuration omits the opt-in.
- **Worker database boundary**: `src/sandbox/worker.js` adapts a raw D1
  binding once for fetch and scheduled requests. `createD1Db` returns an
  existing application db port unchanged, so test adapters are not wrapped
  twice.

## Authorization, school isolation, and privacy (verified in code)

- `src/sandbox/server/authorization.js`: roles are `member`, `steward`,
  `teacher`, and `admin`. `steward`/`teacher` access the Steward Room;
  `admin` accesses account management. `canReadOwner` permits a member to read
  only their own owner records. `requireActiveMembership` loads role/status
  from the database membership row and rejects membership/school mismatches.
- `src/sandbox/server/school-service.js` and `src/sandbox/domain/schools.js`:
  six- or seven-digit school access codes select an isolated school economy;
  account registration does not auto-enroll a member. School-code rotation is
  stewardship-only.
- `src/sandbox/server/privacy.js`: ledger responses pseudonymize other
  members' lines while preserving statement-relevant debit/credit and category
  information; private member financial records are not exposed to stewards
  or unrelated members.
- Business-owner/staff permissions are checked per venture in the business
  services and are separate from club leadership permissions.
- Suspended memberships are rejected globally at the API boundary.
- Secrets remain in Worker secret bindings or ignored local files; no API
  keys, tokens, or credentials are committed to source control or browser
  bundles. `src/sandbox/server/environment.js` fails closed in deployed
  runtimes and reports only missing variable names (`environment_not_ready`).

## Environment variables

| Variable | Purpose | Default / required |
|---|---|---|
| `EMAIL_PROVIDER` | `test` (outbox array), `console` (dev only), or `resend` | required for email delivery |
| `RESEND_API_KEY` | API key for the Resend provider | required when `EMAIL_PROVIDER=resend` |
| `EMAIL_FROM` | Sender address, e.g. `Club <no-reply@example.com>` | required for `resend` |
| `APP_BASE_URL` | Public HTTP(S) application-root URL used in every email link (do not include the `/sandbox` suffix) | required; HTTPS in production |
| `TURNSTILE_REQUIRED` | Require server-side Cloudflare Turnstile verification during registration | `true` in production; optional explicitly enabled development tests |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret, stored only as a Worker secret | required when Turnstile is required |
| `VITE_TURNSTILE_SITE_KEY` | Public Turnstile site key used by the browser build | required for the browser challenge; never the secret |
| `ALLOW_CONSOLE_EMAIL` | Enables metadata-only console delivery in development | `true` required for `console` |
| `AI_REFLECTION_PROVIDER` | `openai-compatible`, `responses`, or the backwards-compatible `generic` HTTP adapter | unset = rules fallback unless a handler/HTTP adapter is configured |
| `AI_REFLECTION_BASE_URL` | Provider endpoint, such as `/v1/chat/completions` or `/v1/responses` | required for HTTP AI reflection |
| `AI_REFLECTION_API_KEY` | Provider credential, stored only as a Worker secret | required for HTTP AI reflection |
| `AI_REFLECTION_MODEL` | Provider model identifier | required for explicit provider modes |
| `AI_REFLECTION_PROVIDER_NAME` | Human-readable provider label returned with feedback | optional |
| `SESSION_TTL_DAYS` | Session lifetime in days (1–365) | `7` |
| `PASSWORD_ITERATIONS` | PBKDF2 iterations (10000–2000000) | `100000`; see benchmark warning below |
| `SANDBOX_RUNTIME` | `test` / `development` / `staging` / `production` runtime marker | unset = synthetic disabled |
| `SANDBOX_ALLOW_SYNTHETIC` | Dev-only synthetic identities opt-in (`true`) | unset = disabled; omitted in staging/production |
| `SANDBOX_ALLOWED_ORIGINS` | Comma-separated additional trusted browser origins | optional; no wildcard |
| `ENVIRONMENT` | `production` or `staging` enables deployed configuration checks and hard-disables synthetic identities | — |
| `SANDBOX_SEASON_ID` | Pin the active season (otherwise the active season is looked up) | optional |
| `SANDBOX_STAGING_*` | Separate staging account, D1, season, app URL, sender, Turnstile site key, cron, and optional AI settings | required for the staging contract; no development/production fallback |

`TURNSTILE_SITE_KEY` is the Worker-side public site-key variable used by the
staging/production configuration. The browser build's `VITE_TURNSTILE_SITE_KEY`
must be supplied at build time as well; neither value is a secret.

## Rate limiting

`src/sandbox/server/rate-limit.js` uses atomic fixed-window database updates;
the check and increment are one SQL statement, so concurrent requests cannot
both pass a stale read. Buckets store SHA-256 hashes of identifiers and IPs,
not passwords, raw tokens, raw account identifiers, or raw IPs.

| Action | Identifier+IP bucket | IP-only bucket | Window |
|---|---:|---:|---:|
| Login | 5 attempts | 20 attempts | 15 minutes |
| Registration (valid input) | 5 attempts | 10 attempts | 1 hour |
| Password recovery | 3 attempts | 10 attempts | 15 minutes |
| Verification resend | 3 attempts | 10 attempts | 15 minutes |

The IP bucket is checked first and prevents identifier rotation from bypassing
the limit. Registration validates input before consuming quota. Generic
recovery/resend responses do **not** reset counters. A successful login clears
only that account's identifier-specific bucket; the shared IP-only bucket is
never erased, so one member cannot reset protection for other members behind
the same IP. All windows expire automatically, so a legitimate member is not
permanently locked out. Cloudflare's
`cf-connecting-ip` is preferred; `x-forwarded-for` is only a local/non-production
fallback and is ignored for production runtimes.

## CSRF and origin protection

`src/sandbox/server/request-security.js` rejects cross-site
`POST`/`PUT`/`PATCH`/`DELETE` requests for public and authenticated routes.
A request carrying `sb_session` must have a trusted `Origin`, or an explicit
`Sec-Fetch-Site: same-origin`/`none` marker. Trusted origins are the request's
own origin, `APP_BASE_URL`, and optional `SANDBOX_ALLOWED_ORIGINS`; no
production domain is hardcoded. Public auth requests without a session cookie
may omit `Origin` for non-browser clients and local tests. HttpOnly, Secure,
and SameSite=Lax cookie attributes remain enabled.

## Email delivery and link safety

Email delivery does NOT work until a provider and a valid `APP_BASE_URL` are
configured. The API fails closed with `email_not_configured` (HTTP 503)
instead of pretending an email was sent. Recovery/resend validate configuration
before account lookup, so known and unknown identifiers receive the same
response when delivery is unavailable.

1. **Resend (recommended for production)**: create a Resend account, an API
   key, and a verified sender domain; set `EMAIL_PROVIDER=resend`,
   `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_BASE_URL` as Worker secrets/vars.
2. **Console (local development only)**: `EMAIL_PROVIDER=console` requires
   `ALLOW_CONSOLE_EMAIL=true`; it logs metadata only, never message bodies or
   tokens. It is blocked when `ENVIRONMENT=production`.
3. **Test provider**: `EMAIL_PROVIDER=test` with an `EMAIL_OUTBOX` array;
   used by automated tests and blocked when `ENVIRONMENT=production`.

Verification and recovery emails always contain a complete link built from
`APP_BASE_URL`; missing, unsafe, or non-HTTPS production bases are rejected
before a recovery credential is issued. Registration commits the account before
attempting delivery; if delivery fails, the response explicitly reports
`emailSent: false` and the member can use resend verification. Retries with the
same idempotency key return the existing account rather than creating a
duplicate. Resend inserts a new token, sends it, and only then invalidates older
tokens; failed delivery removes the new token and leaves older tokens usable.
A two-minute D1 lease serializes resend issuance across Worker isolates and also
coordinates initial registration delivery; concurrent requests receive
`verification_in_progress`, and an expired lease cannot block recovery
permanently. The sandbox HTML includes
`<meta name="referrer" content="no-referrer">` so token-bearing pages do not
leak tokens through referrers. Reset and verification tokens remain
single-use and expiring.

### Provider response contracts

The Resend adapter posts to `https://api.resend.com/emails` with the documented
JSON body and bearer credential. It treats a response as delivered only when
the provider returns a successful JSON response containing a non-empty message
`id`. HTTP 401/403/500, network failures, malformed JSON, and missing ids are
reported as delivery failures without logging the response body, API key, or
token-bearing message. Live delivery still requires a real Resend key and a
verified sender; mocked adapter tests are not a claim of live delivery.

Reflection supports explicit OpenAI-compatible chat-completions and Responses
API request shapes. The request contains only the verified summary facts and
the member's explanation; it does not include account IDs, raw ledger rows, or
credentials. Empty/malformed provider responses and provider failures return a
clearly labeled `verified-record-rules` fallback. The reflection service only
writes a learning record and never executes a financial operation. See
[`../development/testing.md`](../development/testing.md) for the isolated
browser verification boundary.

## Password-hashing performance

The secure default remains **100000 PBKDF2-SHA256 iterations**. Node.js
timings do not establish Cloudflare Workers compatibility. Run either benchmark:

```sh
PASSWORD_ITERATIONS=100000 BENCHMARK_RUNS=3 npm run benchmark:passwords
PASSWORD_ITERATIONS=100000 BENCHMARK_RUNS=3 npm run benchmark:passwords:worker
```

The first command prints Node.js measurements. The second loads the real
`passwords.js` module into local `workerd` through Miniflare and prints
in-runtime measurements; it is still not a deployed-plan measurement. In this
environment the local `workerd` benchmark measured approximately 63 ms for
100000 iterations and 7 ms for 10000 iterations (hash and verify are similar).
Those figures are evidence about this local runtime only. Before deployment,
measure with the target plan's actual CPU limits and leave headroom. If the
plan cannot meet its budget, use an owner-approved dedicated authentication
tier/service or a different plan; do not silently lower iterations or claim
compatibility from either benchmark. The 10000-iteration setting is for fast
tests, not a recommended production downgrade.

## Bootstrapping the first admin

Public registration always creates `member` accounts. To create the first
administrator, either register and verify an account, then run a SQL update
against D1 (example):

```sql
UPDATE memberships SET role = 'admin'
 WHERE member_id = '<member-id>' AND season_id = '<season-id>';
```

or insert an admin member directly with a PBKDF2 hash generated by
`src/sandbox/server/passwords.js` (`hashPassword`). Subsequent role changes
require the admin account-management UI/API and are recorded in
`admin_audit_events`.

## API routes

Public: `POST /api/sandbox/auth/register`, `/verify-email`,
`/resend-verification`, `/login`, `/forgot-password`, `/reset-password`.
Session: `POST /api/sandbox/auth/logout`, `GET /api/sandbox/auth/me`,
`POST /api/sandbox/auth/change-password`.
Admin (role `admin`): `GET /api/sandbox/admin/members`,
`GET /api/sandbox/admin/audit`, `POST /api/sandbox/admin/members/:id/suspend`,
`/reactivate`, `/role`, `/password-reset`.

## Known limitations

- Tests run against an in-memory SQLite adapter implementing the D1-shaped
  db port, a D1-shaped fake binding, and local `workerd`/Miniflare D1 integration
  tests for fetch, atomic rate limiting, and concurrent reset redemption.
  Deployed Cloudflare production compatibility has NOT been verified.
- Real Worker CPU viability of PBKDF2 is unverified; use the benchmark and a
  target-runtime measurement before deployment.
- The Resend adapter is tested against mocked provider responses, including
  invalid credentials, malformed responses, and network failures. Live delivery
  remains unverified without a real API key and verified sender.
- Live Cloudflare Turnstile and external AI provider responses likewise remain
  unverified without their credentials. The rules-based AI fallback is labeled
  and cannot modify financial records.
- Development/staging resource identifiers are configuration, not proof of a
  current remote migration or deployment. No staging or production MHS ORBS
  Worker, D1 migration, or Cron execution has been verified; real multi-device
  authentication and any public endpoint still require separate owner approval
  and configuration; see
  [`docs/deployment/environments.md`](../deployment/environments.md).
