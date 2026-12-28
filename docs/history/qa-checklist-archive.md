# QA verification (archived)

> **Historical record (archived).** Legacy MH Orbs and Startover-era QA logs.
> These results do **not** verify the unified MHS ORBS application. Current
> verification is in [`../../QA_CHECKLIST.md`](../../QA_CHECKLIST.md) and
> limits in [`../../blocker.md`](../../blocker.md).

Last checked: 2026-12-14

## Live deployment checked for this pass

- Live site: <https://oumark24.github.io/Business-and-Finance-Club/>
- Deployment verified: commit `934f924`, GitHub Actions run [49198269360](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/49198269360) — completed successfully.
- The live deployment workflow completed successfully and published the verified `dist/` artifact.
- Browser chrome uses navy `#080d18` in dark mode and `#f2f2f7` in light mode. There is no pure-black theme and no install UI.

## Verified product state

- Routes: `overview`, `cash-flow`, `savings`, `investing`, `business`, `activity`, `profile`, `look-studio`, and `admin`. Unknown or repeated `page` values fall back to Overview.
- Navigation: persistent side navigation on wide screens; mobile overlay drawer with a labeled top-left toggle, labeled **Close menu**, outside-tap/Escape/destination dismissal, and a bottom bar with Home, Savings, Invest, and Activity only.
- Onboarding: five required stages for student practice profiles, profile-scoped progress, fail-closed route access, and a `test-admin` bypass.
- Appearance: 14 Look Studio presets; default solid-first Minimalism; Liquid Glass is optional; dark, light, and system modes; page-level overrides merge over global preferences.
- Reset: **Overview → Edit setup → Profile and data options → Reset this browser’s data**; saved scenario plans and Look Studio settings are preserved.
- Roster: separate browser-local store that starts blank and accepts public aliases and club roles only. Roles are labels, not permissions.
- Install behavior: no install banner, `beforeinstallprompt` interception, Add to Home Screen instructions, or install interstitial. Browser-owned install controls remain outside the app.
- Data: no login, backend, shared database, remote API, real money, live market feed, or cross-device sync.

## Automated checks

The Pages workflow runs the repository test suite and `npm run verify:build` before publishing `dist/`. The deployment verified above completed successfully.

On this tree:

- `npm test` — 413 tests passed, 0 failed.
- `npm run verify:build` — build and artifact check passed.
- `git diff --check` — clean.

## Standing limits

Physical iOS and Android devices, real assistive technology, and non-Chromium browser engines have not been certified. Visual checks are measurement-based and do not replace human review. See the archived operating constraints below and [`../../blocker.md`](../../blocker.md) for current limits.

## NYC Economy Sandbox (Startover branch)

Companion app under `/sandbox/` with a separate Cloudflare build. Root MH Orbs app and its Pages artifact contract are unchanged. Implementation notes (archived): [`startover-implementation-notes.md`](startover-implementation-notes.md).

Baseline before sandbox work: `npm test` — 413 tests passed, 0 failed (exit 0) at base `7b261ee`.

Verified on `Startover` (Tasks 1–7 commits `9b567bb`, `1de51a3`, `4977f12`, `458225f`, `b9f6aea`, `fafefcc`, `d5a956e`):

- `node --test tests/sandbox-*.test.mjs tests/build-artifact.test.mjs` — 77 tests passed, 0 failed (entry/build boundary, integer-Orb ledger domain, SQLite ledger integration, Worker identity/authorization/API, economy clock, statements, onboarding, ventures, research, stewardship).
- `npm run verify:build` — Pages build and exact artifact check passed (base `/Business-and-Finance-Club/`, `dist/`).
- `npm run build:cloudflare` + `npm run check:sandbox-artifact` — separate Cloudflare build passed; sandbox entry at `/sandbox/`, Worker bundle emitted, deployment base `/`, output separate from `dist/`.
- `npx @sveltejs/mcp svelte-autofixer` — no issues on any sandbox Svelte component (Svelte 5.58).
- `git diff --check` — clean at every task commit.
- Preview serving checks (curl against `npm run preview` and `vite --config vite.cloudflare.config.js`):
  - Root app serves MH Orbs at `/Business-and-Finance-Club/` (title and mount unchanged).
  - Sandbox serves the NYC Economy Sandbox entry at `/sandbox/` (HTTP 200, correct mount and module script).
  - Sandbox API fails closed on the dev server: HTTP 401 both without identity and with a forged `x-sandbox-test-user` header (no local runtime configured).
