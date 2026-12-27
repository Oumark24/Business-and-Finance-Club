# Business & Finance Club — NYC Economy Sandbox

> **Historical record (archived).** Original Startover-era build specification
> for the NYC Economy companion project. Preserved as history; it is **not**
> the current product or technical authority for unified MHS ORBS. See
> [`../README.md`](../README.md), [`../../PRODUCT.md`](../../PRODUCT.md), and
> [`../../SCOPE.md`](../../SCOPE.md).

Product, architecture, data model, economy loop, and screen map

**Purpose:** This document is the build specification for a companion financial-literacy simulation, not the club's administrative dashboard. It keeps the original product idea, adapts it to the current repository, and replaces the earlier Supabase/PostgreSQL suggestion with a Cloudflare-first architecture.

Repository baseline from OpenCode preflight: `Oumark24/Business-and-Finance-Club`, commit `7b261ee`; current app is Vite + Svelte + JavaScript, with npm and package-lock.json. This is a reported snapshot, not a reason to alter the existing dirty main checkout. Before coding, Vibe must re-check the fresh branch's actual files and preserve its package manager and conventions.

Cloudflare direction: Keep Vite + Svelte + JavaScript if the checked-out code confirms it can be run and deployed safely on Cloudflare Workers. Use Cloudflare D1 for structured data and a Worker for trusted server-side operations and scheduled work. Use the current Cloudflare CLI (`cf`) for a new Cloudflare project. Do not use Wrangler alongside cf in a new project. If a concrete compatibility problem makes the existing stack a poor fit, choose the smallest compatible alternative independently, document the evidence and tradeoff, and do not start a framework migration merely because another framework is familiar.

## 1. Product premise and core thesis

Build a shared, fictional New York City-inspired economy for about 30 club members. Members use Orbs as simulated currency to experience how income, costs, purchases, ventures, investment, taxes, and financing affect one another.

The learning loop is:

> Money moves → the ledger explains why → financial statements show the result → members analyze it → their next decision changes the economy.

Every meaningful feature must connect to a traceable flow of Orbs. Profit, cash, revenue, investment, and debt are distinct. The product is educational simulation only: no real-money deposit, withdrawal, trading, redemption, payment collection, or cash value.

This is not the club's main admin system. Do not build attendance, grades, or a generic club calendar.

## 2. People and one shared economy

All members join the same persistent club world from their own devices using invite-only accounts. The target is around 30 members, two student leaders, and one teacher. Use aliases in the member-facing product. Keep identity details out of member-to-member screens and shared analysis by default. Each authenticated person maps to one active club membership and role.

The economy has four account-owner types:

- **Members:** personal cash, income, expenses, savings, and investments.
- **Ventures:** operating cash, sales, expenses, supplies, and ownership.
- **City/Treasury:** starting distributions, taxes, rent, public costs, and explicitly authorized policy-funded activity.
- **Market counterparties:** optional simulated customers or suppliers, with explicit funding sources and accounts.

No system account may silently create or destroy Orbs. Every balance and transfer has an origin, owner type, reason, timestamp, and associated ledger posting.

### Starting paths

Offer three broad, adjustable starting paths, not permanent permission classes:

1. **Earner / Service Worker:** regular wage or contract income, baseline living costs, and the option to start a service venture or invest.
2. **Operator / Entrepreneur:** a modest, explicitly recorded venture seed or financing arrangement, operating responsibilities, and the option to earn wages or invest elsewhere.
3. **Capital Builder / Investor:** an investment-oriented opening allocation and no guaranteed investment return; can also earn wages or start a venture.

Every member may buy, work, create a venture, invest, and analyze. Starting allocations and rates are season settings. Before a season starts, validate that no path is an automatic winner and that everyone can participate.

## 3. Continuous clock and money-supply rules

Run the economic engine server-side, never from an open browser tab. Use a Cloudflare Worker scheduled handler (Cron Trigger) to check at least hourly for due periods. The recommended default is one simulated day per 24 real hours, adjustable before a season starts. Store timestamps in UTC and display human dates in America/New_York.

At the start of each simulated day, lock the policy version used for that day. Policy changes take effect at the next simulated-day boundary; they must not rewrite an in-progress period.

Daily processing order:

1. Load the active season and policy version.
2. Create configured wages, contract income, and other explicit income.
3. Process member-authorized purchases, venture sales, and supplier orders.
4. Process venture operating costs, payroll, and cost of goods sold.
5. Process living costs, rent, and taxes according to the selected path and policy.
6. Accrue interest only when its funding source and terms are explicit.
7. Validate and post balanced journal entries atomically.
8. Refresh derived balances and daily snapshots.
9. Publish the tick result and explain any shortfall or distress state.

