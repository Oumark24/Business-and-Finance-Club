# Product

<!-- impeccable:product-schema 1 -->

## Platform

Web application hosted as a static GitHub Pages site.

## Users

The current increment supports its owner as a solo tester while MH Orbs is built step by step. It preserves the student-facing Business & Finance Club screens and includes fictional member profiles for exercising local interactions.

## Product Purpose

Build a usable, maintainable MH Orbs foundation around the established Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio experiences. The app is being improved incrementally; the current release operates with browser-local data until shared services are deliberately introduced in a later phase.

## Current operating mode

- This is an active local-first app increment for solo testing, not a shared club service.
- Starter members, balances, prices, trades, goals, ideas, and role labels are fictional.
- Interactions persist only in the current browser profile. There is no login, connected database, backend, remote submission, shared roster, or server-side authorization.
- The Pages URL is public; browser-local storage is not secure, shared, or backed up. The UI must warn against entering personal or financial information.
- Switching local test profiles only exercises the interface; it does not grant real permissions.
- Resetting local test data preserves Look Studio appearance preferences.

## Capabilities and constraints

- Start the local student profile with 1,500 fictional Orbs.
- Keep transfers, account moves, savings goals, fictional trades, business ideas, and sample roster-role edits interactive and persisted locally.
- Clearly label local-only behavior and never imply an action was submitted to the club or changed real access.
- Preserve the existing mobile-friendly navigation, product page structure, accessible controls, and Look Studio.
- Maintain `/Business-and-Finance-Club/` as the GitHub Pages base path.
- Do not connect to or modify any remote service or data in this increment.

## Product principles

1. Never present fictional starter records as real member data.
2. Never imply a local action was submitted to the club or changed real access.
3. Make browser storage, its limits, and reset behavior visible.
4. Keep mobile usability, keyboard operation, accessible labels, and clear status messages.
5. Keep GitHub Pages as the primary host and the frontend self-contained while this local-first phase continues.
