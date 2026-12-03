# Blockers and known issues

## TODO.md Task 9 — approval queue blocked on owner policy decisions (2026-12-02)

- **Task:** Task 9 — Consequential admin approval queue.
- **Blocker:** SCOPE.md open decision 3 (exact role permissions, approval categories, and thresholds for loans, business launches, high-value assets, and investment moves) is unresolved, and TODO.md Task 9 says to stop and report rather than invent policy.
- **Status:** Task 9 remains blocked on owner policy. The local loan-request path and marketplace model exist, but the strict current-main audit found follow-up gaps in the separate business-launch flow and fixture-sale accounting. Track those frontend fixes in TODO.md Tasks 13+ and PROJECT_AUDIT.md; they do not authorize implementing Task 9 or inventing review rules. Specifically needed from the owner: (1) which action categories require approval, (2) any thresholds or limits, and (3) who may review/approve.
- **What would unblock:** The owner answering the three points above. Task 9 then builds a local-only approval prototype with reasons and an audit trail, labeled as a non-security local workflow. Interim safe defaults already in place: loan requests stay pending with an explicit, uncalled `approveLoan` configuration point (`src/sim/banking.js`), and student marketplace listings remain untradable drafts (`src/sim/marketplace.js`).
- **Last good pushed commit when recorded:** `85368de` (full suite 270/270, `npm run verify:build` green); this historical note was superseded by current `main` `ae1a4a2a88cdc0925ae89c12f46f07fee220e061` and successful CI/deployment run `46999688315` (see `QA_CHECKLIST.md`).

## Separate frontend follow-ups — not owner blockers

The post-roadmap audit records repair work that can proceed without a backend or Task 9 policy. See `TODO.md` Tasks 13+ and `PROJECT_AUDIT.md`. Do not conflate those code fixes with the three owner decisions above.

## Mobile scenario-save test timing — RESOLVED 2026-12-02 (owner commit `2e91d2f`)

- **Test:** `mobile scenario save reveals the complete outcome above the fixed navigation` in `tests/mobile-savings-geometry.test.mjs`.
- **Cause:** The browser test clicked both bound radio inputs and the Save button synchronously; Svelte had not yet rendered the enabled state, so the click hit a disabled button. The application save flow itself worked.
- **Resolution evidence:** Owner commit `2e91d2f` ("test: wait for mobile scenario save state") made the test wait for Save to become enabled. After integrating that commit, the full suite passed 264/264, and 270/270 after Task 8.
