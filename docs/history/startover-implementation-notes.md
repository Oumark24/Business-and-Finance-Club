# NYC Economy Sandbox — implementation notes (Startover branch)

> **Historical record (archived).** Startover-era implementation mapping and
> evidence; preserved for history, **not** current technical authority for
> unified MHS ORBS. See [`../README.md`](../README.md) and
> [`../architecture/application.md`](../architecture/application.md).

Companion to `docs/superpowers/plans/2026-12-18-nyc-economy-sandbox.md` and
`NYC_Economy_Sandbox_Blueprint.md`. Records the mapping from the plan's file
structure to actual repo files and every path/configuration adjustment made
during implementation, with evidence.

## Branch baseline

- Remote base: `origin/main` at `7b261ee03b430cfc99313f6f2d5273e05f7ee2f2`
  (matched the supplied snapshot exactly; no difference to report).
- Branch: remote `Startover` created from that tip; local clean checkout at
  `/home/home/Business-and-Finance-Club-Startover` tracking `origin/Startover`.
- The dirty checkout at `/home/home/Business-and-Finance-Club` was never
  modified, stashed, cleaned, reset, or branch-switched; its uncommitted
  `vite.config.js`, `.cloudflare/`, and `cloudflare.config.ts` were not used
  or imported. Remote `main` was never pushed to or modified.

## Confirmed stack (re-verified on the branch, not assumed)

- Vite 8.3.8, Svelte 5.58, JavaScript ES modules, npm + package-lock.json,
  Node `^22.12.0 || >=24` (local Node v22.23.5).
- Scripts unchanged: `dev`, `build`, `check:artifact`, `verify:build`,
  `preview`, `test` (`node --test tests/*.test.mjs`, node:test, concurrency 1).
  No lint or typecheck script exists; none was claimed.
- Tests live in `tests/*.test.mjs`; sandbox tests follow the same glob with
  `tests/sandbox-*.test.mjs` names. No second test framework was added.
- Root app entries unchanged: `index.html` → `/src/main.js` → `src/App.svelte`;
  Pages base `/Business-and-Finance-Club/`, `dist/` artifact contract enforced
  by `scripts/check-build-artifact.mjs` (unchanged behavior).

## File mapping and path adjustments

| Plan item | Actual path / adjustment |
|---|---|
| `sandbox/index.html` | As planned; separate HTML entry mounting only the sandbox app. |
| `src/sandbox/` tree | As planned: `main.js`, `App.svelte`, `styles.css`, `pages/`, `components/`, `domain/`, `server/`, `worker.js`. |
| Extra `src/sandbox/api-client.js` | Browser fetch helper (adds the dev-only synthetic identity header; production never sends it). |
| Extra `src/sandbox/domain/onboarding.js` | Pure onboarding-gate logic so the lock is testable in Node. |
| Extra `src/sandbox/server/d1.js` | D1 adapter implementing the db port (`batch`/`get`/`all`); local tests use the node:sqlite adapter in `tests/sandbox-test-db.mjs` with the same port. |
| Extra `src/sandbox/server/pulse.js` | Aggregate-only Economy Pulse projection shared by `api.js` and research snapshots (extracted from `api.js`). |
| Extra `tests/sandbox-test-db.mjs` | Shared SQLite test runtime (not matched by the `*.test.mjs` glob, so it is not executed as a test). |
| `migrations/0001_sandbox_core.sql` | As planned, plus two refinements made before any D1 database existed: account-code uniqueness scoped per owner (`UNIQUE(season_id, owner_type, owner_id, code)`) and a `statement_group` column driving statement projections. Members table intentionally has no email column (identity/email policy stays an open owner decision). |
| `migrations/0002/0003/0004` | As planned (economy clock; ventures; research/stewardship). |
| `vite.cloudflare.config.js` | See plugin findings below. |
| `cloudflare.config.ts` | Dedicated non-production development Worker/D1 configuration; see `docs/sandbox-development.md`. |
| `scripts/sandbox-dev-bootstrap.mjs` | Guarded, idempotent development bootstrap using the existing initialization service and synthetic member rows only. |
| `scripts/check-build-artifact.mjs` | Added `validateSandboxArtifact` and a `--sandbox` CLI mode; existing Pages validation behavior is unchanged. |
| `package.json` | Added devDependency `@cloudflare/vite-plugin` and scripts `build:cloudflare`, `check:sandbox-artifact`. All existing scripts kept byte-identical. |
| `QA_CHECKLIST.md` | Sandbox section appended; historic content untouched. |
| `BLOCKERS.md` | Not created — no unresolved implementation blocker arose; blockers/open decisions are reported in milestone and final reports instead. |

