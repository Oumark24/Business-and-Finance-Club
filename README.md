# Business & Finance Club — MH Orbs

MH Orbs is a school-club economy prototype. Its currency is **simulated**; it does not process real money or execute real financial trades.

## Active backend: Supabase

The project direction is **Supabase**, not Firebase. The first backend increment provides:

- club and member identity records linked to Supabase Auth;
- wallet, savings, and system-clearing account structure;
- an append-only double-entry ledger in integer cents, with balances derived from ledger legs;
- atomic, idempotent `rpc_transfer` and `rpc_move` operations;
- a classroom-only fictional market with fixed synthetic quote fixtures, member-owned positions, and atomic, idempotent `rpc_trade` buys/sells using the club's configured basis-point fee;
- member-owned, non-financial business proposals submitted through a validated RPC, with owner-only status reads and no student approval or status-edit path;
- member-owned savings-goal names and target amounts, with progress derived from the existing savings balance and no goal-triggered ledger or balance writes;
- admin-only club member listing and guarded role changes (`member`, `officer`, `treasurer`, `admin`), protected against self-role changes and removal of the last admin, with an append-only audit trail;
- default-deny row-level security (RLS), owner-scoped reads, and no direct client money writes.

Project: `ufmrdfymocbpvqmkhooi` (`https://ufmrdfymocbpvqmkhooi.supabase.co`). The migrations create schema only: **no clubs, members, student records, accounts, invitations, balances, or demo data are seeded**. There is not yet a public account-registration or club-join path. The intended open email/password signup followed by a club join code is a later design discussion; do not change Supabase Auth or RLS settings as part of this demo. Browser code may use only the project URL and a publishable/anon key; a service-role credential must never be added to client code.

Auth-user creation, student signup, club-join codes, and initial account provisioning are not part of this demo change; no Auth users or student test records were created. Keep the later open-signup design discussion separate and make no Auth-policy changes until it is agreed. After the agreed owner Auth user exists **and** a trusted operator has provisioned that user's member row, grant initial admin access once as a trusted database operator, substituting the owner's agreed Auth email below. The statement updates only an existing matching member row and the role-audit trigger records it as a trusted-operator bootstrap; verify that exactly one row is returned.

```sql
UPDATE public.members AS m
SET role = 'admin'
FROM auth.users AS u
WHERE m.id = u.id
  AND lower(u.email) = lower('owner@example.com')
  AND m.role = 'member'
RETURNING m.id, m.role;
```

If no row is returned, stop and have the trusted operator verify the Auth user and membership rather than creating anything through the student client. All later role changes should use the guarded admin RPC through the admin interface.

The admin interface is limited to listing club members and changing another member's role. Broader enrollment, business operations, student-to-student marketplace listings, jobs, missions, and other ledger activity are later phases. The proposal intake stores only a proposed name, category, customer need, offering, and first-step plan; it does not create an approved business, product, inventory, order, budget, or financial record. Club-leader review and status changes are not implemented. The classroom investing feature uses only made-up company names and fixed synthetic quote fixtures; it does not contact price APIs, connect to a brokerage, or handle real money. These RPCs are for the simulated club ledger only, not a complete production financial system.

## Preview and hosting

- Netlify preview: <https://mh-orbs-business-and-finance-club.netlify.app>
- Hosted under the owner's existing **Free** Netlify team. No payment method was added and no billing was enabled.
- The preview serves the member sign-in portal plus an open guest demo. Guest fixtures are fictional, stored only in browser memory, and reset when the page reloads; they are not connected to member tables or saved in Supabase.

## Student client

