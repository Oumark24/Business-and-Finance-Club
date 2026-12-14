# QA verification

Last checked: 2026-12-13

## Live deployment checked for this pass

- Live site: <https://oumark24.github.io/Business-and-Finance-Club/>
- Deployment verified: commit `baa18f6552a645a3a6af510807ba42581eb14ade`, GitHub Actions run [49190074653](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/49190074653) — completed successfully.
- The live page returns HTTP 200 with the expected title, manifest link, icons, and `robots: noindex, nofollow`.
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

- Focused documentation checks: `admin-copy`, `shared-scenario-overview`, `design-system`, `nav-gestures`, and `pwa` — 48 tests passed, 0 failed.
- `tests/mobile-savings-geometry.test.mjs` run alone — 41 tests passed, 0 failed.
- `npm run verify:build` — build and artifact check passed.
- `git diff --check` — clean.

A full local `npm test` run reported 390 passed and 5 failed. All five failures were in `tests/mobile-savings-geometry.test.mjs` and came from headless Chromium failing to expose DevTools during startup in that long run, not from product assertions. The same file passed completely when rerun alone, and the Pages workflow runs the suite on a fresh CI runner.

## Standing limits

Physical iOS and Android devices, real assistive technology, and non-Chromium browser engines have not been certified. Visual checks are measurement-based and do not replace human review. See [`blocker.md`](blocker.md) for the full list of operating constraints.
