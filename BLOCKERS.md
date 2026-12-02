# Blockers and known issues

## Mobile scenario-save test timing (resolved locally; not pushed)

- **Test:** `mobile scenario save reveals the complete outcome above the fixed navigation` in `tests/mobile-savings-geometry.test.mjs`.
- **Status:** Fixed locally on `main` at `c0f080c`; changes are uncommitted and unpushed.
- **Cause:** The browser test clicked both bound radio inputs and the Save button synchronously. Svelte had not yet rendered the enabled state, so the click hit a disabled button and no save occurred; the application save flow itself works.
- **Evidence:** The test now waits for Save to become enabled before clicking it. The focused regression passed three consecutive runs, and the full `tests/mobile-savings-geometry.test.mjs` file passed (10/10).
- **Needed to unblock:** None for this test; the fix is test-only. The full repository suite has not been rerun.