Every automatic event gets a deterministic idempotency key based on season, simulated day, rule, and affected entity. Re-running a tick is a no-op for already-posted events. Downtime catch-up processes each missed period once, in order, without duplicate charges.

Keep separate:

- **Personal outflow:** money leaving one member's account.
- **Circulation:** Orbs transferred among members, ventures, and the city.
- **New issuance:** Orbs entering the economy.
- **Destruction:** Orbs explicitly removed by an audited action.

For every season, preserve this identity:

> Ending Orbs in circulation = Opening Orbs + New issuance − Explicit destruction

Rent, taxes, purchases, wages, and transfers do not reduce total supply when the recipient keeps the Orbs. Gross transaction volume is not money supply.

If automatic baseline demand is enabled, create visible purchases from a capped, pre-funded City Market account. Never silently spend a member's discretionary balance. Stewards must be able to inspect, tune, or pause the market allocation.

## 4. Accounting and financial analysis

The immutable double-entry ledger is the source of truth. Balances, statements, rankings, and charts are derived from posted financial records, not editable account numbers.

### Chart of accounts

Cover assets (member, venture, and city cash; inventory; receivables; loan receivables), liabilities (loans payable and accrued obligations), equity (contributions and retained earnings), revenue, expenses, and currency control for outstanding Orbs.

A journal entry has one or more lines. Each line belongs to one account, has a nonnegative debit or credit, and uses exactly one side. Debits equal credits for the entire entry. Posted entries cannot be edited or deleted; corrections use reversal entries followed by replacement entries.

Example accounting distinctions:

- Initial Orbs are an audited issuance from Treasury, not unexplained profile balances.
- A member's venture investment is an investment asset for the member and contributed capital for the venture, not venture revenue.
- Venture distributions reduce venture cash and pay owners; they are not operating expenses.
- Rent or tax transferred to the City is both an outflow for the payer and a retained balance for the City, not destruction.
- Loans, if added later, create a liability for the borrower and a receivable for the lender; borrowing is not income.

Use D1's SQLite semantics and APIs; do not copy PostgreSQL-only SQL, row-level security policies, pg extensions, or assumptions from the earlier blueprint. D1 does not supply application authorization. All writes must go through authenticated Worker/server handlers that validate the actor, role, ownership, input, available cash, policy version, and idempotency key. Keep authorization checks beside the operation, test them, and ensure no browser code can post journal lines or set balances directly. Use D1 migrations, appropriate constraints/indexes, and a transaction/batch strategy that keeps each posting atomic. Verify D1's current transaction and runtime behavior in implementation rather than assuming PostgreSQL behavior.

### Statements and Economy Pulse

Generate for a selected period:

- **Income Statement:** revenue, COGS, operating expenses, taxes, and net income. "Did I earn a profit?"
- **Cash-Flow Statement:** actual receipts and payments, grouped by operating, investing, and financing activity when appropriate. "Where did cash move?"
- **Balance Sheet:** assets, liabilities, and equity at a point in time. "What do I own, owe, and have as equity?"
- **Ledger:** transactions and journal-line explanations with filters and period selection.

Label each clearly. Profit is not cash; investment is not revenue; debt is not income. A profitable venture may still lack cash to pay bills.

The Overview's **Economy Pulse** answers "Where are Orbs going?" and distinguishes total currency supply from transaction volume. Show opening supply, issuance, destruction, period inflows/outflows, sales, city collections, active ventures, member-versus-venture cash, leading ventures by revenue/margin, low-cash or overdue obligations, and a filterable money-flow view. Use signed amounts and text/icons as well as color. A transaction detail shows amount, sender, recipient, category, timestamp, related venture, reason/rule, and journal lines.

### Case Notes / Analysis Notebook

Provide short templates tied to an identified period and saved data snapshot:

- **Company Analysis:** Is this venture sustainable?
- **Investment Thesis:** What is the case for or against investing?
- **Economic Commentary:** What is changing in the shared economy?
- **Financial Review:** Where did cash or margin leak?

Members can cite a venture, statement, transaction, indicator, and period. Save the cited data snapshot so a note remains historically accurate after the economy changes. Keep access limited to the club and respect alias/privacy settings.

## 5. Ventures and capital market

A venture has a name, sector, borough, product/service, price, unit cost, operating costs, status, and owner shares. Keep initial sectors small: food, retail, professional services, media, and logistics.

Initial lifecycle:

1. Create a venture and define its simple operating model.
2. Record founder contributions and, if enabled, outside equity contributions.
3. Sell to members or a funded, visible simulated market; buy supplies from City suppliers or member ventures.
4. Record wages, rent, taxes, COGS, and other expenses.
5. Show profit, cash flow, available cash, margin, and distress warnings.
6. Reinvest earnings or distribute eligible cash to owners by recorded ownership share.

