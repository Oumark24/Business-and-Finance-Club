# MH Orbs Product Action Safety Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the unreachable fake-data branch from the actual product and make financial-operation retries reuse a safe request ID without changing server-authoritative behavior.

**Architecture:** Keep the existing root Supabase controller as the product behavior source of truth. Remove only the dead root-controller demo path and its empty active-product banner; leave `main` and `business-finance-public/` untouched. Add a small request-ID registry that stores only a payload fingerprint and opaque ID in tab-scoped `sessionStorage`, falls back to memory if browser storage or Web Crypto is unavailable, and never applies optimistic balances. A duplicate response refreshes server data and uses truthful status copy.

**Tech Stack:** Svelte 5, Vite, JavaScript, CSS, Node's built-in test runner, happy-dom, existing `@supabase/supabase-js` client.

**Spec:** `docs/superpowers/specs/2026-11-19-mh-orbs-frontend-foundation-design.md`; user project brief `pasted_content.txt`, especially §§7–8 (financial safety, testing, no fake functionality).

## Global Constraints

- Keep the live `main` branch and its `business-finance-public/` redirect/preview unchanged; do not push, merge, publish, or deploy.
- Preserve all Supabase Auth, session, account reads, RPC contracts, RLS, migrations, and server-side validation; make no database or Auth configuration changes.
- The authenticated product must remain sign-in-gated, with no root fake-member, fake-account, fake-transaction, or guest-demo path.
- Keep classroom investing's server-backed synthetic quote fixtures; they are real product behavior, not guest-demo account data.
- Never mark a financial action successful or change a balance optimistically; only Supabase RPC results and reconciled reads are authoritative.
- Use no new runtime dependencies and make no calls to a live Supabase project.

## Review Focus

1. **No session or direct `?page=admin`:** show the sign-in view and keep all portal/admin content hidden; test the controller's signed-out event path.
2. **Same action, same normalized inputs, retry after an ambiguous error or reload:** reuse the same operation ID; test both memory and same-tab persistence.
3. **Changed member or action inputs:** create a distinct request ID; do not replay an old transfer/trade under changed values.
4. **Corrupt or unavailable `sessionStorage` / Web Crypto:** fall back safely to in-memory request IDs without throwing or storing raw financial inputs, but fail closed before any financial RPC unless the request ID is durably stored.
5. **`duplicate_request` with successful or failed refresh:** refresh server data and never claim it refreshed when refresh failed; every promise rejection must restore the button.

---

### Task 1: Remove the unreachable product-side demo branch

**Files:**
- Modify: `app.js`
- Modify: `src/App.svelte`, `src/styles/components.css`, `src/styles/shell.css`
- Create: `tests/product-controller-safety.test.mjs`
- Modify: `tests/controller-navigation.test.mjs` only to capture and exercise the existing auth-state callback for a signed-out Admin route
- Preserve: `business-finance-public/` and `main:index.html`

**Interfaces:**
- Keep all authenticated controller functions, page/router selectors, session handling, reads, goal CRUD, and RPC calls.
- Remove only root-app `demoMode` state, fake demo records/helpers, and branches that are reachable solely through the unreferenced root `startDemo`; make product labels unconditional.
- Remove the unused `#demo-banner` shell target and its active `src/styles/` rules. Do not remove public-preview demo controls, styles, tests, or local storage.

