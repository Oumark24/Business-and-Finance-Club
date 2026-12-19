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

Companion app under `/sandbox/` with a separate Cloudflare build. Root MH Orbs app and its Pages artifact contract are unchanged.

Verified at branch commits `9b567bb` (Task 1), `1de51a3` (Task 2), and the Task 3 commit:

- Baseline before sandbox work: `npm test` — 413 tests passed, 0 failed (exit 0).
- `node --test tests/sandbox-*.test.mjs tests/build-artifact.test.mjs` — 39 tests passed, 0 failed (entry/build boundary, integer-Orb ledger domain, SQLite ledger integration, Worker identity/authorization/API).
- `npm run verify:build` — Pages build and exact artifact check passed (base `/Business-and-Finance-Club/`, `dist/`).
- `npm run build:cloudflare` + `npm run check:sandbox-artifact` — separate Cloudflare build passed; sandbox entry at `/sandbox/`, Worker bundle emitted, deployment base `/`, output separate from `dist/`.
- `git diff --check` — clean.
- Privacy/authorization tests pin: production requests fail closed (401) even with forged identity headers; a synthetic member reads only their own finances; steward views are aggregate-only; non-stewards cannot call steward endpoints; sensitive operations return disabled responses without mutating state.
- Not yet verified: real browser rendering of `/sandbox/` at phone/tablet/desktop sizes, real assistive technology, and any deployed Cloudflare runtime (no Cloudflare resources have been created; deployment awaits owner approval).