For v1, implement equity contributions and simple pro-rata distributions only. Defer loans until shortfalls, repayment, interest, and insolvency behavior have been tested. Do not build a stock exchange or complex inventory/supply chain in v1.

## 6. Stewardship and safety

The Steward Room is a restricted destination for two student leaders and one teacher, not a general admin dashboard. Members must not see controls they cannot use.

Owner decisions intentionally left open: whether members must use school email or may use any invited email; whether stewards can see individual member finances or only aggregate data; and which sensitive actions require teacher approval or a second person. Do not silently decide these policies. Until Oumar resolves them, use synthetic test identities, keep individual finances visible only to the matching member in development, and leave real-user identity and sensitive steward operations disabled. Continue work that does not depend on these decisions.

Rules:

- Never edit a member's balance directly; post a reasoned ledger transaction.
- **Proposed, not approved:** require two-person confirmation above a configurable Treasury distribution threshold.
- **Proposed, not approved:** require teacher approval to reset or close a season.
- Version taxes, interest, rent, and living-cost rules; preserve actor, reason, effective date, and before/after values.
- Preserve completed seasons as read-only history; open a new season through recorded opening entries.
- Audit roster, policy, distribution, reset, approval, and access changes.
- Shortfalls create visible arrears or venture-distress states. Do not silently allow negative balances, declare bankruptcy, or delete accounts.
- Keep private member statements private by default; share only aggregate Economy Pulse data unless the member explicitly shares a note.

## 7. Focused experience and screen map

Build phone-first, with the same essential workflows on tablets and desktop. Use a clean NYC financial identity, dark/light toggle only, tabular numerals for amounts, strong contrast, semantic inflow/outflow/warning indicators, and accessible labels. Avoid a bloated theme studio, generic club portal, and crypto-trading visual language.

Five member destinations:

1. **Overview:** balance, today's visible inflows/outflows, Economy Pulse, Weekly Focus, recent transactions, active ventures, and a route to detailed flows.
2. **My Finances:** available cash, period selector, Income Statement, Cash Flow, Balance Sheet, ledger, investments, and transaction details.
3. **Market:** venture directory and filters, My Ventures, create/details, ownership/capital, investment opportunities, and clear review screens before posting sales or investments.
4. **Economy:** alias directory, Treasury, borough/sector activity, money-flow visualization, and shared indicators. Aggregate data is shared; personal statements remain private by default.
5. **Research:** case-note feed, templates, editor, saved statement/venture snapshots, and club comments.

The Steward Room is role-restricted and not in member navigation. Keep everyday navigation short.

### Required onboarding

1. Choose alias and starting path; preview expected income, costs, and first-day cash flow.
2. Receive starting Orbs as a recorded Treasury transaction with a short explanation.
3. Walk through a simulated day: where income came from, what costs were paid, and what the new balance means.

Lock normal app navigation until all required steps are complete. Let users revisit the explanation later. Do not permit accidental bypass or leave users stranded.

## 8. Cloudflare-first technical architecture

### Preserve the repository where it works

The last reported baseline is Vite + Svelte + JavaScript and npm. Verify actual files on the fresh work branch before deciding. Retain the existing UI framework, build tools, tests, CSS conventions, and npm lockfile where compatible. No default switch to Next.js: the project is not Next.js. If Vite/Svelte integration with Cloudflare is technically incompatible, provide the evidence, evaluate the least disruptive alternatives, and make the smallest sound choice independently. Avoid beta framework migrations unless there is a compelling, documented compatibility reason.

### Cloudflare services

- **Cloudflare Worker:** same-origin application/API boundary for all trusted writes and authorization.
- **Worker static assets:** serve the Vite/Svelte build if this fits the repo; use Cloudflare's supported Vite integration where appropriate.
- **D1:** relational records, memberships/roles, seasons/policies, accounts, journal entries/lines, ventures, notes, approvals, tick events, and snapshots.
- **Workers Cron Trigger:** hourly check for due simulated periods and catch-up processing.
- **Optional KV or R2:** add only when a concrete use case requires it; keep v1 notes and ordinary records in D1.
- **Current CLI:** use Cloudflare CLI `cf` for a new project, not Wrangler alongside it. Follow current Cloudflare docs and the existing repository's config if it is already configured.

Cloudflare's currently documented free limits include Workers 100,000 requests/day and 10 ms CPU per invocation, and D1 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage, subject to change. Before any deployment, compare the needed Cron/runtime/storage features and actual expected usage with the live plan limits; do not promise a zero bill. The app should work for about 30 members, but don't optimize for high scale before the accounting and privacy rules are correct.

### Authentication decision

