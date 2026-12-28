# NYC Economy sandbox — MH ORBS design adaptation

> **Historical record (archived).** Written during the Startover-era
> companion-app work. It is preserved for implementation history, **not** as
> current product or technical authority for unified MHS ORBS. See
> [`../README.md`](../README.md), [`../../PRODUCT.md`](../../PRODUCT.md), and
> [`../architecture/application.md`](../architecture/application.md).

## Scope and recovery

- Branch: `Startover` only. `main` is a read-only design reference and was not changed.
- Starting commit: `dfaa2d55a2588b84fba3164b094947c5c6d6346d`.
- Pre-design recovery bundle: `/tmp/nyc-economy-pre-design-dfaa2d55a2588b84fba3164b094947c5c6d6346d.bundle`.
- This is a presentation-only adaptation. No Worker, D1 migration, API, authentication, authorization, economic rule, or financial calculation was changed.

## Design transfer

The sandbox now reuses the existing root MH ORBS CSS modules for tokens, base styles, shell, components, pages, responsive rules, motion, and accessibility. It retains NYC Economy branding, routes, Orb terminology, shared-economy framing, private member finances, aggregate-only stewardship, ownership consent, research snapshots, and disabled sensitive operations.

The shared visual language includes the midnight-navy canvas, layered surfaces, Manrope/DM Sans typography, warm-gold actions, grouped icon navigation, panels, KPI/receipt patterns, tabular financial figures, visible focus, and responsive drawer/bottom navigation. OS light/dark adaptation uses the existing `system-mode.js` utility.

## Changed files

- `sandbox/index.html` — sandbox document classes, theme color, and color-scheme metadata.
- `src/sandbox/main.js` — shared visual module imports and existing system-mode integration.
- `src/sandbox/styles.css` — sandbox adaptation of the shared design system; obsolete standalone theme rules removed.
- `src/sandbox/App.svelte` — shared shell, grouped navigation, accessible mobile drawer and bottom navigation.
- `src/sandbox/components/PageHeading.svelte` — reusable shared page heading.
- `src/sandbox/components/TransactionReview.svelte` — shared review panel and actions; confirmation behavior retained.
- `src/sandbox/features/finances/StatementTabs.svelte` and `TransactionDetail.svelte` — shared statement tabs, panels, and journal table presentation.
- `src/sandbox/features/onboarding/OnboardingFlow.svelte` — shared onboarding surfaces and forms; stage logic and focus IDs retained.
- `src/sandbox/pages/OverviewPage.svelte`, `FinancesPage.svelte`, `MarketPage.svelte`, `EconomyPage.svelte`, `ResearchPage.svelte`, and `StewardRoomPage.svelte` — shared headings, panels, metrics, and financial presentation.
- `src/sandbox/pages/auth/AdminMembersPage.svelte` — shared restricted heading and responsive table presentation. Other auth pages inherit the shared auth/control styles.

## Verification evidence

- `npm test`: **706 passed, 0 failed, 0 skipped** on the frozen implementation.
- `npm run verify:build`: passed, including the root Pages artifact check.
- `npm run build:cloudflare` and `npm run check:sandbox-artifact`: passed; sandbox and root artifacts remain separate.
- `git diff --check`: passed.
- Chromium rendered audit covered Overview, Finances, Market, Economy, Research, Onboarding, Login, and Steward Room at 320, 360, 390, 768, 1024, 1280, and 1440px where applicable: no horizontal document overflow was found. Statement tabs, transaction review, mobile drawer, Escape/focus restoration, reduced motion, and light mode were exercised.
- Firefox reduced-motion, delayed-render captures were inspected for the major routes at 390px and Overview at 1280px. Physical-device and real assistive-technology certification were not performed.
- The anonymous `/api/sandbox/auth/me` 401 response is the existing expected session probe, not a new application error.

## Rollback

Immediately after the redesign commit, run:

```sh
git revert --no-edit HEAD
```

If later commits exist, revert the redesign commit by its SHA instead. To recover the exact pre-design state without a revert, use the recovery bundle named above or restore commit `dfaa2d55a2588b84fba3164b094947c5c6d6346d` on `Startover`. No database migration or data restoration is required. Do not push or deploy this experiment without explicit owner approval.
