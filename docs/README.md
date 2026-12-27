# MHS ORBS Documentation Index

This index is the starting point for the repository's documentation. The root [`README.md`](../README.md) covers onboarding and commands; the documents below are the authoritative sources for their topics.

## Authoritative sources

| Topic | Authoritative document | Scope |
|---|---|---|
| Product identity and vision | [`PRODUCT.md`](../PRODUCT.md) | What MHS ORBS is and approved product decisions |
| Approved decision register | [`product/decision-register.md`](product/decision-register.md) | Numbered founder-approved decisions with code/migration evidence |
| Feature status inventory | [`SCOPE.md`](../SCOPE.md) | Approved / Implemented / Tested / Deployed / Pending / Deprecated per feature |
| Architecture | [`architecture/application.md`](architecture/application.md) | Actual frontend, Worker, API, engine, D1, and build structure |
| Local development | [`development/local-setup.md`](development/local-setup.md) | Running the unified Cloudflare-oriented app locally |
| Testing | [`development/testing.md`](development/testing.md) | Test commands, E2E harness, CI workflows, verification boundaries |
| Database and migrations | [`database/schema-and-migrations.md`](database/schema-and-migrations.md) | D1 schema, money scale, ledger integrity, migration chain |
| Authentication, authorization, privacy | [`security/authentication.md`](security/authentication.md) | Sessions, roles, school isolation, secrets, email/Turnstile config |
| Environments and deployment | [`deployment/environments.md`](deployment/environments.md) | Development → Staging → Approval → Production and verified Cloudflare state |
| Known limits and open decisions | [`blocker.md`](../blocker.md) | What is unverified, pending, or intentionally disabled |
| Current verification evidence | [`QA_CHECKLIST.md`](../QA_CHECKLIST.md) | Commands actually run and their results |

Staging provisioning proposal and backup/recovery planning from Google Antigravity (PR #5, pending merge and owner approval): `docs/staging-readiness-plan.md` on `origin/chore/staging-readiness-housekeeping`.

## Status vocabulary

- **Approved** — product decision made.
- **Implemented** — present in code.
- **Tested** — automated or manual verification exists; scope is always stated.
- **Deployed** — running in a named real environment.
- **Pending** — decision, implementation, or verification remains.
- **Deprecated** — intentionally retired; preserved as history.

A local test pass, a configured variable, or a successful build is **not** evidence of a deployed Worker, live Cron, live email, live Turnstile, live external AI, real member data, or backups.

## Historical material

[`history/README.md`](history/README.md) indexes preserved legacy MH Orbs and Startover/NYC Economy documents. They explain design decisions, implementation history, and migration context; they are **not** current product or technical authority.

`DESIGN.md` and `DESIGN_RULEBOOK.md` at the repository root are legacy MH Orbs design references retained for shared token context. A raw legacy session transcript (`handoff.md`) is preserved only on `archive/local-wip-2026-12-08`, not on `main`, and is not documentation. `THIRD_PARTY_NOTICES.md`, `SOURCE.txt`, and `OFL.txt` are legal/font notices.

## Repository structure essentials

- Unified MHS ORBS: `sandbox/index.html`, `src/sandbox/`, `src/sandbox/worker.js`, `vite.cloudflare.config.js`, `cloudflare.config.ts`, `migrations/`, `data/`, `dist-cloudflare/`.
- Legacy browser-local MH ORBS: `index.html`, `src/main.js`, `app.js`, `vite.config.js`, `dist/`.
- Permanent branches: `main` (unified), `legacy-main` and `legacy-startover` / `Startover` (preserved originals).