- [ ] **Step 1: Write regression tests.** In `tests/product-controller-safety.test.mjs`, assert root `app.js` has no guest-demo entry point/state/helper/fake IDs and the Svelte shell has no demo banner. Extend the controller integration test to navigate to `?page=admin`, dispatch `SIGNED_OUT`, and assert the sign-in shell is visible while `#portal-view` and Admin content are hidden.
- [ ] **Step 2: Run the focused tests and observe intended failures.** Run `node --test tests/product-controller-safety.test.mjs tests/controller-navigation.test.mjs`; the new root-demo assertions should fail on current dead code, not on test setup.
- [ ] **Step 3: Remove the dead root demo code and active empty banner.** Retain every authenticated data/action path and the separate public preview unchanged.
- [ ] **Step 4: Run focused and full root/preview tests.** Run `node --test tests/product-controller-safety.test.mjs tests/controller-navigation.test.mjs` and `npm test`; expect all tests to pass and the separate preview's guest flow to remain intact.
- [ ] **Step 5: Commit the isolated cleanup.** `git add app.js src/App.svelte src/styles/components.css src/styles/shell.css tests/product-controller-safety.test.mjs tests/controller-navigation.test.mjs && git commit -m "refactor: remove unreachable product demo path"`.

### Task 2: Make financial retries safe and action feedback truthful

**Files:**
- Create: `src/lib/financial-request-ids.js`, `tests/financial-request-ids.test.mjs`
- Modify: `app.js`, `tests/controller-navigation.test.mjs`

**Interfaces:**
- `createFinancialRequestIds({ storage, crypto, makeId })` returns async `get(operation, memberId, payload) -> { requestId, persisted }` and synchronous `clear(operation) -> void` methods; clearing removes only that operation's pending record because the controller serializes submissions per operation.
- Persist only `{ version, operation, memberIdHash, payloadHash, requestId }` metadata under a product-specific session key; never write raw recipient, amount, note, quote, or share data. If hashing/storage fails, reuse IDs in memory for this tab, report `persisted: false`, and do not submit a financial RPC.
- A same-operation/same-member/same-payload retry reuses its pending ID until RPC success or a server `duplicate_request`; a changed payload or member receives a new ID.
- `refreshPortal()` reports whether the authenticated data reload completed; existing callers may ignore the boolean.

- [ ] **Step 1: Write failing registry and real-controller tests.** Verify same-payload reuse across store recreation, new IDs for changed inputs/member/operation, clear-after-success, corrupt/unavailable storage fallback, and that stored JSON contains no raw payload. Extend the fake Supabase controller fixture to test transfer/move/trade retries after rejected promises, duplicate-request refresh success/failure, button recovery, request-ID reuse, and zero financial RPC calls when `persisted` is false.
- [ ] **Step 2: Run focused tests and observe intended failures.** Run `node --test tests/financial-request-ids.test.mjs tests/controller-navigation.test.mjs`; missing registry behavior and new controller assertions must fail for the intended reasons.
- [ ] **Step 3: Implement the minimal request-ID registry and wire all three RPC handlers.** Retain IDs through ambiguous failures, fail closed if an ID is memory-only, clear only after confirmed success/duplicate, refresh after every duplicate response, use accurate success/error copy, and restore busy controls in `finally`. Do not edit the SQL/RPC schema or claim a failed refresh succeeded.
- [ ] **Step 4: Run focused and full verification.** Run the focused tests, `npm test`, `npm --prefix functions test`, and `npm run verify:build`; expect no backend/network access and no optimistic financial state.
- [ ] **Step 5: Commit the safety fix.** `git add src/lib/financial-request-ids.js tests/financial-request-ids.test.mjs app.js tests/controller-navigation.test.mjs && git commit -m "fix: make financial retries idempotent"`.

## Self-review

- The plan covers the original brief's no-fake-data, failed-operation, duplicate-action, server-authority, and actual-controller testing requirements without changing backend behavior.
- The preview remains a separate app with its own intentional fictional guest flows; tests and build validation continue to guard that boundary.
- Review focus 1 is owned by Task 1; items 2–5 are owned by Task 2's helper and controller tests.
- There are no new dependencies or cross-task interfaces beyond the request-ID helper introduced by Task 2.
- Execution method: inline on `feat/mh-orbs-frontend-foundation`, per the user's instruction to continue without routine pauses; the existing final-QA Task 5 remains the final release-preparation step after these changes.
