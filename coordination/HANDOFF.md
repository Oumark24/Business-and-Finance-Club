# MH Orbs — Vibe Implementation Handoff

**Prepared:** 2026-12-08 14:16 UTC by Globe (coordinator), incorporating Audi's follow-up relayed by the owner. **Main base:** `ad5efb365978ede3e92a1a4255c307863be5ca95`. **Coordination report snapshot at edit start:** `d0129e08b2063a693c96f99ce246221419d1b7b2` (commit time `2026-12-08 14:14:10 UTC`); the earlier `ddf442ccbe647cbf40a12ef8fada9cede4e8ab4c` pointer is historical. This correction updates coordination docs only; fetch the latest coordination ref before acting. This is a copy-ready prompt for Vibe.

## Copy-ready prompt

```text
You are implementing MH Orbs for Oumar. Work only in the isolated branch `vibe/mh-orbs-integration`, based on current main SHA `ad5efb365978ede3e92a1a4255c307863be5ca95` in https://github.com/Oumark24/Business-and-Finance-Club. Never work directly on `main`, force-push, move the backup ref, or merge into main. The owner must explicitly approve any merge. The backup ref is `backup/main-before-vibe-2026-12-08` (an annotated tag targeting the same main SHA); preserve it.

Before editing:
1. Fetch from origin and verify that `main` is still the stated SHA, the Vibe branch exists at the intended base, and the backup tag peels to that SHA. If any ref differs or is missing, stop and report it—do not overwrite refs.
2. Read the latest files on `coordination/mh-orbs-handoff`: `GROUP_LOG.md`, `ROADMAP.md`, `OWNER_DECISIONS.md`, `HANDOFF.md`, and `PROGRESS.md`. The coordination folder is pull-based, not live sync. Fetch it first; if needed, inspect with `git show origin/coordination/mh-orbs-handoff:coordination/<file>` while remaining on the Vibe branch. Re-fetch before a major task and before reporting.
3. Inspect scripts and run/record baseline build/test results on the exact base SHA `ad5efb365978ede3e92a1a4255c307863be5ca95` before making changes. Rerun on each exact candidate SHA. Do not transfer test evidence from another SHA.

Project context: MH Orbs / Business & Finance Club; Svelte 5, Vite, vanilla CSS, GitHub Pages base `/Business-and-Finance-Club/`; browser-local simulation. Preserve routes, functionality, state/data contracts, customization, and deployment. Do not add a backend, accounts, real financial data, or rewrite the app.

Branch findings from fresh GitHub checkouts:
- `main`: `ad5efb365978ede3e92a1a4255c307863be5ca95` (source of truth).
- `audi/mh-orbs-design-system`: `e95c285610be35c81a3e16fe73b2d38d926f9553`, 0 ahead / 18 behind main; Audi is an ancestor of current main.
- `globe/mh-orbs-design-system`: `643e34758721e8099a2392d5da74017d4ae86902`, 17 ahead / 28 behind, merge base `d3d43d262e055f166077cde09af58fa6eefcb038`. It is not a replacement for main; cherry-pick ideas only after file-level review. Globe reports unresolved token families/literals and layer migration; avoid wholesale porting.
- The latest main commit is a precise CSS-only Investing-page port: `src/pages/InvestingPage.svelte`, +48 lines, heading/trade-button typography and responsive stacked watchlist/scrubber/sparkline/status styling; no markup, controller, data/state, or feature change. GitHub Pages workflow 48071726833 for this exact SHA completed successfully: https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/48071726833. This is deployment evidence, not a substitute for tests.

Approved design direction: Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft Minimalism; dark-first, premium, youthful, contextual variety, solid-first surfaces with selective glass, purposeful gradients and motion, strong responsive behavior and accessibility/reduced-motion support. Preserve Look Studio and its customization. At exact main base `ad5efb365978ede3e92a1a4255c307863be5ca95`, inspect `src/features/look-studio/catalog.js`: it contains 14 style entries, not 15, and exports `STYLE_CATALOG`, `STYLE_IDS`, `DEFAULT_STYLE_ID`, and `PAGE_IDS`. Preserve every real ID, the schema and its consumers; do not invent a fifteenth style or rename an ID. Runtime defaults to `minimalism`; Liquid Glass remains selectable. Correct stale Liquid Glass-default claims only as documentation, not runtime behavior.

First implementation slice (start here; do not expand scope):
- Mobile navigation: remove the X glyph, but retain an explicit keyboard-accessible text control labeled “Close menu”. Keep the accessible top-left opener; preserve swipe-open and swipe-close, Escape, backdrop dismissal, destination dismissal, and robust focus management (focus entry/return as appropriate). Put swipe activation about 45% of viewport width from the left. Keep the stationary-app overlay and a dim scrim covering the remaining app. Do not add a bottom More control.
- Acceptance criteria: opening/closing the menu does not move the app shell; the dim scrim covers the remaining app; swipe opens/closes at the approved location; keyboard and screen-reader users can open via the top-left opener and dismiss via the labeled “Close menu” control, Escape, backdrop, or destination; focus is managed/restored; no X glyph and no bottom More.
- The approved direction is explicit and unblocked; no extra owner approval is needed for it. The precise implementation width of a testable swipe activation zone is an engineering detail, not a reason to pause. Do not materially diverge from the approved behavior without owner approval.
- Before UI edits, identify exact source/test paths and prove the starting state. Make a focused change and add/adjust interaction tests. Preserve routes/state, touch targets, responsive behavior, and reduced-motion support.
- Do not introduce Globe-only custom install guidance or intercept `beforeinstallprompt`; main intentionally removed it in Task 39.
- Do not copy Globe's pure-black `#000000` browser theme color over main's deep navy `#080d18` without an owner decision.
- The collapsed privacy notice and Task 9 policy-dependent financial actions remain `BLOCKED — OWNER DECISION`; do not implement them before owner decisions.