## Cloudflare Vite plugin findings (verified empirically, plugin 2.2.0)

- `@cloudflare/vite-plugin@2.2.0` declares peer support for Vite
  `^7.0.0 || ^8.0.0`, so the official integration supports Vite 8. No
  framework migration was needed and no Wrangler CLI workflow was introduced
  (the plugin is used as a library; Cloudflare project operations remain with
  the `cf` CLI, which created only the dedicated non-production development
  D1 described in `docs/sandbox-development.md`).
- The Worker entry is connected through the plugin `config` callback using
  the `entrypoint` key. The config schema rejects `main`
  ("Unrecognized key: main").
- A custom HTML entry must be a **string** rollup input
  (`input: 'sandbox/index.html'`). Object-form inputs make the plugin treat
  HTML files as Worker module entries and fail with
  `[UNRESOLVED_ENTRY] ... cannot be external`.
- The Cloudflare build therefore serves only the sandbox companion; the root
  MH Orbs app remains exclusively on the GitHub Pages build (the plan made
  including both entries conditional on the Worker serving both).
- `publicDir` is disabled in the Cloudflare config so the root app's PWA
  files (`sw.js`, manifest, icons) are not copied into the sandbox artifact.
- Build output: the plugin emits the worker bundle and static assets under
  `.cloudflare/output/v1/workers/default/` (git-ignored). The sandbox
  artifact check validates `assets/sandbox/index.html` with deployment base
  `/` and no backend-connector references.

## Security and privacy properties implemented

- Production fail-closed: `resolveActor` resolves synthetic identities only
  when `SANDBOX_RUNTIME=development|test`; any other value (including absent)
  yields no actor, and no request header grants access (pinned by tests,
  including forged `x-user-id` and `x-sandbox-test-user` headers in
  production mode).
- Matching-member privacy: members read only their own finances and ledger;
  stewards receive aggregate-only projections; cross-owner reads return 403
  with no balance or journal details (pinned by cross-owner API tests).
- Sensitive operations (season reset/close, treasury policy, balance
  adjustments, approval-dependent actions) return
  `operation_disabled_pending_owner_approval` and mutate nothing; no approval
  matrix was inferred (pinned by stewardship tests).
- Ledger invariants: safe-integer Orbs only; one debit/credit side per line;
  exact per-entry balance; immutable posted records via SQLite triggers;
  atomic posting via the db port's batch primitive; unique idempotency keys
  with duplicate short-circuit before validation (no double-charging on
  retry, including replay after a lost clock update).
- Economy invariants: deterministic season/day/rule/entity event keys;
  policy version locked per simulated day; UTC period math is DST-safe;
  shortfalls become visible arrears instead of negative balances; supply
  identity `ending = opening + issuance − destruction` reconciled in tests.
- Research: notes store immutable data snapshots captured at save time;
  hostile note text is stored verbatim and rendered escaped by Svelte.

## Open owner decisions (intentionally undecided, not blockers for local work)

1. School email versus any invited email (no email column or identity
   provider was provisioned).
2. Whether stewards can view individual member finances or only aggregates
   (stewards are aggregate-only in code until decided).