- Privacy/authorization tests pin: production requests fail closed even with forged identity headers; a synthetic member reads only their own finances and ledger; steward views and audit payloads are aggregate-only with no member identifiers or balances; non-stewards cannot call steward endpoints; sensitive operations return disabled responses without mutating state; duplicate idempotency keys never double-post; replay after a lost clock update posts no duplicates.

Full-suite result on the final branch: `npm test` — 480 tests, 479 passed, 1 failed. The single failure was `tests/mobile-savings-geometry.test.mjs` → "budget-stress jump keeps the monthly-bills slider clear of fixed mobile navigation", a `connectToPage` DevTools timeout (34.6s) in the pre-existing root-app browser suite. Rerunning that file in isolation: 41 passed, 0 failed — a flaky browser-connection timeout under full-suite load, not a sandbox regression (no root app code or that test was modified on this branch; the same file passed in the 413-test baseline run).

### Responsive-overlap DevTools diagnosis and fix (commit `47601c2`)

Reported symptom: `tests/responsive-overlap.test.mjs` failed before its responsive assertions with `no DevTools targets`.

Evidence gathered (Chromium 154.0.8037.97, Linux Mint, 4 vCPU):

- Chromium **launches** and prints its DevTools endpoint in every run; the test log now records `Chromium launched at http://127.0.0.1:<port>`.
- `/json/list` **returns HTTP 200 with 4 targets** (`background_page`, `page`, `browser_ui`) whenever it succeeds — including under CPU and disk I/O load and while the full suite runs concurrently. Probes polling from endpoint appearance saw a page target within ~150–250 ms, never an empty list.
- Every observed failure occurs during DevTools setup, **before any page navigation**, so app behavior cannot be the cause. Failures are load-dependent test setup: under heavy load the first `/json/list` fetch can return a transiently empty/non-OK response or fail outright while Chromium's targets are still starting, and `connectCdp` treated that first response as final.
- The test passes consistently in isolation and in three consecutive full `npm test` runs; under additional concurrent browser load it failed at several setup stages (endpoint wait, fetch), confirming setup timing rather than app behavior.

Fix (test setup only, no assertion or app code changed): `connectCdp` now retries `/json/list` within the existing 10 s deadline (100 ms interval, 2 s per-attempt timeout) until a page target appears, and logs the launch origin, returned targets, and — on final failure — the last HTTP status and body.

Results at commit `47601c2e248360b0e03e579cb34d05ba5a593464`:

- `node --test tests/responsive-overlap.test.mjs` — 1 passed, 0 failed; log: `Chromium launched at http://127.0.0.1:32837; /json/list returned 4 targets (background_page,page,browser_ui)`.
- `npm test` — **480 tests, 480 passed, 0 failed (exit 0)**; responsive-overlap passed (test 324) with the same launch/list log.
- `npm run verify:build` — Pages build and exact artifact check passed.
- `git diff --check` — clean.

Not yet verified (recorded honestly, not claimed):

- Real browser rendering of root and `/sandbox/` at phone/tablet/desktop sizes, keyboard-only and screen-reader interaction, and physical-device behavior were not inspected in this environment; the checks above are command-output evidence only and do not replace human review.
- No deployed Cloudflare runtime was tested: no Cloudflare resources have been created; deployment awaits owner approval.

