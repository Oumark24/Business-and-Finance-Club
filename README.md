# Business & Finance Club — MH Orbs

MH Orbs is a school-club economy prototype. Its currency is **simulated**; it does not process real money or execute real financial trades.

## Active backend: Supabase

The project direction is **Supabase**, not Firebase. The first backend increment provides:

- club and member identity records linked to Supabase Auth;
- wallet, savings, and system-clearing account structure;
- an append-only double-entry ledger in integer cents, with balances derived from ledger legs;
- atomic, idempotent `rpc_transfer` and `rpc_move` operations;
- a classroom-only fictional market with fixed synthetic quote fixtures, member-owned positions, and atomic, idempotent `rpc_trade` buys/sells using the club's configured basis-point fee;
- default-deny row-level security (RLS), owner-scoped reads, and no direct client money writes.

Project: `ufmrdfymocbpvqmkhooi` (`https://ufmrdfymocbpvqmkhooi.supabase.co`). The migrations create schema only: **no clubs, members, student records, accounts, invitations, balances, or demo data are seeded**. There is no public enrollment path. Member and account provisioning must be done by a trusted operator until an invite-only onboarding flow is designed and reviewed. Browser code may use only the project URL and a publishable/anon key; a service-role credential must never be added to client code.

Admin powers, broader enrollment, marketplace/business operations, and other ledger activity are later phases. The classroom investing feature uses only made-up company names and fixed synthetic quote fixtures; it does not contact price APIs, connect to a brokerage, or handle real money. These RPCs are for the simulated club ledger only, not a complete production financial system.

## Preview and hosting

- Netlify preview: <https://mh-orbs-business-and-finance-club.netlify.app>
- Hosted under the owner's existing **Free** Netlify team. No payment method was added and no billing was enabled.
- The preview serves the new login-only student portal, not the old demo dashboard or sample personas.

## Student client

`index.html` uses Supabase Auth password sign-in, reads the signed-in member's accounts/balances/recent ledger activity, and calls only `rpc_transfer`, `rpc_move`, and `rpc_trade` for money-changing actions. The investing view shows five fictional classroom assets, static synthetic quote fixtures, the configured trade fee, the caller's own holdings, and recent simulated trades. Quote selection, whole-share quantity, wallet funds, share ownership, fee, idempotency, and balanced ledger legs are checked in the transaction by `rpc_trade`; the client preview is not authoritative. It contains no public sign-up form, admin interface, direct ledger/account/position/order/quote writes, live price feed, real-money flow, or service-role credential. Auth users, membership rows, wallets, and savings accounts must be provisioned by a trusted operator; no test or student account is seeded. A transfer uses the recipient's member UUID, visible in their profile.

Before testing password recovery, add `https://mh-orbs-business-and-finance-club.netlify.app/**` to Supabase Auth's redirect allow-list and set the Site URL to the Netlify origin. The portal itself does not expose public enrollment; confirm Auth signup policy in the dashboard before inviting members.

## Database files and checks

- `supabase/migrations/20261012201000_core_wallet_foundation.sql` — identity, account, ledger, RLS, integrity triggers, and RPCs.
- `supabase/migrations/20261012201500_explicit_request_deny.sql` — explicit fail-closed policy for internal idempotency markers.
- `supabase/migrations/20261012202500_restrict_rls_event_helper.sql` — revokes app-role API execution from the pre-existing auto-RLS helper while preserving its `ensure_rls` event trigger.
- `supabase/migrations/20261012203602_simulated_investing_market.sql` — fictional market catalog and synthetic fixtures, configurable club trade fee, private position/order tables, strict read/write grants, and `rpc_trade`.
- `supabase/tests/database/core_wallet.sql` — rollback-only test using synthetic fixtures for the RLS event trigger, transfers, moves, buy/sell, insufficient funds/shares, invalid/fractional quantities, duplicate requests, direct-write denial, append-only behavior, RLS, and balanced ledger integrity.

Run the SQL test only against a disposable/local Supabase database as a trusted database owner:

```sh
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/core_wallet.sql
```

The test ends with `ROLLBACK`; do not remove that line. The investing RPC locks the member wallet and clearing accounts and rechecks request markers inside the transaction; the single-session rollback test covers idempotent replay and balance/position checks. It does not itself spawn concurrent database sessions. Live tests use only transient synthetic data and must leave all application tables empty afterward.

## Legacy Firebase emulator scaffold

Firebase Auth/Firestore/Functions files remain on `main` from earlier work, for local emulator reference only. They are **not** the active backend, the client is not connected to them, and their demo fixtures are not being migrated. Emulator-only tests can be run from `functions/` with `npm test`; local emulators can be started with `npx firebase-tools emulators:start --only auth,firestore,functions` after installing Firebase CLI.

Do **not** select a real Firebase project, deploy Firebase Functions, migrate demo/student data, add a card, or enable billing. The Firebase emulator alias is local-only. No service-account credentials or private keys belong in the repository.
