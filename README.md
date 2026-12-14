# MH Orbs — Business & Finance Club

MH Orbs brings student and club tools together with a local finance-learning simulation. Its established Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio screens remain available, with simulation actions saved in the browser.

## Documentation

Current documents:

- [`PRODUCT.md`](PRODUCT.md) — stable product purpose and constraints.
- [`SCOPE.md`](SCOPE.md) — detailed agreement, current state, and open decisions.
- [`DESIGN_RULEBOOK.md`](DESIGN_RULEBOOK.md) — highest-level visual authority.
- [`DESIGN_DECISIONS_60.md`](DESIGN_DECISIONS_60.md) — recorded owner design answers.
- [`DESIGN.md`](DESIGN.md) — implementation guidance for the design system.
- [`blocker.md`](blocker.md) — open owner decisions and environment limits.
- [`QA_CHECKLIST.md`](QA_CHECKLIST.md) — dated verification evidence log.
- [`docs/README.md`](docs/README.md) — full documentation index.

Historical records live in [`docs/archive/`](docs/archive/): the completed build queue (`TODO.md`), the 2026-12-02 source audit (`PROJECT_AUDIT.md`), and the superseded working progress log (`PROJECT_PROGRESS.md`). They are kept for traceability and are not current instructions.

## Current local learning-simulation limits

Fictional profiles, balances, prices, and activity belong to the learning simulation, not the club roster. The roster is separate, starts blank in each browser, and accepts only public aliases and club roles. Roster entries stay in that browser; nothing syncs or reaches other members. This static Pages site has no sign-in or access control, and browser storage is not secure account storage: anyone using the same browser profile can read or change it. Local role selection does not grant real permissions. Do not enter personal or financial information. **Reset simulation data** restores the initial simulation while preserving saved scenario plans and Look Studio settings.

The reset confirmation matches the tested behavior: **Reset simulation data** clears both the simulation store and the separate roster key, with cancel keeping both stores. Failure-injection coverage is in place (`tests/controller-navigation.test.mjs`): if browser storage refuses removals, the reset reports exactly what was cleared and what was refused, never overwrites surviving records, and keeps protected mode until the simulation key actually clears.

## Required student onboarding

Student practice profiles must complete and save the five-stage setup—Welcome, Personalization, Goals and interests, Preferences, and Review—before opening any portal page beyond Overview. While the active profile is incomplete, onboarding stays in a native modal dialog; Escape cannot dismiss it and there is no Skip action. The `test-admin` fixture bypasses student setup.

Setup asks for a nickname or pseudonym and learning choices, NYC borough/neighborhood interests, career lenses, and appearance preferences. Progress and drafts are tied to the active fictional profile in this browser and can be resumed. It does not ask for legal identity, contact details, an exact address, or personal financial details. If browser storage rejects or cannot confirm a save, the interface marks the draft unsaved and offers a retry; the profile remains gated until completion is confirmed in local storage. Unsaved choices last only for the current visit. Browser data is not secure or synced across devices.

## Run locally

Requirements: Node.js 22.12+ (or 24+) and npm.

```sh
npm ci
npm test
npm run verify:build
npm run dev
```

The `npm test` script runs test files sequentially because multiple suites launch real headless Chromium; this avoids DevTools target contention on CI runners without skipping browser coverage.

GitHub Pages remains the primary host, with `/Business-and-Finance-Club/` as the Vite base path. The static workflow builds and tests the canonical root app before publishing the `dist/` artifact.

## Project structure

- `src/` — Svelte shell, product pages, navigation, design system, and Look Studio.
- `app.js` — local state, persistence, routes, and interactive operations.
- `src/features/look-studio/` — appearance settings and saved looks, persisted separately in local storage.
- `scripts/check-build-artifact.mjs` — verifies the Pages base and rejects backend connector references in the published bundle.
- `tests/` — route, local interaction, UI contract, Look Studio, and build-artifact checks.

The current app has no login, connected database, backend service, or remote data API. The roster editor stores aliases and roles only in this browser; shared club records require a future, separately planned backend increment.

## Open MH Orbs

MH Orbs is a GitHub Pages web app, not a native iOS or Android app. Open it in your mobile browser; the app does not show install banners or instructions. If your browser provides its own install or **Add to Home Screen** control, that control is browser-owned and installing does not sync browser-local learning data between browsers or devices. Do not enter personal or financial information.
