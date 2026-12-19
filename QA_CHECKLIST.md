# QA verification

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

Physical iOS and Android devices, real assistive technology, and non-Chromium browser engines have not been certified. Visual checks are measurement-based and do not replace human review. See [`blocker.md`](blocker.md) for the full list of operating constraints.

## NYC Economy Sandbox (Startover branch)

Companion app under `/sandbox/` with a separate Cloudflare build. Root MH Orbs app and its Pages artifact contract are unchanged. Implementation notes: [`docs/sandbox-implementation-notes.md`](docs/sandbox-implementation-notes.md).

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

Not yet verified (recorded honestly, not claimed):

- Real browser rendering of root and `/sandbox/` at phone/tablet/desktop sizes, keyboard-only and screen-reader interaction, and physical-device behavior were not inspected in this environment; the checks above are command-output evidence only and do not replace human review.
- No deployed Cloudflare runtime was tested: no Cloudflare resources have been created; deployment awaits owner approval.
