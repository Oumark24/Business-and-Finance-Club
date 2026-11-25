# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The public, no-login frontend serves students and club leaders. It brings the Business & Finance Club platform together with a New York City–relevant financial learning simulation.

## Product Purpose

Build a usable, maintainable club platform and finance-learning simulation around the established Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio experiences. Shared learning scenarios have separate progress for each student and offer varied choices, opportunities, life paths, and luck. The product is unfinished and is being built frontend-first; the current static site does not yet connect to shared services.

## Current operating mode

- The GitHub Pages site is publicly accessible without sign-in and includes student and Admin areas.
- Fictional personas, balances, prices, trades, goals, and business activity belong only to the learning simulation; they are not club member records or real financial data.
- The club roster is separate from simulation data and starts blank. It contains only public aliases and club roles. The current frontend saves roster entries in this browser only; they are not shared with the club.
- There is no connected account system, shared database, backend, remote submission, or server-side authorization yet. The public URL does not make browser storage secure, shared, or backed up.
- The UI must warn users not to enter legal names, contact details, student IDs, account information, financial balances, or other private data.
- Local role selection only exercises the interface and does not grant real access or permissions.
- Resetting local simulation data preserves each student's saved scenario plans and Look Studio appearance settings.

## Capabilities and constraints

- Start the local learning simulation with 1,500 fictional Orbs.
- Keep transfers, account moves, savings goals, fictional trades, business ideas, and other simulation activity local until secure shared services are implemented.
- Keep shared scenario prompts separate from each student's saved progress; preserve varied choices, opportunities, life paths, and luck.
- Keep the club roster blank by default and separate from simulation fixtures. Until shared storage is connected, collect only a public alias and club role and clearly state that changes are browser-local.
- When shared Admin storage is implemented, make the intended roster publicly writable without exposing private financial or personal data; do not represent browser-local data as shared.
- Preserve the existing mobile-friendly navigation, product page structure, accessible controls, and Look Studio.
- Maintain `/Business-and-Finance-Club/` as the GitHub Pages base path and primary host.
- Finish the frontend before connecting backend services; do not change remote services or data in this increment.

## Product principles

1. Never present fictional simulation personas as real club members or fictional amounts as real financial data.
2. Never imply a local action was shared with the club or changed real access.
3. Keep personal and financial data out of the public roster.
4. Make browser storage, its limits, and reset behavior visible.
5. Keep mobile usability, keyboard operation, accessible labels, and clear status messages.
6. Keep the frontend self-contained until shared services are deliberately introduced.
