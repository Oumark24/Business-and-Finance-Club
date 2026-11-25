# MH Orbs QA Checklist

## Current operating mode

MH Orbs is a public, no-login frontend that combines student and club tools with a browser-local finance-learning simulation. Fictional profiles, balances, prices, and activity are separate from the club roster. The club roster starts blank in each browser and accepts public aliases and club roles only; its entries are stored in that browser and are not shared or synced. Browser storage is not secure account storage, and local profile selection is not authentication or access control. Do not enter personal or financial information.

## Verified release

- [x] Deployed commit: `14116e57d340ad5553faf4da6aec5112dd594d8a` (`Prioritize shared scenarios on Overview`), following `475b388` (`Tighten browser-local privacy notice`).
- [x] GitHub Pages workflow `45565654059` completed successfully. The application tests, production build and curated-artifact verification, upload, and deployment steps passed.
- [x] Public Pages URL returned HTTP 200: <https://oumark24.github.io/Business-and-Finance-Club/>.
- [x] Before the release, `npm test` passed 197/197 tests; `npm run verify:build` and `git diff --check` passed.

## Browser checks on the deployed site

- [x] At 390×844 and 1366×900, Overview shortcuts remain near the welcome heading, the shared scenario precedes the fictional balance cards, and both balance cards remain present.
- [x] The live document width matched the viewport at 390px and 1366px on Overview and Admin; no horizontal overflow was found.
- [x] The public learning-simulation notice still says the roster is separate and blank by default, that browser storage is not secure or shared, and that users should not enter private data. The footer still rules out sign-in, shared storage, live prices, banking, and real-money activity.
- [x] The Admin center opened through the local Admin learning profile without sign-in. On desktop and phone, the roster showed `0 entries` and the empty state; no roster records were entered. The page limits the form to a public alias and club role and repeats the privacy/local-storage warning.
- [x] On the phone viewport, Admin tabs, fields, and the add button were at least 44px high; the form stacked without overflow. On desktop, the controls remained visible and the document stayed within the viewport.

## Known design-scan follow-up

A full parsed-page Impeccable scan of the local Admin preview previously reported 41 visual-quality findings and 3 advisory notes, including long text lines, small navigation-group labels, and nested-card patterns. These broader items were not changed in this release; this focused release check is not a clean full-design pass.

## Limits

The browser checks used Playwright, not a physical phone. Other browsers and device-specific safe-area behavior were not independently verified. No backend services or remote data were changed.