---

## Sandbox Startover — authentication & account management

Results at commit `6d26412` (branch `Startover`; main untouched):

- `node --test tests/sandbox-auth-*.test.mjs` — 42 new auth tests passed
  (registration 9, sessions 10, recovery 9, authorization/membership/admin/
  privacy 9, crypto/isolation 5), exercising the real session-cookie path
  with synthetic identities disabled and the test email outbox.
- `npm test` — **522 tests, 522 passed, 0 failed (exit 0)**. This includes
  all pre-existing sandbox, ledger, economy, research, stewardship, and
  frontend suites; `tests/controller-navigation.test.mjs` passes under
  `npm test` (4 GB heap). Note: running that file directly with the default
  2 GB heap OOMs at teardown both before and after these changes — a
  pre-existing environment limitation, not a regression.
- `npm run verify:build` — Pages build and artifact check passed.
- `npm run build:cloudflare` + `npm run check:sandbox-artifact` — Cloudflare
  sandbox bundle built and artifact check passed.
- `git diff --check` — clean.
- All new/changed Svelte files pass `npx @sveltejs/mcp svelte-autofixer`
  (Svelte 5.58) with zero issues.

Not yet verified (recorded honestly, not claimed):

- No real Cloudflare D1/Worker runtime test: tests use an in-memory SQLite
  adapter implementing the D1-shaped db port. Production D1 compatibility
  is not claimed.
- Real email delivery is untested: no email provider credentials exist.
  Unconfigured delivery fails closed with `email_not_configured` (503).
  Setup: `docs/sandbox-auth-setup.md`.
- PBKDF2 at the 100000-iteration default may exceed Workers free-tier CPU
  limits; `PASSWORD_ITERATIONS` can be tuned (min 10000).
- No deployment or Cloudflare resource changes were made; these await
  separate owner approval.

---

## Sandbox Startover — authentication hardening corrections

Results at commit `5b6645b` (branch `Startover`; main untouched):

- `node --test tests/sandbox-auth-*.test.mjs tests/sandbox-authz-membership.test.mjs` — **61 passed, 0 failed**.
- `node --test tests/sandbox-worker.test.mjs tests/sandbox-worker-miniflare.test.mjs` — **7 passed, 0 failed**, including real local `workerd` + Miniflare D1 fetch, atomic rate-limit, and concurrent password-reset tests.
- `node --test tests/sandbox-*.test.mjs` — **130 passed, 0 failed**.
- `npm test` — **548 tests, 548 passed, 0 failed (exit 0)**.
- `npm run verify:build` — Pages build and artifact check passed.
- `npm run build:cloudflare` — Cloudflare sandbox build passed.
- `npm run check:sandbox-artifact` — sandbox artifact check passed.
- `git diff --check` — clean.
- `npm run benchmark:passwords` and `npm run benchmark:passwords:worker` — completed; local Node and local `workerd` measurements are documented in `docs/sandbox-auth-setup.md` and are not deployed-plan CPU claims.

Not yet verified (recorded honestly, not claimed):

- No deployed Cloudflare production Worker/D1/plan test was performed. Local `workerd` and Miniflare D1 tests verify the actual local runtime adapter and SQL paths, not a deployed production environment.
- Actual email delivery remains untested without provider credentials; unconfigured delivery fails closed.
- PBKDF2 target-plan CPU viability remains unverified. The secure 100000-iteration default was not silently weakened; target-plan measurement and owner-approved deployment configuration are still required.
- No deployment or Cloudflare resource changes were made.

---

## Sandbox Startover — final authentication security review

Results at commit `6be25da` (branch `Startover`; main untouched):