3. The approval matrix for sensitive operations (all such operations remain
   disabled).

## Cloudflare development resources

A dedicated non-production D1, `nyc-economy-sandbox-dev`
(`db10f037-4ee4-4c5d-ab01-18fea657e3a5`), was created in the selected
development account and migrated through `0013`. No development Worker was
deployed, no public URL or DNS change was made, and no production database,
Worker, secret, paid resource, or production migration was created or changed.
The existing `mh-orbs-club` Worker was left untouched. See
`docs/sandbox-development.md` for startup, bootstrap, reset, and the remaining
real-authentication multi-device blocker.

## Authentication & account management (Startover)

- Real accounts: public self-registration (always `member` role, email
  verification required), username-or-email login, HttpOnly `sb_session`
  cookie sessions backed by D1 (hashed tokens only), logout, expiry,
  revocation, brute-force rate limiting, and no tokens in localStorage.
- Passwords: PBKDF2-SHA256 (Web Crypto); admins never see or choose them.
  Member- and admin-initiated recovery both email the member a single-use,
  expiring reset link; the member chooses the new password.
- Password change requires the current password and revokes other sessions.
- Admin account management: list/search members (never selects
  `password_hash`), role changes, suspend/reactivate (suspension revokes all
  sessions), admin-initiated recovery, and an audit trail
  (`admin_audit_events`). Admins cannot modify their own role/status.
- Identity resolution (`identity.js`): session cookie first; synthetic test
  identities only under `SANDBOX_RUNTIME=test` or explicit dev opt-in, and
  hard-disabled under `ENVIRONMENT=production`.
- Privacy: ledger API pseudonymizes other members' lines (opaque
  `external:<n>` labels + alias, no internal ids) while preserving
  debit/credit/category/statementGroup for statements; research notes,
  comments, and steward actions expose author aliases instead of raw ids.
- Email delivery is a provider abstraction (`test` outbox / `console` dev /
  `resend`); unconfigured delivery fails closed with
  `email_not_configured`. See `docs/sandbox-auth-setup.md` for all environment
  variables and the admin bootstrap procedure.
- Tests: `tests/sandbox-auth-*.test.mjs` cover registration, sessions,
  recovery, authorization/membership, admin, privacy, and crypto
  (42 tests). All run against the real session-cookie path with synthetic
  identities disabled.

## Authentication hardening (independent corrections)

- Worker fetch now adapts raw D1 bindings once before `handleSandboxApi`;
  `createD1Db` is idempotent for existing db ports. The scheduled path remains
  adapted and covered by `tests/sandbox-worker.test.mjs`. Real local `workerd`
  + Miniflare D1 integration coverage is in
  `tests/sandbox-worker-miniflare.test.mjs` (fetch, atomic rate limiting, and
  concurrent reset redemption); deployed production compatibility remains
  unverified.
- Password-reset and email-verification redemption use migration `0006`'s
  per-attempt `redemption_id` compare-and-swap in one atomic batch. A losing
  concurrent request cannot change the password or verification state;
  reset revokes all member sessions. Forced-race tests are in
  `tests/sandbox-auth-atomic.test.mjs`.
- Rate limiting now uses atomic SQL check-and-increment, hashed identifier/IP
  buckets, separate IP limits, registration throttling, and fixed-window
  expiry. Generic recovery/resend responses no longer reset counters. See
  `docs/sandbox-auth-setup.md` for exact limits.
- State-changing requests validate Origin/Referer/Sec-Fetch-Site. Cookie
  mutations require a trusted origin or explicit same-origin fetch marker;
  public auth without a cookie remains available to non-browser clients.
- Email providers require a valid `APP_BASE_URL`; missing/unsafe bases fail
  closed before recovery credentials are issued. Console delivery logs no
  message body or token. The sandbox HTML sets `referrer: no-referrer`.
