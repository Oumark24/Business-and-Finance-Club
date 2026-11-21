# Project audit — local-first app foundation

## Current state

MH Orbs is an active Svelte/Vite application at the repository root. This first increment supports solo testing with local browser data and keeps the established product routes and Look Studio. Transfers, account moves, savings goals, classroom practice trades, business ideas, and sample role changes are interactive and persist in the current browser profile.

## Data and security limits

The starter records are fictional. The app has no sign-in, connected database, shared member records, or server-side authorization. GitHub Pages is public; local storage can be inspected or changed by anyone using the same browser profile and is not backed up. Local profile switching is only an interface exercise, not an access control. Do not enter personal or financial information.

## Hosting and release checks

GitHub Pages remains the primary host, with `/Business-and-Finance-Club/` as the Vite base. The Pages artifact checker validates the base, the curated static output, and the absence of backend connector strings in compiled assets. Publishing is gated until the final test, build, and actual Pages-base preview checks pass.

## Repository scope

The application is self-contained in the frontend. Repository backend scaffolding and backend-specific tests/configuration are being removed from this increment. No hosted service, account, or remote data was changed.
