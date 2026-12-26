# MHS ORBS blueprint workspace

This workspace is a working record for the unified Business & Finance Club application. It is not an approval to deploy or to treat every documented requirement as implemented.

## Evidence labels

- **CONFIRMED** — explicitly approved product direction.
- **VERIFIED** — checked in the current source, schema, configuration, or tests.
- **PROPOSED** — a technical recommendation or implementation assumption, not a product decision.
- **OPEN** — requires a product decision or further specification.
- **BLOCKED** — cannot be completed safely without additional information or access.

## Current integration baseline

- The original `main` and `Startover` branches are protected. Active implementation is on `vibe/mhs-orbs-unified` in the integration worktree.
- Verified integration commits have been pushed to `origin/vibe/mhs-orbs-unified`; no production deployment, production migration, branch merge, or destructive database operation has been performed.
- The earlier blueprint directory was absent when this work began; this focused record tracks the current implementation rather than claiming to restore unseen files.

## Documents

- [Decision register](06-decision-register.md) — approved direction, verified current state, assumptions, and open questions.

## Current implementation boundary

Verified implementation includes the five-destination shell, account-only registration, session-backed school join/selection, persistent school tenants with separate academic periods, the immutable ledger, integer-hundredth fractional Orbs, the continuous 3.5× clock, and ledger-backed member transfers with account/net-worth projections. Focused tests cover the full migration and scaled API/ledger workflows.

Business application submission and leadership approval are implemented. Core simulated demand, owner terms, employees/payroll, routine expenses, reputation, predefined investments, shortfall retry, quarterly reporting, ownership transfer, impact-based closure, and public/private business projections are connected with focused tests. Resident/business loan origination, scheduled and additional/early repayment, overdue retry, leadership monetary policy, audited supply adjustments, and bounded automatic policy actions are also implemented. Resident assignments, persistent resident ledger activity, academic-period transitions, member-private learning reflections, and learning assessments are implemented with focused tests. Leadership-audited contiguous calendar imports and session-aware assignment transitions are also implemented; the actual NYC calendar source/year and an external AI provider remain open. Ledger-backed refinancing and automatic/leadership hardship adjustments are also implemented with focused tests. Leadership-approved simulated cash requests and persistent record-based notifications with a Home attention panel are implemented as well. Migrations `0028` and `0029` now provide server-backed savings goals/transfers/interest and persistent practice portfolios with ledger-backed trades; focused tests cover exact fees, gains/losses, replay, zero-basis sales, and missed interest periods. The actual NYC calendar dataset/source/year and an external AI provider remain open. Production Worker, D1, Cron, email, and browser behavior remain unverified until the corresponding hosted checks or an authorized non-production deployment are available.