The app needs invite-only member access and server-side roles; Cloudflare hosting alone does not create application identities or permissions. The identity method and email policy are intentionally unresolved. Cloudflare Access email OTP plus a D1 membership/role mapping is a candidate, not an approved choice; verify current access limits and whether it fits student identities before relying on it. Access is not the app's authorization model: every Worker operation must still check D1 membership, role, season status, and ownership. If Access does not fit, choose a secure Cloudflare-compatible invite-only alternative and document tradeoffs. Do not provision Access policies, collect student emails, or create live identity resources until Oumar approves the identity approach.

Do not put API keys, student data, tokens, credentials, or service secrets in source control or browser bundles. Keep local secrets in ignored environment files or approved Cloudflare secret storage. Do not read or expose secrets in logs.

### Suggested data groups

- **Identity:** members, invites or Access identity mapping, memberships, roles.
- **Season/policy:** seasons, policy_versions, simulation_clock, economic_settings.
- **Accounting:** accounts, journal_entries, journal_lines, derived balance_cache, transaction_categories.
- **Engine:** economic_rules, engine_runs, engine_events, economic_snapshots.
- **Ventures:** ventures, venture_owners, products_services, orders, venture_periods.
- **Capital:** investments, distributions; loans only in a later release.
- **Research:** case_notes, note_references with snapshots, comments.
- **Stewardship:** steward_actions, approvals, season_resets.

Use foreign keys, nonnegative amount checks, unique idempotency keys, and indexes by season, account, owner, and effective date where supported. Balances are performance caches only and must reconcile to journal lines. Store money as integer Orbs in the smallest unit accepted by the product; never use floating point for posting or totals.

## 9. Build order and pass/fail checks

1. **Repository and environment preflight:** inspect actual branch, status, package scripts, tests, design docs, and current Cloudflare config. Work only in the remote Startover branch and its local tracking worktree. Record exact base SHA and never touch main or the dirty local checkout.
2. **Foundation:** route shell, responsive navigation, design tokens, an identity boundary with synthetic local test identities, aliases, membership, season, and role checks. Pass when a member cannot access another member's private finances and a non-steward cannot invoke steward actions. Leave the production identity provider, email rule, steward visibility, and sensitive approval matrix open; continue without real member data.
3. **Ledger:** account chart, D1 migrations, journal tables, authenticated posting service, validation, idempotency, reversals, and derived balance cache. Pass when invalid, unbalanced, negative, duplicate, and malformed events are rejected; valid entries reconcile exactly.
4. **Economy clock:** versioned policies, hourly scheduled handler, simulated-day catch-up, wages, living costs, rent, taxes, and issuance tracking. Pass when a simulated 14-day downtime catches up once, repeated runs create no duplicates, and the supply identity balances.
5. **Onboarding and finances:** three-step gated flow, Overview, personal ledger, statements, and transaction details. Pass when every displayed amount traces to ledger lines and navigation stays locked until onboarding completes.
6. **Market and ventures:** create venture, simple sales/costs, founder/equity contributions, ownership, distributions, and optional pre-funded market demand. Pass when a sale updates both parties; investment is never revenue; distributions cannot exceed available cash.
7. **Research and stewardship:** snapshots, notes, Weekly Focus, approvals, audit log, season history/rollover, theme toggle, and responsive/accessibility polish. Pass when snapshots remain historically accurate and high-impact actions require and record the correct approval.

Across the branch, run the repo's actual tests/build/lint/type checks as available, add targeted tests for each accounting and authorization invariant, verify keyboard/screen-reader access and mobile/desktop layouts, and record exact commands/results at the exact commit. Include boundary tests for missing identity, invalid roles, stale policy versions, insufficient cash, retry/duplicate ticks, timezone/day-boundary edges, and simultaneous writes to the same account.

## 10. Before first live season

The implementation may choose sensible defaults for first-season values, but document them in configuration rather than hard-code them: starting allocations and wages/costs for each path, day length, whether funded baseline demand is on, Treasury approval threshold, and whether any loan-like feature is deferred. Do not create a live season or production resources during development.

The first-release success test: roughly 30 members can join one persistent, invite-only Orb economy; every amount has a source and destination; members can understand their own financial position, operate a few ventures, and analyze real consequences; the server cannot double-post money or expose private member records; and leaders can change policies without erasing history.

## 11. Official Cloudflare references

- Cloudflare CLI install/auth: https://developers.cloudflare.com/cf/get-started/
- Cloudflare CLI overview: https://developers.cloudflare.com/cf/
- D1 overview and SQLite semantics: https://developers.cloudflare.com/d1/
- D1 pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Access email OTP: https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/
- Access on Workers: https://developers.cloudflare.com/workers/configuration/cloudflare-access/
