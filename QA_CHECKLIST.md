# MH Orbs QA Checklist

## What this build is

The repository-root Svelte app is a working local-first solo-testing foundation. It uses fictional sample members, balances, assets, trades, and ideas stored in the current browser. It has no sign-in, shared database, server synchronization, real club workflow, live prices, or real-money activity. Browser storage is not secure account storage or a backup; do not enter personal or financial information.

GitHub Pages uses the project base path `/Business-and-Finance-Club/` and primary URL `https://oumark24.github.io/Business-and-Finance-Club/`.

## Automated verification

- [x] `npm test` — 56 tests passed, 0 failed.
- [x] `npm run verify:build` — Vite production build and artifact validation passed. The artifact uses the GitHub Pages base path and contains no backend connectors.
- [x] Local controller tests cover navigation, browser-local transfers and account moves, savings goals, fictional practice trades, business ideas, sample admin-role edits, reset behavior, and migration from the previous local profile IDs without losing saved balances.
- [x] Build-artifact tests reject backend endpoints, invalid paths, symlinks, and repository-only files from the published artifact.

## Browser preview checks

The freshly built artifact was served at `/Business-and-Finance-Club/` and loaded successfully. Network inspection showed only the local app document and its JavaScript, CSS, and font assets; no backend or external API requests occurred. The browser reported no console errors or warnings.

- [x] Navigated through all eight screens: Overview, Savings, Investing, Business, Activity, Profile, Admin center, and Look Studio.
- [x] Created a fictional savings target and confirmed it remained visible after reloading the page.
- [x] Recorded one fictional fixed-price practice trade and one local business idea; both displayed explicit browser-only success wording.
- [x] Switched between the sample student and admin profiles; Admin center disclosed that local role labels are not authentication or real authorization.
- [x] Saved a named Look Studio preset; the screen stated it was stored in this browser only.
- [x] Checked 390×844, 768×1024, and 1366×900 viewports. No horizontal overflow was found. The mobile More drawer fit within the phone viewport.
- [x] Corrected mobile footer clearance: the fixed bottom navigation no longer covers footer text at the end of the 390px-wide page.

## Limits

These checks used a local browser preview, not the deployed Pages site or a physical phone. Device-specific safe-area behavior and other browsers have not been independently verified. The separate hosted Supabase project, its settings, accounts, and data were not changed.
