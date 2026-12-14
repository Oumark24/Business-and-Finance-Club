# Known limits and operating constraints

Last updated: 2026-12-14

These are standing limits of the approved live product, not open design or approval questions.

## Browser-local only

MH Orbs has no account system, backend, shared database, or cross-device sync. Simulation data, profiles, scenario progress, and the club roster live in the current browser. Browser storage is not secure, private, or backed up; anyone using the same browser profile can read or change it.

Local role selection is a label only and grants no real permissions. The roster is separate from fictional simulation profiles and starts blank.

## Reset coverage

Reset is available to student profiles from **Overview → Edit setup → Profile and data options → Reset this browser’s data**. It preserves saved scenario plans and Look Studio settings. The `test-admin` fixture does not show the student setup card, so it has no reset control.

## No install promotion

The app intentionally provides no install banner, `beforeinstallprompt` interception, Add to Home Screen instructions, or install interstitial. A browser may still expose its own install control; that control is browser-owned. Installing does not sync browser-local data.

## Verification coverage

- Automated checks use headless Chromium on Linux, including phone-sized viewports and injected safe-area values.
- Physical iOS and Android devices, real assistive technology, and other browser engines have not been certified.
- Visual checks are measurement-based; human review of rendered screens is still recommended before major visual changes.

## GitHub Pages headers

GitHub Pages does not apply repository-configured custom response headers. The live response does not send a project-specific CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy, or COOP policy. Do not claim those headers are active while GitHub Pages remains the host.

## Not real financial activity

Balances, prices, jobs, rent, taxes, investments, and business results are fictional. The app does not process payments, connect to a bank or brokerage, fetch live market data, or provide financial advice.
