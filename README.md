# MH Orbs — Business & Finance Club

MH Orbs is the club app under active development. This first working increment is designed for **solo testing with local data**: its established Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio screens remain available, with interactive actions saved in the browser.

## Current local-testing limits

The starter roster, balances, prices, and business ideas are fictional. Changes are stored in the current browser profile only; they do not sync, back up, or reach other members. This static Pages site has no sign-in or access control, and browser storage can be read or changed by anyone using the same browser profile. Do not enter personal or financial information or treat local role switching as real authorization. **Reset local data** restores the initial records while preserving Look Studio settings.

## Run locally

Requirements: Node.js 22.12+ (or 24+) and npm.

```sh
npm ci
npm test
npm run verify:build
npm run dev
```

GitHub Pages remains the primary host, with `/Business-and-Finance-Club/` as the Vite base path. The static workflow builds and tests the canonical root app before publishing the `dist/` artifact.

## Project structure

- `src/` — Svelte shell, product pages, navigation, design system, and Look Studio.
- `app.js` — local state, persistence, routes, and interactive operations.
- `src/features/look-studio/` — appearance settings and saved looks, persisted separately in local storage.
- `scripts/check-build-artifact.mjs` — verifies the Pages base and rejects backend connector references in the published bundle.
- `tests/` — route, local interaction, UI contract, Look Studio, and build-artifact checks.

The current app has no login, connected database, backend service, or remote data API. Shared club functionality can be added in a later, separately planned development increment.
