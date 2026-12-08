# Product

<!-- impeccable:product-schema 1 -->

## Platform

Web application built with Svelte and Vite; GitHub Pages is the only planned host. The public path is `/Business-and-Finance-Club/`.

## Users

The product serves Business & Finance Club participants and authorized club leaders. At launch, the intended real-participant roster is about 30–35 people and is managed by an admin. During development, keep that real roster blank. The app teaches through fictional student lives; it must never confuse a club participant's real identity with their in-app pseudonym.

## Product purpose

MH Orbs is the real, unfinished Business & Finance Club product—not a throwaway demo. It combines useful club tools with an age-appropriate business and finance learning simulation. Each participant should eventually follow an individual fictional life as a 19–20-year-old college student in New York City. Origins, family circumstances, starting resources, choices, opportunities, and random life events can differ, producing outcomes from very poor to very wealthy without promising a particular career or salary. Separate personal lives may connect through fictional neighborhood, borough, NYC, and wider-market activity.

Preserve and extend the current Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio experiences. Build in small, testable increments; do not restart the application or replace its established visual direction.

## Learning goals

The three approved goals are:

1. Keep monthly cash flow positive after the scenario's bills.
2. Build a reserve equal to one month of those bills.
3. Run an income-drop/cost-increase stress test and understand how the shortfall changes.

Students may analyze their own data. Class-wide analytics are admin-only and may be shared by an admin. Student ranking and comparative analytics remain a decision to confirm; see `SCOPE.md`.

## Current operating mode

- The app is currently a public, no-login, browser-local frontend. Fictional balances, profiles, progress, roster entries, and simulation transactions are not shared or synced.
- There is no connected account system, shared database, backend, server-side authorization, or secure identity mapping. Browser storage is not secure, private, or backed up. Local role selection is only an interface simulation.
- The real club roster is separate from fictional simulation fixtures and must remain blank during development. Current seeded local practice personas are fictional test fixtures, not real participants or roster entries.
- Never ask users to put legal names, contact information, student IDs, real financial details, account credentials, or exact home addresses into this public local build.
- Do not implement or connect the future backend in the current frontend roadmap. Keep a clean, small data boundary so a backend can be added later without a broad rewrite.

## Product and technical direction

- Keep NYC as the setting; neighborhood interests are not exact addresses. Use realistic fiction and clearly fictional, internally consistent rules—not live prices or actual financial advice.
- Ordinary peer trades should not wait for admin approval. Reserve approval for exceptional or consequential actions such as business launches, loans, and high-value assets or investment moves; exact thresholds and workflow rules are still open.
- Prefer a free AI approach with no recurring paid API usage. AI/provider choice is future work; deterministic guidance must remain a usable fallback. On-device AI is not required.
- Keep the current customizable design direction: solid-first surfaces by default, with Liquid Glass and 13 other style presets available in Look Studio, and one open-source icon family. Preserve mobile usability, accessibility, and the GitHub Pages base path.
- Work incrementally on `main`, one task and one meaningful commit at a time. O1 is the sole writer for the current sequential implementation phase; do not launch concurrent writers. A roughly ten-agent workflow is a later design discussion, not part of this scope.

## Product principles

1. Fictional simulation data is never presented as a real club record, financial account, market quote, job offer, or guaranteed outcome.
2. Keep real identity and in-app pseudonym distinct; the mapping must be private to authorized admins once secure backend services exist.
3. Do not imply that a local action reached another person, changed a real permission, or was approved by the club.
4. Make browser-local storage and its limitations visible until a secure shared system replaces it.
5. Keep school-club content appropriate for high-school participants; exclude sexual/adult activities and other inappropriate content.
6. Favor understandable models, explicit trade-offs, safe failure behavior, focused tests, and independently pushable changes.
