# NYC Economy Sandbox — implementation notes (Startover branch)

Companion to `docs/superpowers/plans/2026-12-18-nyc-economy-sandbox.md` and
`NYC_Economy_Sandbox_Blueprint.md`. Records the mapping from the plan's file
structure to actual repo files and every path/configuration adjustment made
during implementation, with evidence.

## Branch baseline

- Remote base: `origin/main` at `7b261ee03b430cfc99313f6f2d5273e05f7ee2f2`
  (matched the supplied snapshot exactly; no difference to report).
- Branch: remote `Startover` created from that tip; local clean checkout at
  `/home/home/Business-and-Finance-Club-Startover` tracking `origin/Startover`.
- The dirty checkout at `/home/home/Business-and-Finance-Club` was never
  modified, stashed, cleaned, reset, or branch-switched; its uncommitted
  `vite.config.js`, `.cloudflare/`, and `cloudflare.config.ts` were not used
  or imported. Remote `main` was never pushed to or modified.

## Confirmed stack (re-verified on the branch, not assumed)

- Vite 8.3.8, Svelte 5.58, JavaScript ES modules, npm + package-lock.json,
  Node `^22.12.0 || >=24` (local Node v22.23.5).
- Scripts unchanged: `dev`, `build`, `check:artifact`, `verify:build`,
  `preview`, `test` (`node --test tests/*.test.mjs`, node:test, concurrency 1).
  No lint or typecheck script exists; none was claimed.
- Tests live in `tests/*.test.mjs`; sandbox tests follow the same glob with
  `tests/sandbox-*.test.mjs` names. No second test framework was added.
- Root app entries unchanged: `index.html` → `/src/main.js` → `src/App.svelte`;
  Pages base `/Business-and-Finance-Club/`, `dist/` artifact contract enforced
  by `scripts/check-build-artifact.mjs` (unchanged behavior).

## File mapping and path adjustments

| Plan item | Actual path / adjustment |
|---|---|
| `sandbox/index.html` | As planned; separate HTML entry mounting only the sandbox app. |
| `src/sandbox/` tree | As planned: `main.js`, `App.svelte`, `styles.css`, `pages/`, `components/`, `domain/`, `server/`, `worker.js`. |
| Extra `src/sandbox/api-client.js` | Browser fetch helper (adds the dev-only synthetic identity header; production never sends it). |
| Extra `src/sandbox/domain/onboarding.js` | Pure onboarding-gate logic so the lock is testable in Node. |
| Extra `src/sandbox/server/d1.js` | D1 adapter implementing the db port (`batch`/`get`/`all`); local tests use the node:sqlite adapter in `tests/sandbox-test-db.mjs` with the same port. |
| Extra `src/sandbox/server/pulse.js` | Aggregate-only Economy Pulse projection shared by `api.js` and research snapshots (extracted from `api.js`). |
| Extra `tests/sandbox-test-db.mjs` | Shared SQLite test runtime (not matched by the `*.test.mjs` glob, so it is not executed as a test). |
| `migrations/0001_sandbox_core.sql` | As planned, plus two pre-deployment refinements (no D1 database exists yet): account-code uniqueness scoped per owner (`UNIQUE(season_id, owner_type, owner_id, code)`) and a `statement_group` column driving statement projections. Members table intentionally has no email column (identity/email policy stays an open owner decision). |
| `migrations/0002/0003/0004` | As planned (economy clock; ventures; research/stewardship). |
| `vite.cloudflare.config.js` | See plugin findings below. |
| `scripts/check-build-artifact.mjs` | Added `validateSandboxArtifact` and a `--sandbox` CLI mode; existing Pages validation behavior is unchanged. |
| `package.json` | Added devDependency `@cloudflare/vite-plugin` and scripts `build:cloudflare`, `check:sandbox-artifact`. All existing scripts kept byte-identical. |
| `QA_CHECKLIST.md` | Sandbox section appended; historic content untouched. |
| `BLOCKERS.md` | Not created — no unresolved implementation blocker arose; blockers/open decisions are reported in milestone and final reports instead. |

## Cloudflare Vite plugin findings (verified empirically, plugin 2.2.0)

- `@cloudflare/vite-plugin@2.2.0` declares peer support for Vite
  `^7.0.0 || ^8.0.0`, so the official integration supports Vite 8. No
  framework migration was needed and no Wrangler CLI workflow was introduced
  (the plugin is used as a library; Cloudflare project operations remain with
  the `cf` CLI, which is installed but was not used to create any resource).
- The Worker entry is connected through the plugin `config` callback using
  the `entrypoint` key. The config schema rejects `main`
  ("Unrecognized key: main").
- A custom HTML entry must be a **string** rollup input
  (`input: 'sandbox/index.html'`). Object-form inputs make the plugin treat
  HTML files as Worker module entries and fail with
  `[UNRESOLVED_ENTRY] ... cannot be external`.
- The Cloudflare build therefore serves only the sandbox companion; the root
  MH Orbs app remains exclusively on the GitHub Pages build (the plan made
  including both entries conditional on the Worker serving both).
- `publicDir` is disabled in the Cloudflare config so the root app's PWA
  files (`sw.js`, manifest, icons) are not copied into the sandbox artifact.
- Build output: the plugin emits the worker bundle and static assets under
  `.cloudflare/output/v1/workers/default/` (git-ignored). The sandbox
  artifact check validates `assets/sandbox/index.html` with deployment base
  `/` and no backend-connector references.

## Security and privacy properties implemented

- Production fail-closed: `resolveActor` resolves synthetic identities only
  when `SANDBOX_RUNTIME=development|test`; any other value (including absent)
  yields no actor, and no request header grants access (pinned by tests,
  including forged `x-user-id` and `x-sandbox-test-user` headers in
  production mode).
- Matching-member privacy: members read only their own finances and ledger;
  stewards receive aggregate-only projections; cross-owner reads return 403
  with no balance or journal details (pinned by cross-owner API tests).
- Sensitive operations (season reset/close, treasury policy, balance
  adjustments, approval-dependent actions) return
  `operation_disabled_pending_owner_approval` and mutate nothing; no approval
  matrix was inferred (pinned by stewardship tests).
- Ledger invariants: safe-integer Orbs only; one debit/credit side per line;
  exact per-entry balance; immutable posted records via SQLite triggers;
  atomic posting via the db port's batch primitive; unique idempotency keys
  with duplicate short-circuit before validation (no double-charging on
  retry, including replay after a lost clock update).
- Economy invariants: deterministic season/day/rule/entity event keys;
  policy version locked per simulated day; UTC period math is DST-safe;
  shortfalls become visible arrears instead of negative balances; supply
  identity `ending = opening + issuance − destruction` reconciled in tests.
- Research: notes store immutable data snapshots captured at save time;
  hostile note text is stored verbatim and rendered escaped by Svelte.

## Open owner decisions (intentionally undecided, not blockers for local work)

1. School email versus any invited email (no email column or identity
   provider was provisioned).
2. Whether stewards can view individual member finances or only aggregates
   (stewards are aggregate-only in code until decided).
3. The approval matrix for sensitive operations (all such operations remain
   disabled).

## Cloudflare setup still awaiting owner approval

No Cloudflare Access applications/policies, D1 databases, Workers, domains,
secrets, paid resources, or production deployments were created. Before any
remote setup, use `cf` to identify exact resources, limits, and cost
implications for approval. Local code, migrations, tests, and non-secret
configuration only were implemented.
