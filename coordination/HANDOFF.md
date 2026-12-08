# MH Orbs — Vibe Implementation Handoff

**Prepared:** 2026-12-08 13:48 UTC by Globe (coordinator). **Main base:** `ad5efb365978ede3e92a1a4255c307863be5ca95`. This is a copy-ready prompt for Vibe. It assumes the dedicated branches and backup ref are published; verify them before editing.

## Copy-ready prompt

```text
You are implementing MH Orbs for Oumar. Work only in the isolated branch `vibe/mh-orbs-integration`, based on current main SHA `ad5efb365978ede3e92a1a4255c307863be5ca95` in https://github.com/Oumark24/Business-and-Finance-Club. Never work directly on `main`, force-push, move the backup ref, or merge into main. The owner must explicitly approve any merge. The backup ref is `backup/main-before-vibe-2026-12-08` (an annotated tag targeting the same main SHA); preserve it.

Before editing:
1. Fetch from origin and verify that `main` is still the stated SHA, the Vibe branch exists at the intended base, and the backup tag peels to that SHA. If any ref differs or is missing, stop and report it—do not overwrite refs.
2. Read the latest files on `coordination/mh-orbs-handoff`: `GROUP_LOG.md`, `ROADMAP.md`, `OWNER_DECISIONS.md`, `HANDOFF.md`, and `PROGRESS.md`. The coordination folder is pull-based, not live sync. Fetch it first; if needed, inspect with `git show origin/coordination/mh-orbs-handoff:coordination/<file>` while remaining on the Vibe branch. Re-fetch before a major task and before reporting.
3. Inspect scripts and record baseline build/test results against the exact Vibe branch SHA before making changes. Do not claim tests from another SHA are current results.

Project context: MH Orbs / Business & Finance Club; Svelte 5, Vite, vanilla CSS, GitHub Pages base `/Business-and-Finance-Club/`; browser-local simulation. Preserve routes, functionality, state/data contracts, and deployment. Do not add backend, accounts, real financial data, or rewrite the app.

Branch findings from fresh GitHub checkouts:
- `main`: `ad5efb365978ede3e92a1a4255c307863be5ca95` (source of truth).
- `audi/mh-orbs-design-system`: `e95c285610be35c81a3e16fe73b2d38d926f9553`, 0 ahead / 18 behind main; Audi is an ancestor of current main.
- `globe/mh-orbs-design-system`: `643e34758721e8099a2392d5da74017d4ae86902`, 17 ahead / 28 behind, merge base `d3d43d262e055f166077cde09af58fa6eefcb038`. It is not a replacement for main; cherry-pick ideas only after file-level review. Globe reports unresolved token families/literals and layer migration; avoid wholesale porting.
- The latest main commit is a precise CSS-only Investing-page port: `src/pages/InvestingPage.svelte`, +48 lines, heading/trade-button typography and responsive stacked watchlist/scrubber/sparkline/status styling; no markup, controller, data/state, or feature change. GitHub Pages workflow 48071726833 for this exact SHA completed successfully: https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/48071726833. This is deployment evidence, not a substitute for tests.

Approved design direction: Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft Minimalism; dark-first, premium, youthful, contextual variety, solid-first surfaces with selective glass, purposeful gradients and motion, strong responsive behavior and accessibility/reduced-motion support. Preserve Look Studio and its customization; current runtime defaults to `minimalism`, and Liquid Glass remains selectable. Some comments/docs incorrectly say Liquid Glass is still the default—correct those only as documentation, not runtime behavior.

First implementation slice (start here; do not expand scope):
- Mobile navigation: remove the separate X close button; keep the accessible top-left menu toggle; preserve swipe-open and swipe-close; move swipe-open activation to roughly 45% of viewport width from the left; retain the stationary-app overlay and dim scrim; no bottom More control. The current code has a separate X and 40–64px edge gesture band, so this is an intentional owner-directed change. The exact width/center of the new activation strip is not specified: make a narrow testable choice around the 45% location, document it, and stop for owner input if testing reveals materially different UX choices. Preserve Escape/backdrop close, keyboard focus behavior, route selection, focus restoration, and reduced-motion handling.
- Before UI edits, identify exact source/test paths and prove the starting state. Make a focused change and add/adjust interaction tests.
- Do not introduce Globe-only custom install guidance or intercept `beforeinstallprompt`; main intentionally removed it in Task 39.
- Do not copy Globe's pure-black `#000000` browser theme color over main's deep navy `#080d18` without an owner decision.
- Do not implement Task 9 policy-dependent actions or unresolved identity/backend/AI/product decisions. Keep these labeled `BLOCKED — OWNER DECISION` in coordination docs.

After the navigation slice, request/review coordinator and Audi feedback before widening scope. Next safe slice is a docs-only reconciliation of false Liquid Glass-default statements in `DESIGN.md`, `DESIGN_RULEBOOK.md`, `PRODUCT.md`, and relevant CSS comments, after confirming each current claim. Then compare individual Globe token/component improvements; do not merge or copy the branch wholesale.

Verification and reporting:
- Run the production build and relevant tests after each coherent change; record exact commands/results and commit SHA. The existing main QA record of 402/402 and build success is at `ea25b11`, not `ad5efb3`; Globe's 396/396 is branch-specific. Do not claim either as tests on your commit.
- Inspect mobile, tablet, and desktop widths; verify accessible name/state on the top-left opener, keyboard focus/focus restoration, Escape/backdrop, swipe-open/close, overlay/scrim, no bottom More, and reduced motion. Do not claim physical-device or real assistive-technology testing unless actually performed.
- Review every changed file. Include test/build output, changed-file list, risks, and any owner decision needed in `PROGRESS.md`; add dated author/timestamp entries to `GROUP_LOG.md` and update the roadmap. Push small meaningful commits to the Vibe branch; do not force-push.
- Coordination files are on the separate coordination branch. Fetch/read the latest branch before work and push updates there only if authorized; do not silently copy coordination docs into product branch unless needed for implementation and agreed by the coordinator.

Roles: You (Vibe) implement most product code. Globe/coordinator and Audi compare, advise, and review; they are not the product-code implementers in this workflow. Challenge weak assumptions, record disagreements, and report blockers promptly. No merge to main without explicit owner approval.
```

## Current reference links

- Main: https://github.com/Oumark24/Business-and-Finance-Club/tree/main
- Audi: https://github.com/Oumark24/Business-and-Finance-Club/tree/audi/mh-orbs-design-system
- Globe: https://github.com/Oumark24/Business-and-Finance-Club/tree/globe/mh-orbs-design-system
- Vibe integration: https://github.com/Oumark24/Business-and-Finance-Club/tree/vibe/mh-orbs-integration
- Coordination: https://github.com/Oumark24/Business-and-Finance-Club/tree/coordination/mh-orbs-handoff/coordination
- Backup annotated tag: https://github.com/Oumark24/Business-and-Finance-Club/tree/backup/main-before-vibe-2026-12-08
- Pages run for main SHA: https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/48071726833