- PBKDF2 remains at 100000 iterations by default. `npm run benchmark:passwords`
  provides a Node.js benchmark and `npm run benchmark:passwords:worker` measures
  the real module in local `workerd`; neither is a deployed-plan CPU guarantee.
  Target Worker CPU validation remains a deployment requirement.

## Final authentication security corrections

- Successful login now clears only the account's identifier-specific rate-limit
  bucket; the shared IP-only bucket is preserved. Unknown accounts verify
  against a cached valid dummy PBKDF2 hash, while returning the same generic
  invalid-credentials response as incorrect passwords.
- Registration reports provider delivery failure with `emailSent: false` after
  committing the account, supports idempotent retries without duplicates, and
  offers resend recovery. Resend issues a new token before invalidating older
  tokens only after successful delivery; failed delivery removes the new token
  and preserves older links. A two-minute D1 lease coordinates resend and initial
  registration delivery across Worker isolates and expires after a crash. The
  registration UI exposes resend and never claims a failed email was sent.
- Added `tests/sandbox-auth-final-security.test.mjs` for shared-IP preservation,
  dummy-hash verification on both login paths, provider-failure retries, resend
  token invalidation, concurrent resend locking, and expired-lease recovery.

## Shared economy engine (Phase 4)

- Migration `0008_sandbox_engine_reliability.sql` must be applied with the
  earlier sandbox migrations before using the engine. It preserves existing
  rows while adding retryable run claims, failure metadata, policy-linked
  events, directed/settled arrears, supply snapshot fields, policy immutability
  triggers, and asset-balance race protection. No production migration has
  been applied.
- `src/sandbox/server/initialization.js` exports `initializeEconomy`. It is an
  idempotent server-side bootstrap for a fresh season: city Treasury and
  currency-control accounts, policy v1, the UTC clock anchor, and (when
  `openingSupply > 0`) one balanced opening issuance plus its day-zero engine
  event. It does not create member starting allocations. A typical local call
  supplies `db`, `seasonId`, `openingSupply`, `paths`, and `nowUtc`; existing
  season/policy/clock data is never reset. Initialization after processing has
  started without an opening entry is rejected.
- `src/sandbox/server/scheduled.js` processes every active season in order.
  Each day has a D1-backed claim, a locked policy, deterministic event keys,
  atomic ledger/event/snapshot completion, and a monotonic clock update.
  Catch-up is bounded by `maxDaysPerTick` (default 30); the Worker reads
  `SANDBOX_MAX_CATCH_UP_DAYS` to override it. Failed claims can be retried,
  and stale running claims (15 minutes) can be reclaimed. Open arrears are
  retried with their original event key and settle only when funded.
- `GET /api/sandbox/economy/status` and the expanded Economy Pulse expose
  aggregate clock, policy, supply, reconciliation, run, arrears, and member
  setup counts. The Economy page displays the day, New York simulated date,
  policy version, issuance, destruction, and reconciliation state. No
  member-level rows are included.
- `src/sandbox/server/policy.js` provides authorized, immutable future policy
  creation and `GET /api/sandbox/steward/policies` provides read-only history.
  `src/sandbox/server/supply.js` provides authorized audited issuance /
  destruction services. Their mutation HTTP routes remain disabled under the
  existing `operation_disabled_pending_owner_approval` rule; the owner’s
  approval matrix is still undecided.
- Baseline City Market demand remains off by default. No unfunded market
  revenue or automatic member starting Orbs were invented. Venture and member
  initiated ledger operations continue through their existing services.
- Active members missing a starting path or `member-cash` account are reported
  as aggregate `memberSetupIssues`; they are not silently processed and do not
  halt other complete members or seasons. Onboarding must complete that setup
  before those members participate.
- The dedicated development config declares an hourly trigger for
  `worker.js#scheduled`, but no deployed Cron has been verified. The dedicated
  development D1 was created and migrated; no production Cron, Worker, domain,
  secret, or production resource was created or changed.