- `node --test tests/sandbox-auth-*.test.mjs tests/sandbox-authz-membership.test.mjs` — **67 passed, 0 failed**.
- `node --test tests/sandbox-*.test.mjs` — **136 passed, 0 failed**.
- `node --test tests/sandbox-worker.test.mjs tests/sandbox-worker-miniflare.test.mjs` — **7 passed, 0 failed**, including local `workerd` + Miniflare D1 integration.
- `npm test` — final clean rerun: **554 passed, 0 failed (exit 0)**. An earlier run had one unrelated transient DevTools connection failure in `budget-stress jump`; that exact test passed in isolation, and the complete rerun passed cleanly.
- `npm run verify:build` — passed.
- `npm run build:cloudflare` — passed.
- `npm run check:sandbox-artifact` — passed.
- `npx @sveltejs/mcp svelte-autofixer src/sandbox/pages/auth/RegisterPage.svelte --svelte-version 5.58.0` — zero issues.
- `git diff --check` — clean.

Not yet verified (recorded honestly, not claimed):

- No deployed Cloudflare production Worker/D1/plan test was performed. Local `workerd` and Miniflare D1 tests verify local runtime paths, not a deployed production environment.
- Migration `0007_sandbox_verification_lock.sql` must be applied to D1 before the resend lease is available; no production migration was applied.
- Actual email delivery remains untested without provider credentials; provider failures are handled explicitly and never reported as successful delivery.
- PBKDF2 target-plan CPU viability remains unverified; the password-hashing default was not changed.
- No deployment or Cloudflare resource changes were made.

---

## Sandbox Startover — shared economy engine (Phase 4)

Code verification commit: `3074429` (branch `Startover`; `main` untouched).
A documentation-only QA follow-up does not change application code.

- Targeted local regression command covering economy clock, engine reliability,
  policy, API, Worker, and stewardship suites — **40 passed, 0 failed**.
- `npx @sveltejs/mcp svelte-autofixer src/sandbox/pages/EconomyPage.svelte
  --svelte-version 5.58.0` — zero issues.
- GitHub Actions run `50571964359` for `3074429` — **584 tests, 584 passed,
  0 failed**. The run also passed `npm run verify:build`,
  `npm run build:cloudflare`, and `npm run check:sandbox-artifact`.
  https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/50571964359
- The hosted suite includes `actual D1 applies engine migrations and completes
  a scheduled tick`, using local Miniflare/workerd and the real D1 adapter.
- `git diff --check` — clean.

Not yet verified or intentionally deferred:

- No deployed production Cloudflare Worker/D1/Cron test or production migration
  was performed. Local Miniflare D1 verification is not a deployed-plan claim.
- A deployment-time hourly Cron trigger and `SANDBOX_MAX_CATCH_UP_DAYS` setting
  still require owner-approved Cloudflare configuration.
- Policy and supply-adjustment mutation HTTP routes remain disabled pending the
  owner’s approval matrix; authorized server services and read-only policy
  history are implemented and tested.
- Baseline City Market demand and automatic member starting allocations remain
  off; onboarding must supply member path/cash setup before participation.

---

## Sandbox Startover — Phases 5–8 implementation verification

Code commit: `626ac71db3c7fe6ba3a412a68f4cd57aa8cae705` (branch `Startover`;
`main` untouched). This section supersedes the older onboarding-boundary note
only for this commit; historical entries are preserved.

- `npm test` — **601 passed, 0 failed, 0 skipped** (exit 0; managed local run,
  duration 421674.783 ms). This includes the repository's Chromium/browser
  suites and the new ledger, venture, onboarding, research, and migration tests.
- Focused final regression command covering ledger infrastructure, venture
  integrity, onboarding service/API, migrations, economy clock/reliability,
  API, research, and stewardship — **52 passed, 0 failed**.
- `node --test tests/sandbox-migrations.test.mjs` — **1 passed**, applying all
  migrations `0001` through `0011` in order on a fresh SQLite database.
- `npm run verify:build` — **passed**; root Pages `dist/` artifact and base path
  validated.
- `npm run build:cloudflare && npm run check:sandbox-artifact` — **passed**;
  separate Worker/static artifact validated.