After the navigation slice, request/review coordinator and Audi feedback before widening scope. Next safe slice is a docs-only reconciliation of stale design/runtime claims, after checking each against exact current source.

- Include `DESIGN_DECISIONS_60.md` lines 708 and 711. After rechecking main, mark their claims that Liquid Glass is the current default and needs future runtime alignment as historical/superseded: `catalog.js` sets `DEFAULT_STYLE_ID` to `minimalism`, `DEFAULT_PREFERENCES` uses that constant, and Liquid Glass remains selectable. Correct the documentation, not runtime behavior.
- Include `DESIGN_RULEBOOK.md` line 93 as a historical lead, not implementation truth; correct its stale present-tense claims and any verified duplicates in `DESIGN.md`, `PRODUCT.md`, other design docs, or relevant CSS comments. At exact main `ad5efb3`, `responsive.css` sets a fixed drawer width of `min(84vw, 320px)` and a fixed full-viewport scrim rather than shifting the shell; `MobileBottomNavigation.svelte` has Home/Savings/Invest/Activity only (no More); `TopBar.svelte` has a 44px accessible opener in the left grid column, displayed at the mobile breakpoint; `SideNavigation.svelte` currently has an X glyph plus “Close navigation”; and `app.js` opens from a 40–64px band.
- Keep current code distinct from the approved future target: remove the X glyph but retain an explicit text control labeled “Close menu”, keep the top-left opener and stationary overlay/scrim, and move swipe activation to about 45% from the left. The ~45% target is not implemented yet; do not describe it as current behavior. Make no product-code/runtime changes in this documentation-only slice.
- Audi reported additional exact main-`ad5efb3` cleanup leads: `DESIGN.md` lines 15/71 and `src/styles/tokens.css` lines 35–38 describe Liquid Glass as the runtime default; verify each against the exact current code and `catalog.js`/`store.js` (runtime default `minimalism`; Liquid Glass remains selectable). Preserve history: if a statement is no longer current, label it historical/superseded rather than deleting it. Review `PRODUCT.md` line 42 (“customizable liquid-glass”) against current code and capability; decide whether it describes present behavior or historical language, and label it historical if it is no longer current. Do not change runtime behavior.

Then compare individual Globe token/component improvements; do not merge or copy the branch wholesale.

Verification and reporting:
- Historical evidence is SHA-specific: main has 402/402 tests and build success at `ea25b112b71321d073b1d74a41f2e71ca57006a5`; Globe has 396/396 tests and build success at `fab3dad18a5636061c3f5ac6427e106d7e18d9c8`. These are not tests on `ad5efb3` or your candidate. Run baseline build/tests at the exact base and again at each exact candidate SHA; record commands/results/commit.
- Inspect mobile, tablet, and desktop widths; verify accessible name/state on the top-left opener, labeled close control, keyboard focus/focus restoration, Escape/backdrop/destination dismissal, swipe-open/close, stationary shell/scrim, no bottom More, and reduced motion. Do not claim physical-device or real assistive-technology testing unless actually performed.
- Review every changed file. Include test/build output, changed-file list, risks, and any owner decision needed in `PROGRESS.md`; add dated author/timestamp entries to `GROUP_LOG.md` and update the roadmap. Push small meaningful commits to the Vibe branch; do not force-push.
- Coordination files are on the separate coordination branch. Fetch/read the latest branch before work and push updates there only if authorized; do not silently copy coordination docs into product branch unless needed for implementation and agreed by the coordinator.

Roles: You (Vibe) implement most product code. Globe/coordinator and Audi compare, advise, challenge assumptions, and review; they are not product-code implementers in this workflow. Challenge weak assumptions, record disagreements, and report blockers promptly. No merge to main without explicit owner approval.
```

## Current reference links

- Main: https://github.com/Oumark24/Business-and-Finance-Club/tree/main
- Audi: https://github.com/Oumark24/Business-and-Finance-Club/tree/audi/mh-orbs-design-system
- Globe: https://github.com/Oumark24/Business-and-Finance-Club/tree/globe/mh-orbs-design-system
- Vibe integration: https://github.com/Oumark24/Business-and-Finance-Club/tree/vibe/mh-orbs-integration
- Coordination: https://github.com/Oumark24/Business-and-Finance-Club/tree/coordination/mh-orbs-handoff/coordination
- Backup annotated tag: https://github.com/Oumark24/Business-and-Finance-Club/tree/backup/main-before-vibe-2026-12-08
- Pages run for main SHA: https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/48071726833
