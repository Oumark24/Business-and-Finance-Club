# Blockers and known issues

## Pre-existing failing test on `main` (not caused by Task 1)

- **Test:** `mobile scenario save reveals the complete outcome above the fixed navigation` in `tests/mobile-savings-geometry.test.mjs`.
- **Status:** Open (observed 2026-12-01 while verifying TODO.md Task 1).
- **Evidence:** Fails identically on clean `origin/main` (`6724e7d`) with `node --test --test-name-pattern "mobile scenario save reveals" tests/mobile-savings-geometry.test.mjs`; all other tests pass (`npm test`: 229/230). Unrelated to the reset fix; no code in that area was touched.
- **Needed to unblock:** Owner decision or a small dedicated fix task for the mobile scenario-save scroll/geometry behavior. Not blocking the TODO.md queue.
