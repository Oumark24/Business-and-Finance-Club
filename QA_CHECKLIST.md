# MH Orbs QA Checklist

## Current operating mode

MH Orbs is a public, no-login frontend that combines student and club tools with a browser-local finance-learning simulation. Fictional profiles, balances, prices, and activity are separate from the club roster. The club roster starts blank in each browser and accepts public aliases and club roles only; its entries are stored in that browser and are not shared or synced. Browser storage is not secure account storage, and local profile selection is not authentication or access control. Do not enter personal or financial information.

## Verified release

- [x] Deployed commit: `99e356817f6e512ea9fa606baa3f2d12737188f6` (`Clarify browser-local roster documentation`), following `3ad78cc` (`Separate local simulation profiles from club roster`).
- [x] GitHub Actions Pages workflow `45554565193` completed successfully: build/tests, curated artifact verification, upload, and deployment jobs all passed.
- [x] Public Pages URL returned HTTP 200: <https://oumark24.github.io/Business-and-Finance-Club/>.
- [x] `npm test` — 192 tests passed, 0 failed.
- [x] `npm run verify:build` — production build and artifact validation passed; the output uses `/Business-and-Finance-Club/` and contains no backend connectors.
- [x] `git diff --check` — clean before the release and after the QA document update.

## Browser checks on the deployed site

- [x] Opened the Admin route after selecting the public “Admin view” learning profile; no sign-in was requested.
- [x] At 390×844 and 1366×900, the Admin route showed `0 entries · saved only in this browser · not shared` and the empty-state message. In both viewports, document width equaled viewport width; no horizontal overflow was found.
- [x] The deployed disclosure identifies fictional simulation data, a blank-by-default separate roster, browser-local storage, no sharing/sync, and the warning not to enter personal or financial information. Footer copy also rules out sign-in, shared storage, live prices, banking, and real-money activity.
- [x] The focused regression suite for the shell and populated-roster reload passed 2/2. It verifies that after an alias is added, the roster remains separate from simulation, scenario, and Look Studio storage and the persistent status does not claim the roster remains blank.

## Known design-scan follow-up

A full parsed-page Impeccable scan of the local Admin preview reported 41 visual-quality findings and 3 advisory notes, including long text lines, small navigation-group labels, and nested-card patterns. These broader design items were not changed in this roster/copy increment; this scan is not a clean design pass.

## Limits

The browser checks used Playwright, not a physical phone. Other browsers and device-specific safe-area behavior were not independently verified. No backend services or remote data were changed.
