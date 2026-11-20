# Business & Finance Club — MH Orbs

MH Orbs is the Business & Finance Club member finance app. Its club currency and classroom market are simulated; it does not process real money or execute real securities trades.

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

Project: `ufmrdfymocbpvqmkhooi` (`https://ufmrdfymocbpvqmkhooi.supabase.co`). Migrations define the schema and trusted provisioning logic; they do not seed clubs, student records, accounts, invitations, balances, or preview data. Public email/password signup is enabled with email verification required and no student join code. After confirmation, one trigger atomically creates a fixed-club `member` profile and one wallet plus one savings account; it ignores client-selected role/club metadata and writes no ledger entries, so both balances begin at zero. Browser code may use only the project URL and a publishable/anon key; a service-role credential must never be added to client code.

**Access release gate:** the current database provisions verified self-signups as members. That does not meet the owner's requirement that access be limited to one person. Do not expose the authenticated app until a separate server-side access policy denies all other accounts and is tested; hiding a sign-up button, using `noindex`, or keeping the repository private is not an access control. The current `main` deployment remains a separate no-login, fictional-data preview.

The account-type picker accepts `Student` or `Admin` as a request, but the database always provisions new verified users as `member`. Initial admin elevation is limited to the designated owner, requires a private one-time verifier while there are zero admins, and is consumed atomically; later role changes must use the guarded admin interface. The trusted owner bootstrap below updates only an existing matching member row and the role-audit trigger records it as `trusted_operator`. For the owner invitation, provision missing member/account rows only after confirming no duplicates, then run the role update and consume the bootstrap verifier in the same trusted transaction; verify exactly one role row changed.

```sql
UPDATE public.members AS m
SET role = 'admin'
FROM auth.users AS u
WHERE m.id = u.id
  AND lower(u.email) = lower('oandaworks@gmail.com')
  AND m.role = 'member'
RETURNING m.id, m.role;
```

If no row is returned, stop and have the trusted operator verify the Auth user and membership rather than creating anything through the student client. All later role changes should use the guarded admin RPC through the admin interface.

The admin interface is limited to listing club members and changing another member's role. Broader enrollment, business operations, student-to-student marketplace listings, jobs, missions, and other ledger activity are later phases. The proposal intake stores only a proposed name, category, customer need, offering, and first-step plan; it does not create an approved business, product, inventory, order, budget, or financial record. Club-leader review and status changes are not implemented. The classroom investing feature uses only made-up company names and fixed synthetic quote fixtures; it does not contact price APIs, connect to a brokerage, or handle real money. These RPCs are for the simulated club ledger only, not a complete production financial system.

## Preview and hosting

- Current public URL: <https://oumark24.github.io/Business-and-Finance-Club/>.
- `main` currently serves the temporary no-login preview from `business-finance-public/`. Its content is fictional and stored in the browser; it does not connect to Supabase or write club records.
- The Svelte frontend foundation remains on a feature branch and has not been deployed; the current GitHub Pages no-login preview and its host remain unchanged.
- GitHub Pages URLs are public. `noindex` and repository privacy do not make a published site private.
- The existing Supabase Auth Site URL and allowed redirect are documented as the former Netlify origin (`https://mh-orbs-business-and-finance-club.netlify.app/`). Verify the live Auth configuration and add the chosen production origin before any future host change; no Supabase settings are changed in this task.

## Frontend development and status

The frontend foundation uses Svelte 5 + Vite, JavaScript, CSS, and Lucide icons. Its entry point is `index.html`, with the application in `src/` and page-level views under `src/pages/`. By default, `src/App.svelte` renders the public no-login shell without loading `AuthenticatedApp.svelte` or root `app.js`, checking an auth session, or calling Supabase. Private product routes show honest access-needed states; no member or financial records are fabricated or exposed. Look Studio is interactive and stores appearance choices only in this browser.

The existing authenticated shell is preserved in `src/AuthenticatedApp.svelte` and loads the DOM controller in root `app.js` only when `VITE_MH_ORBS_AUTH_ENABLED === 'true'` at build time. An unset, false, or other value selects public mode. This flag selects a client build; it is not authorization and is visible in the built application. Do not enable authenticated mode for a public release until separate server-side owner-only access has been established and verified.

The separate `business-finance-public/` directory remains a temporary no-login preview with fictional browser-local content. It is not the authenticated product, does not connect to Supabase, and is copied into `dist/business-finance-public/` only as these six approved runtime files: `index.html`, `app.js`, `demo-role.js`, `look-studio.js`, `look-studio.css`, and `icons.svg`. Repository documentation, tests, `functions`, and SQL migrations are excluded from the build artifact.

Use the following exact commands from the repository root:

```sh
npm ci
npm test
npm --prefix functions test
npm run verify:build
npm run dev
npm run preview
```

`npm test` runs the root and isolated-preview suites; the latest local run passed 92 root tests and 15 preview tests. `npm --prefix functions test` runs the six-test legacy Functions suite; all six passed in the latest local run. `npm run verify:build` runs `npm run build` and then the strict artifact validator: it requires the GitHub Pages base `/Business-and-Finance-Club/`, follows emitted JavaScript module imports and CSS asset references, requires exactly the six approved preview files, and rejects repository-only or unreferenced content. The latest build and artifact check passed.

The final local responsive browser pass for the public shell is complete and recorded in `QA_CHECKLIST.md`. It used the local Vite preview, not the deployed GitHub Pages site; these checks and build results are not deployment approval.

The Pages workflow is main-only. Do not publish the feature-branch build: owner-only server-side access remains a release gate, and the production Supabase Auth redirect must also be verified before any future host change.

## Preserved authenticated product behavior (controlled build only)

