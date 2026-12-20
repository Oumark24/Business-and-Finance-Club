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

## NYC Economy Sandbox companion limits

- Hosted Phase 4 run `50573217397` remains unresolved: 588 tests ran with three browser/onboarding failures. It was not manually rerun during the Phases 5–8 mission and must not be described as passed.
- Migrations `0009_sandbox_financial_integrity.sql`, `0010_sandbox_onboarding.sql`, and `0011_sandbox_audit_integrity.sql` are local files only; no production D1 migration has been applied.
- No deployed Worker, D1, Cron, email provider, or production identity flow has been verified. Local SQLite and Miniflare/workerd checks are not production proof.
- The authorized reversal service exists, but no public reversal route is enabled while the owner’s sensitive-operation approval matrix is undecided. Season reset/close, policy mutation, balance adjustment, and approval-dependent operations remain disabled.
- Owner decisions still required: school-email versus any invited email; whether stewards may see individual member finances; and which actions require teacher or second-person approval.
- Configurable starting-path defaults in `src/sandbox/server/initialization.js` require season review before live use. Baseline City Market demand remains disabled because it is not implemented.
- Browser/preview and physical assistive-technology coverage must be recorded separately; no physical-device or screen-reader certification is claimed.

## Autonomous correction cycle (Phases 4–8)

- Forward-only migrations `0012_sandbox_ledger_corrections.sql` and `0013_sandbox_ownership_consent.sql` are local files only. They add canonical request/metadata evidence, reconciliation/repair audit records, and append-only ownership consent records. Existing ledger, ownership, note, and user rows are preserved; legacy rows without canonical payloads remain unknown and fail closed on ambiguous replay rather than being backfilled or guessed.
- Venture creation now requires an idempotency key and uses server-generated venture IDs. The former unilateral equity route is replaced by the ownership-grant consent flow; existing `venture_owners` rows are not rewritten by migration.
- Scheduled reconciliation records timestamped results and pauses only the affected season on cache mismatch. Repair is an authorized, atomic server service with audit and post-rebuild verification; no public repair route is enabled while the sensitive-action approval matrix remains undecided. Reconciliation evidence is bounded to prevent evidence-write failures. The controlled out-of-band procedure is to invoke `repairBalanceCache` from an authorized server/operator context with an active steward, teacher, or administrator membership in the affected season; it records the pre-repair result, rebuilds and audits in one batch, then verifies reconciliation. Do not use a browser or direct SQL to repair the cache.
- Reversal and balance-repair services remain unreachable through public routes. Legacy entries without complete canonical request evidence cannot be replayed safely and return `idempotency_conflict`.
- Once `onboarding_progress` exists, protected member routes require all three onboarding stages. Members must use the onboarding flow; synthetic test identities remain confined to authorized test runtimes.
- Economy Pulse labels period metrics separately from point-in-time snapshots. Research references use opaque handles and immutable snapshots; ambiguous cash-flow projections are shown as explicit errors rather than invented totals.
- Research note/comment submission guards are client-side; server-side idempotency for those non-financial writes is not implemented in this correction cycle.
- Hosted Phase 4 run `50573217397` remains historically unresolved and was not manually rerun. New automatic verification must be reported separately. No deployed Worker, D1, Cron, email, identity, physical-device, Firefox, or real assistive-technology certification is claimed.
- Owner decisions remain open for email eligibility, steward visibility into individual member finances, teacher/second-person approvals, and production starting-path defaults. Baseline City Market demand remains disabled.
