# MH Orbs Product Scope

`PRODUCT.md` defines the product purpose and principles. This document records what the approved app ships and what remains explicitly out of scope.

## Product boundary

MH Orbs is a browser-local learning simulation and club-tools frontend. It uses fictional NYC lives, fictional money, and fictional market activity. It is not an accounting system, brokerage, bank, payroll service, or shared club database.

## Routes and pages

Pages use the query parameter `?page=` with these IDs:

| Page | Route | Purpose |
|---|---|---|
| Overview | `overview` | Balance-first Home, recent activity, area previews, shared scenarios, budget stress test, wallet actions. |
| Monthly cash flow | `cash-flow` | Jobs, career courses, housing, rent, bills, taxes, and manual month advancement. |
| Savings | `savings` | Savings goals, progress, and a contribution planner. |
| Investing | `investing` | Fictional classroom market, practice assets, trades, and portfolio views. |
| Business | `business` | Business planning, monthly P&L, ledger, and untradable drafts. |
| Activity | `activity` | Browser-local simulation activity. |
| Profile | `profile` | Learning profile, setup status, progress, and fictional wealth summary. |
| Look Studio | `look-studio` | Appearance presets, page overrides, and theme controls. |
| Club administration | `admin` | Local roster, aggregate simulation insights, and safety settings. |

`overview` is the default. Unknown or repeated `page` values fall back to Overview.

## Navigation

Desktop and tablet use the persistent side navigation. Mobile uses an overlay drawer that sits above a stationary app shell with a dimming scrim.

- The drawer opens from a horizontal edge swipe or the labeled top-left navigation toggle.
- The swipe band starts inside a safe left margin and may begin up to about 45% of the viewport width.
- The drawer closes with its labeled **Close menu** button, an outside tap, Escape, or a completed destination change.
- The bottom navigation contains Home, Savings, Invest, and Activity. It does not contain a More control.

## Simulation scope

The simulation includes:

- deterministic fictional student lives, opportunities, and life events;
- monthly income, bills, taxes, rent, and manual month advancement;
- jobs, career courses, payroll milestones, and work choices;
- savings goals, contributions, and interest;
- fictional market assets, practice trades, and portfolio accounting;
- rent-versus-buy, mortgage, and property equity models;
- one local business plan with a monthly P&L, ledger, and draft launch;
- a fictional wealth summary;
- a read-only income-drop and cost-increase stress test;
- three shared learning scenarios with profile-specific choices, opportunities, and saved progress.

All values and outcomes are fictional. The app does not fetch live prices or provide financial advice.

## Onboarding and profiles

Student practice profiles must complete and save the five-stage setup before any non-Overview page opens:

1. Welcome
2. Personalization
3. Goals and interests
4. Preferences
5. Review

While a profile is incomplete, the native modal blocks Escape and offers no Skip action. Progress is profile-scoped and resumable. If storage fails, the draft is marked unsaved and routes stay locked. The `test-admin` fixture bypasses student onboarding.

A completed profile can reopen **Edit setup** on Overview. **Profile and data options** provides profile switching, a new practice profile, saved-setup recovery, and **Reset this browser’s data**. Reset preserves saved scenario plans and Look Studio settings.

The separate club roster starts blank, accepts public aliases and club roles only, and never becomes a real participant roster without a secure backend decision.

## Appearance

Look Studio owns appearance after onboarding.

- 14 presets are available. Solid-first **Minimalism** is the default.
- Liquid Glass is an optional preset, not the default.
- Dark, light, and system modes are supported.
- Global choices persist across pages; page-specific overrides stay scoped to their page and merge over global preferences.
- Preferences use the existing local storage key and schema; do not rename IDs or break saved preferences.

## Admin

The Admin page provides:

- a browser-local club roster editor;
- an aggregate-insights panel limited to fictional profiles in this browser;
- local-only safety and settings guidance;
- module descriptions that separate fictional simulation models from real club services.

The roster and insights are not secure authorization and are not shared across devices.

## Data and privacy

- No login, account, backend, shared database, or remote data API.
- No cross-device sync and no real-money movement.
- Browser storage can be read or changed by anyone using the same browser profile.
- Local roles are labels, not permissions.
- Collect no legal names, contact details, student IDs, financial account data, or exact addresses.
- The app provides no install banner or install instructions; browser-owned install controls are outside the app.

## Delivery constraints

- Keep the Svelte 5/Vite architecture and GitHub Pages host.
- Keep `/Business-and-Finance-Club/` as the base path.
- Preserve existing routes, storage contracts, and accessibility behavior.
- Verify changes with `npm test`, `npm run verify:build`, and `git diff --check`.
- Do not add a backend, authentication, live market connection, or real-money feature without a separate approved scope.

## Out of scope

- shared accounts, server-side permissions, and real identity mapping;
- real banking, payments, brokerage, payroll, tax, or rent services;
- live market data or investment advice;
- cross-device sync or shared class analytics;
- install promotion or a native wrapper;
- ranking or comparative student analytics across real participants.

## Startover branch companion (not part of the approved Pages product)

The `Startover` branch additionally contains the NYC Economy Sandbox
companion under `/sandbox/` (see `README.md` and
`docs/sandbox-implementation-notes.md`). It is an isolated educational
simulation with simulated Orbs, a Worker/D1-backed ledger, persistent
onboarding, ventures, research, and aggregate stewardship. Synthetic test
identities are confined to tests and explicitly enabled local development;
production identity and email policy still require owner approval. It does
not change the approved Pages product, its routes, or its artifact contract.
No real money, live market data, production migration, deployment, or
unapproved sensitive operation is included.