- Svelte autofixer checks on every modified sandbox component — **zero issues
  and zero suggestions**.
- JavaScript `node --check` over sandbox server/domain modules and
  `git diff --check` — **passed**.

Not yet verified or intentionally deferred:

- Hosted GitHub Actions run `50573217397` for Phase 4 remains **unresolved**
  (588 tests, three browser/onboarding failures). It was not manually rerun;
  the new local 601-test pass does not clear that hosted issue.
- No deployed production Worker/D1/Cron test, production migration, real email
  delivery, real member account, or real financial transaction was performed.
  Local SQLite and Miniflare/workerd evidence is not production proof.
- Browser checks were local Chromium checks. Firefox-specific, physical-device,
  and real assistive-technology certification were not performed.
- The authorized reversal service is tested, but no public reversal route is
  enabled while the owner's sensitive-operation approval matrix is undecided.
- Owner decisions remain open for email eligibility, steward visibility into
  individual member finances, and teacher/two-person approval requirements.
- Baseline City Market demand remains disabled and unsupported. Starting-path
  defaults in `DEFAULT_PATH_CONFIG` require season review before live use.

### Hosted verification for commit `2665d6c2b31fcae5798a45abd339da571e5c57ab`

- GitHub Actions run `50646728516` — **success** for the `Startover sandbox
  checks` workflow: `Run tests`, `Verify application build`, `Build Cloudflare
  sandbox`, and `Check sandbox artifact` all passed.
- Hosted test output — **601 passed, 0 failed, 0 skipped** (duration 288453.536 ms).
- Run URL: <https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/50646728516>.
- This is a new automatic run for the Phases 5–8 commits, not a manual rerun of
  unresolved Phase 4 run `50573217397`.

### Autonomous Phases 4–8 correction cycle

Local focused and sandbox verification on the uncommitted correction tree:

- Focused final regression set — **129 passed, 0 failed** across statements,
  ledger corrections/infrastructure, ownership consent, venture integrity, API,
  authorization audit, onboarding service, and Phase 7 corrections.
- Complete sandbox service/route set plus root onboarding-store tests —
  **303 passed, 0 failed, 0 skipped**.
- Changed JavaScript `node --check`, changed Svelte autofixer checks, and
  `git diff --check` — **passed**.
- New regression coverage includes canonical payload conflicts, multi-line
  legacy replay ordering, distribution cash-flow classification, scheduled
  reconciliation/repair audit, ownership consent/concurrency, cross-season and
  privacy boundaries, duplicate research references, onboarding gate, and
  narrow-screen test assertions.

Not yet claimed:

- The full root `npm test` and both build/artifact workflows for this correction
  tree were run by the automatic `Startover sandbox checks` push workflow; local
  results above are not substituted for that hosted evidence.
- Historical Phase 4 run `50573217397` remains unresolved and was not manually
  rerun. Browser, Firefox, physical-device, and real assistive-technology
  certification remain unperformed.
- Automatic correction run `50684523534` completed with **705 passed, 1 failed**.
  The sole failure was `onboarding-responsive.test.mjs` failing to expose a
  Chromium DevTools endpoint. Diagnosis found an over-escaped endpoint regex in
  that test harness; the regex, startup timeout, and exit diagnostics were
  corrected for the next automatic run. This is a test-harness failure, not a
  financial assertion failure.
- Final automatic run [50685225785](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/50685225785)
  at commit `cab366f7cc027580578c3235dac9042d7887a423` — **success**:
  **706 passed, 0 failed, 0 skipped**. `Run tests`, `Verify application build`,
  `Build Cloudflare sandbox`, and `Check sandbox artifact` all passed. This is
  a new automatic run, not a manual rerun of historical Phase 4 run `50573217397`.
- No production migration, deployment, Cloudflare provisioning, real email,
  real member account, or real financial transaction was performed.