`index.html` uses Supabase Auth password sign-in for existing members, reads the signed-in member's accounts/balances/recent ledger activity, and calls `rpc_transfer`, `rpc_move`, and `rpc_trade` for live member actions. The separate guest demo uses fictional in-memory fixtures for balances, goals, proposals, holdings, trades, and activity; its handlers do not query member tables or call write RPCs, and all demo state disappears on reload. It is explicitly marked as a demo and has no admin tools. Savings goals store only a name and target cents. Each member can create, edit, or delete only their own goals; the goal table has no saved-balance field, and progress is derived from the member's savings balance in `v_balances`. Goal actions use direct owner-scoped metadata CRUD only and never call a financial RPC or write accounts, ledger entries, ledger legs, or balances. Student business proposals are submitted only through `rpc_submit_business_proposal`; the server derives the member and club, validates the text, and assigns the initial `submitted` status. Students can read only their own proposal rows; they cannot directly insert, update, approve, decline, or delete proposals. The member investing view shows five fictional classroom assets, static synthetic quote fixtures, the configured trade fee, the caller's own holdings, and recent simulated trades. Quote selection, whole-share quantity, wallet funds, share ownership, fee, idempotency, and balanced ledger legs are checked in the transaction by `rpc_trade`; the client preview is not authoritative. Admins can list same-club member names/IDs and change another member's role only through the guarded `rpc_admin_change_member_role`; `rpc_admin_list_members` is admin-checked, and direct member-role updates remain unavailable to client roles. Audit rows are created server-side and are not directly visible to the client. The portal has no public sign-up form or club-join-code flow, direct ledger/account/position/order/quote writes, live price feed, real-money flow, or service-role credential. Auth users, membership rows, wallets, and savings accounts must be provisioned by a trusted operator; no student test account is seeded. A transfer uses the recipient's member UUID, visible in their profile.

Before testing password recovery, add `https://mh-orbs-business-and-finance-club.netlify.app/**` to Supabase Auth's redirect allow-list and set the Site URL to the Netlify origin. Do not enable public Supabase signup or change Auth/RLS configuration for the demo; signup and club join codes remain a later owner discussion.

## Database files and checks

- `supabase/migrations/20261012201000_core_wallet_foundation.sql` — identity, account, ledger, RLS, integrity triggers, and RPCs.
- `supabase/migrations/20261012201500_explicit_request_deny.sql` — explicit fail-closed policy for internal idempotency markers.
- `supabase/migrations/20261012202500_restrict_rls_event_helper.sql` — revokes app-role API execution from the pre-existing auto-RLS helper while preserving its `ensure_rls` event trigger.
- `supabase/migrations/20261012203602_simulated_investing_market.sql` — fictional market catalog and synthetic fixtures, configurable club trade fee, private position/order tables, strict read/write grants, and `rpc_trade`.
- `supabase/migrations/20261012204457_business_proposal_submissions.sql` — member-scoped non-financial proposals, RLS, and submission-only RPC; no review/admin workflow or seeded proposals.
- `supabase/migrations/20261012204608_business_proposals_member_club_index.sql` — covering index for the proposal owner/club foreign key.
- `supabase/migrations/20261012205737_savings_goals_metadata.sql` — member-owned savings-goal metadata, strict owner-scoped RLS, restricted per-column grants, and target/name validation; no financial records are created or changed.
- `supabase/migrations/20261012211000_admin_role_management.sql` — same-club admin member listing and role-change RPCs, serialized role updates, a last-admin guard, and an RLS-protected audit table/trigger.
- `supabase/tests/database/core_wallet.sql` — rollback-only test using synthetic fixtures for the RLS event trigger, transfers, moves, buy/sell, proposal ownership/submission, savings-goal owner-scoped CRUD, invalid targets, owner spoofing, malicious financial-record write denial, insufficient funds/shares, invalid input, duplicate requests, direct-write denial, append-only behavior, RLS, and balanced ledger integrity.
- `supabase/tests/database/admin_role_management.sql` — rollback-only tests for non-admin denial, self-role protection, last-admin protection, same-club role changes, cross-club denial, direct-write denial, and audit rows.

Run the SQL test only against a disposable/local Supabase database as a trusted database owner:

```sh
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/core_wallet.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/admin_role_management.sql
```

The test ends with `ROLLBACK`; do not remove that line. The investing RPC locks the member wallet and clearing accounts and rechecks request markers inside the transaction; the single-session rollback test covers idempotent replay and balance/position checks. It does not itself spawn concurrent database sessions. Live tests use only transient synthetic data and must leave all application tables empty afterward.

## Legacy Firebase emulator scaffold

Firebase Auth/Firestore/Functions files remain on `main` from earlier work, for local emulator reference only. They are **not** the active backend, the client is not connected to them, and their demo fixtures are not being migrated. Emulator-only tests can be run from `functions/` with `npm test`; local emulators can be started with `npx firebase-tools emulators:start --only auth,firestore,functions` after installing Firebase CLI.

Do **not** select a real Firebase project, deploy Firebase Functions, migrate demo/student data, add a card, or enable billing. The Firebase emulator alias is local-only. No service-account credentials or private keys belong in the repository.
