# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

MH Orbs is for members of the Business & Finance Club, with additional club-admin capabilities. During this development period, the owner has asked that access remain limited; the active GitHub Pages root is a no-login fictional-data preview, while the authenticated Supabase portal remains the real product source.

## Product Purpose

MH Orbs provides a club portal for member-scoped wallet and savings balances, savings goals, a classroom investing simulation, business proposal intake, activity history, member profiles, and guarded club administration.

## Positioning

Its distinguishing mechanism is a club-specific ledger-backed economy: the server derives balances from ledger entries and validates financial actions, while investing uses fixed classroom fixtures rather than real securities or a brokerage connection.

## Operating Context

The owner develops primarily from a phone with AI coding agents. The experience must work on small mobile screens and desktop. The current public site is unlisted but publicly readable; a private source repository, unlisted URL, or `noindex` tag is not access control.

## Capabilities and Constraints

- Supabase is the existing application backend; its auth, row-level security, migrations, RPC calls, and financial behavior are to be preserved. Do not rebuild or redesign the backend.
- The current published root is temporarily no-login and uses fictional browser-local preview data. Keep that live experience unchanged during this work; it must not contain real member records or unauthenticated financial writes.
- Do not add fabricated balances, members, or transactions to the actual product. Show real account data only after the existing authenticated flow loads it; otherwise keep explicit signed-out, loading, error, or empty states.
- The owner intends to be the only authenticated user during development, but root `app.js` currently offers self-service student registration and the project includes verified-email member provisioning. Owner-only access is not yet verified or enforced by this frontend; do not make the authenticated app public until an explicit server-side restriction is implemented and tested.
- Investing is an intentionally simulated classroom market with fixed fixtures, not real-money investing.
- Look Studio preferences begin as browser-local settings; cross-device persistence is undecided and is not part of this frontend task.
- Keep the existing public preview isolated from Supabase and retain its fictional-data disclosure.
- The repository still contains a legacy Firebase emulator scaffold; its use is unverified, so do not delete it without a separate dependency review.

## Brand Commitments

The product name is MH Orbs. The actual product interface must not be presented as a “demo” or “sample.” The separate fictional preview must continue to identify its data as fictional so visitors are not misled. The owner prefers liquid-glass styling, customizable colors/background art, a saved-look gallery, and one consistent Lucide icon family.

## Evidence on Hand

The repository contains the Supabase frontend and ordered database migrations, rollback-oriented SQL integration tests, a separate no-network fictional preview, a local-only Look Studio implementation, and locally bundled DM Sans font files. No real member, balance, or transaction data is seeded in the repository; do not invent testimonials or customer data.

## Product Principles

1. Supabase remains authoritative for identity, balances, authorization, and financial actions.
2. The actual product never substitutes fictional records for missing or inaccessible data.
3. A public no-login page stays local-only and clearly fictional until the owner explicitly changes that decision.
4. Mobile usability, keyboard operation, and clear loading/error/empty states are core product quality, not optional polish.
5. Keep changes small enough to understand and maintain from a phone, with tests guarding existing contracts.

## Accessibility & Inclusion

Target WCAG 2.2 AA principles where practical: semantic HTML, visible keyboard focus, accessible labels and status messages, sufficient contrast, large touch targets, reduced-motion support, and mobile layouts that do not require ordinary horizontal scrolling.