This section describes the preserved authenticated shell, not the public default. It is available only in a controlled build where `VITE_MH_ORBS_AUTH_ENABLED` is exactly `true`. The flag is not an access-control boundary; do not publish the authenticated shell before the owner-only server-side policy and Auth redirect release gates are verified.

When `VITE_MH_ORBS_AUTH_ENABLED` is exactly `true` at build time, `index.html` mounts the authenticated app; it supports email/password signup and sign-in. Email must be verified before the database provisions the fixed-club member profile and zero-balance wallet/savings pair; no student join code or officer approval is required. The signup account-type selection is not authority: all verified users start as `member`, and the server-only one-time initial-admin RPC is bound to the designated owner, locks the first-admin claim, and consumes the private verifier atomically. Once the first admin exists, further role changes go through `rpc_admin_change_member_role`. The client reads the signed-in member's accounts, balances, and recent ledger activity, and uses `rpc_transfer`, `rpc_move`, and `rpc_trade` for live member actions. Savings goals store only a name and target cents. Each member can create, edit, or delete only their own goals; progress is derived from the savings balance in `v_balances`, and goal actions never write financial records. Student business proposals are submitted only through `rpc_submit_business_proposal`; the server derives the member and club, validates the text, and assigns the initial `submitted` status. Students can read only their own proposals and cannot directly approve, decline, or delete them. The investing view shows fictional classroom assets and fixed synthetic quote fixtures; `rpc_trade` validates whole-share quantity, wallet funds, share ownership, fee, idempotency, and balanced ledger legs, so client previews are not authoritative. Admins can list same-club members through `rpc_admin_list_members`, and role-change audit rows are recorded server-side. The portal has no direct ledger/account/position/order/quote writes, live price feed, real-money flow, or service-role credential. A transfer uses the recipient's member UUID, visible in their profile.

The existing Supabase Auth Site URL is documented as `https://mh-orbs-business-and-finance-club.netlify.app` with the exact allowed redirect `https://mh-orbs-business-and-finance-club.netlify.app/`. Signup confirmation, invitation, and recovery use this root redirect. Email verification remains enabled; do not disable it or add wildcard redirects for this flow. Verify and update the allowlist only as part of a separately authorized host configuration change.

## Database files and checks

- `supabase/migrations/20261012201000_core_wallet_foundation.sql` — identity, account, ledger, RLS, integrity triggers, and RPCs.
- `supabase/migrations/20261012201500_explicit_request_deny.sql` — explicit fail-closed policy for internal idempotency markers.
- `supabase/migrations/20261012202500_restrict_rls_event_helper.sql` — revokes app-role API execution from the pre-existing auto-RLS helper while preserving its `ensure_rls` event trigger.
- `supabase/migrations/20261012203602_simulated_investing_market.sql` — fictional market catalog and synthetic fixtures, configurable club trade fee, private position/order tables, strict read/write grants, and `rpc_trade`.
- `supabase/migrations/20261012204457_business_proposal_submissions.sql` — member-scoped non-financial proposals, RLS, and submission-only RPC; no review/admin workflow or seeded proposals.
- `supabase/migrations/20261012204608_business_proposals_member_club_index.sql` — covering index for the proposal owner/club foreign key.
- `supabase/migrations/20261012205737_savings_goals_metadata.sql` — member-owned savings-goal metadata, strict owner-scoped RLS, restricted per-column grants, and target/name validation; no financial records are created or changed.
- `supabase/migrations/20261012211000_admin_role_management.sql` — same-club admin member listing and role-change RPCs, serialized role updates, a last-admin guard, and an RLS-protected audit table/trigger.
- `supabase/migrations/20261012220000_email_verified_member_provisioning.sql` — verified-email member/account provisioning and the private, owner-only, atomic first-admin claim.
- `supabase/tests/database/core_wallet.sql` — rollback-only test using synthetic fixtures for the RLS event trigger, transfers, moves, buy/sell, proposal ownership/submission, savings-goal owner-scoped CRUD, invalid targets, owner spoofing, malicious financial-record write denial, insufficient funds/shares, invalid input, duplicate requests, direct-write denial, append-only behavior, RLS, and balanced ledger integrity.
- `supabase/tests/database/admin_role_management.sql` — rollback-only tests for non-admin denial, self-role protection, last-admin protection, same-club role changes, cross-club denial, direct-write denial, and audit rows.
- `supabase/tests/database/email_verified_member_provisioning.sql` — rollback-only tests for unverified-user denial, default role, fixed club, zero-balance account provisioning, and bootstrap restrictions.

Run the SQL test only against a disposable/local Supabase database as a trusted database owner:

```sh
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/core_wallet.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/admin_role_management.sql
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/database/email_verified_member_provisioning.sql
```

The test ends with `ROLLBACK`; do not remove that line. The investing RPC locks the member wallet and clearing accounts and rechecks request markers inside the transaction; the single-session rollback test covers idempotent replay and balance/position checks. It does not itself spawn concurrent database sessions. Live tests use only transient synthetic data and must leave all application tables empty afterward.

## Legacy Firebase emulator scaffold

Firebase Auth/Firestore/Functions files remain on `main` from earlier work, for local emulator reference only. They are **not** the active backend, the client is not connected to them, and their demo fixtures are not being migrated. Emulator-only tests can be run from `functions/` with `npm test`; local emulators can be started with `npx firebase-tools emulators:start --only auth,firestore,functions` after installing Firebase CLI.

**Do not** select a real Firebase project, deploy Firebase Functions, migrate demo/student data, add a card, or enable billing. The Firebase emulator alias is local-only. No service-account credentials or private keys belong in the repository.
