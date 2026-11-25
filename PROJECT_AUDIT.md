# Project audit — browser-local club and learning-simulation frontend

## Current state

MH Orbs is a public, no-login Svelte/Vite application at the repository root. It combines student and club tools with a finance-learning simulation. Fictional student and Admin profiles, balances, prices, activity, business ideas, and practice trades belong only to the browser-local simulation. The club roster is a separate list that starts blank in each browser and accepts only public aliases and club roles.

## Data and security limits

Simulation and roster data stay in the current browser and are not shared or synced. The app has no connected database, backend service, remote submission, server-side authorization, or secure account storage. GitHub Pages is public; anyone using the same browser profile can read or change browser storage. Local profile switching is not access control. Do not enter personal or financial information.

## Hosting and release checks

GitHub Pages remains the primary host, with `/Business-and-Finance-Club/` as the Vite base. The Pages artifact checker validates the base, curated static output, and absence of backend connector strings in compiled assets. Releases should run the complete tests, build, artifact validation, and Pages-base preview checks before deployment.

## Repository scope

The app and roster storage remain frontend-only. This increment makes no backend, hosted-service, account, or remote-data changes.
