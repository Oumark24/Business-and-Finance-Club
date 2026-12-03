# UI/UX polish pass — what changed

> Historical notes from an earlier preview/polish phase. The `business-finance-public/` paths, old test counts, and “not done yet” list below are not the current application or task queue. The canonical app is the root Svelte/Vite application; use `README.md`, `PRODUCT.md`, `SCOPE.md`, `TODO.md`, and `PROJECT_AUDIT.md` for current direction and work. Preserve this history, but do not revive retired preview files or treat the old checklist as current.

Verified in a browser (390px and 1366px) against the live preview in `business-finance-public/`. 15/15 preview tests pass.
The integrated app and isolated preview were validated locally: `npm test` passed (92 app tests and 15 preview tests), `npm --prefix functions test` passed (6 tests), and `npm run verify:build` passed.

## Motion (was: almost none)
- Pages and cards rise in with a staggered 55ms cascade (CSS only; restarts every time a page is shown).
- Balances count up/down (700ms ease-out) and flash green/red on change.
- Hero balance cards have a slow ambient glow and lift on hover (pointer devices only).
- Buttons/nav tabs have press feedback; primary buttons glow on hover.
- Form messages pop in, and now carry a ✓ / ! glyph so status isn't colour-only.
- "Loading…" text becomes a shimmering skeleton (text stays for screen readers, `aria-busy` set).
- Changing page scrolls back to the top. Top bar is sticky, frosted, and gains a shadow on scroll.
- Everything respects `prefers-reduced-motion`.

## Mobile
- Fictional-preview banner: ~180px → ~65px (disclosure title kept; description stays available to screen readers).
- Market table → stacked rows (the Scenario column used to be clipped with no scroll cue).
- Section titles stack instead of wrapping beside their captions.

## Type and touch targets
- Text floor raised to 12px (33 declarations at 9–11.5px before; 0 now). Body 14→15px.
- 44px minimum on buttons, menu toggle, admin tabs/controls; tiny "copy" buttons get a 44px hit area without changing their look.

## Meta
- Added Open Graph / mobile-web-app meta tags.

## Files
- `business-finance-public/index.html` — inline polish layer + enhancer script (no new files, so the six-file artifact rule still holds)
- `business-finance-public/look-studio.css` — type floor only
- `src/styles/motion.css`, `src/features/motion/enhance.js` — same system for the Svelte app (adapted: uses Look Studio's motion setting, keeps its button/nav transitions, no glow because `::after` is a positioned dot there)
- `src/main.js` — imports both; `tests/design-system.test.mjs` — import-order list updated

## Not done yet (next steps)
One-app consolidation, white-label config, bottom tab bar on mobile, DM Sans in the preview, PWA manifest/icons, visual regression tests.
