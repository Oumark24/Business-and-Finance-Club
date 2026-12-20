# Product

## Platform

MH Orbs is a Svelte 5 and Vite web application. GitHub Pages is the host, with `/Business-and-Finance-Club/` as the public base path.

## Status

The live GitHub Pages site is the approved product:

<https://oumark24.github.io/Business-and-Finance-Club/>

This document describes what that product is and the boundaries it must keep. If a document conflicts with the shipped interface or source, the shipped interface and source are correct.

## Users

The product is built for Business & Finance Club participants and student leaders. It teaches personal finance and business concepts through fictional 19–20-year-old college students in New York City. The current build is a public practice environment; it does not identify, verify, or store real club participants.

## Product purpose

MH Orbs combines practical club tools with an age-appropriate business and finance learning simulation. A learner follows a fictional NYC life through jobs, housing, bills, savings, investing, business, and random events. Origins, family circumstances, starting resources, choices, opportunities, and luck can produce very different outcomes without promising a particular career, salary, or result.

## Shipped experience

- **Overview:** balance-first Home, recent activity, area previews, shared learning scenarios, budget stress test, and wallet actions.
- **Monthly cash flow:** fictional jobs and career courses, housing and rent, household bills, taxes, and manual month advancement.
- **Savings:** goals, progress, and a contribution planner.
- **Investing:** a fictional classroom market with practice assets, trades, and portfolio views.
- **Business:** planning, monthly P&L, ledger, and untradable draft launches.
- **Activity:** a browser-local record of simulation actions.
- **Profile:** active learning profile, setup status, learning progress, and a fictional wealth summary.
- **Club administration:** a separate browser-local roster, aggregate simulation insights, and local-only safety guidance.
- **Look Studio:** 14 appearance presets, page-level overrides, and dark, light, and system modes. Solid-first Minimalism is the default.
- **Onboarding:** a required five-stage setup for student practice profiles.

## Learning goals

The three approved goals are:

1. Keep monthly cash flow positive after the scenario's bills.
2. Build a reserve equal to one month of those bills.
3. Run an income-drop or cost-increase stress test and understand how the shortfall changes.

Students may analyze their own data. Class-wide aggregates are visible only in the local Admin view and summarize fictional profiles in this browser.

## Operating mode and limits

- The app is public, no-login, and browser-local. Fictional balances, profiles, progress, roster entries, and simulation transactions are not shared or synced.
- There is no connected account system, shared database, backend, server authorization, or secure identity mapping. Browser storage is not secure, private, or backed up.
- The club roster is separate from the fictional simulation profiles. It starts blank and stores only public aliases and club roles in this browser.
- Local role selection is an interface label only; it grants no real permissions.
- Do not ask users to enter legal names, contact information, student IDs, real financial details, account credentials, or exact home addresses.
- The app shows no install banner or install instructions. Browser-owned install controls may exist; installing does not sync browser-local data.

## Design direction

MH Orbs uses a deep navy and gold identity with solid-first surfaces and selective glass, gradients, and lighting. Manrope carries display and financial figures; DM Sans carries interface text. The interface is mobile-first, responsive from 320px phones through desktop, and supports reduced motion, reduced transparency, high contrast, forced colors, keyboard access, and visible focus. Look Studio owns appearance after onboarding.

## Product principles

1. Fictional simulation data is never presented as a real club record, financial account, market quote, job offer, or guaranteed outcome.
2. Do not imply that a local action reached another person, changed a real permission, or was approved by the club.
3. Make browser-local storage and its limits visible.
4. Keep content appropriate for school-club participants.
5. Favor understandable models, explicit trade-offs, safe failure behavior, and focused tests.
6. Preserve existing routes, data contracts, accessibility, and the GitHub Pages delivery path when changing the product.

## Out of scope

The current product does not include a backend, authentication, shared or cross-device state, real identity mapping, real payment or banking, live market data, or custom install promotion. Adding any of these requires a separate, explicit product decision.

## Startover sandbox companion

The separate `/sandbox/` companion is an educational shared-economy simulation, not the approved Pages product above. It uses fictional integer Orbs and a server-backed immutable ledger. Its persistent onboarding, venture flows, financial statements, research snapshots, and aggregate Economy Pulse are intended to teach the learning loop: money moves, the ledger explains why, statements show the result, and members analyze the result.

It does not provide real-money activity, live market data, or automatic approval of sensitive governance actions. Production identity/email policy, steward visibility into individual finances, and teacher/two-person approval rules remain owner decisions. Local tests and builds are not production verification.
