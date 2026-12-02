# Blockers and known issues

## TODO.md Task 9 — approval queue blocked on owner policy decisions (2026-12-02)

- **Task:** Task 9 — Consequential admin approval queue.
- **Blocker:** SCOPE.md open decision 3 (exact role permissions, approval categories, and thresholds for loans, business launches, high-value assets, and investment moves) is unresolved, and TODO.md Task 9 says to stop and report rather than invent policy.
- **Status:** Tasks 7–8 (its code prerequisites) are complete; only the owner decisions are missing. Specifically needed: (1) which action categories require approval, (2) any thresholds or limits, and (3) who may review/approve.
- **What would unblock:** The owner answering the three points above. Task 9 then builds a local-only approval prototype with reasons and an audit trail, labeled as a non-security local workflow. Interim safe defaults already in place: loan requests stay pending with an explicit, uncalled `approveLoan` configuration point (`src/sim/banking.js`), and student marketplace listings remain untradable drafts (`src/sim/marketplace.js`).
- **Last good pushed commit when recorded:** `85368de` (full suite 270/270, `npm run verify:build` green).

## Mobile scenario-save test timing — RESOLVED 2026-12-02 (owner commit `2e91d2f`)

- **Test:** `mobile scenario save reveals the complete outcome above the fixed navigation` in `tests/mobile-savings-geometry.test.mjs`.
- **Cause:** The browser test clicked both bound radio inputs and the Save button synchronously; Svelte had not yet rendered the enabled state, so the click hit a disabled button. The application save flow itself worked.
- **Resolution evidence:** Owner commit `2e91d2f` ("test: wait for mobile scenario save state") made the test wait for Save to become enabled. After integrating that commit, the full suite passed 264/264, and 270/270 after Task 8.
