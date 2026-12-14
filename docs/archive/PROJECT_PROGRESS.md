# MH Orbs improvement progress

> **Archived 2026-12-13.** This progress log is retained as history. It was written on the pre-merge `feat/mh-orbs-mobile-header-cards` branch, and later work superseded it. Current documentation is indexed in [`../README.md`](../README.md).

Last updated: 2026-12-09 (follow-up header/disclosure review on branch `feat/mh-orbs-mobile-header-cards`)

## Assignment

Improve MH Orbs so it feels like a cohesive, professionally designed, mobile-first
application while preserving its features, simulation rules, onboarding, Look Studio,
and existing routes. Work is delivered in the existing Svelte/Vite application.

## Approved design direction

The owner approved the visual direction on 2026-12-08 (see `blocker.md` item 1):
Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft
Minimalism—dark-first, solid-first surfaces, selective glass, purposeful
gradients, expressive but readable typography, and the established navy/gold
palette.

Earlier in this log, no signed-off visual-direction artifact existed yet, so the
first implementation followed a refined evolution of the existing dark navy +
brass identity. That working assumption was later confirmed as the direction:

- keep the existing token names, semantic colors, and look-studio overrides;
- strengthen hierarchy, spacing rhythm, surface consistency, and mobile ergonomics;
- keep motion restrained and respect reduced-motion/transparency settings.

## Baseline (before changes, measured 2026-12-04)

- No horizontal overflow at 390×844 or 1440×960 on any route.
- Overview mobile document height: **5,529px**; shared-scenario card alone ~1,901px.
- Business mobile document height: **5,041px**.
- Activity mobile page height: **286px** with a generic one-line empty state.
- Page titles used inconsistent sizes: 20px (Savings/Investing/Activity/Profile),
  24px (Business), 26.4px (Look Studio), 29.6px mobile / 36px desktop (Overview).
- Panel padding varied between 0, 16, 18, 20, and 22px; several panels nested panels.
- Overview had five H2-level feature areas plus a duplicated quick-link row.
- The local-simulation privacy banner occupied a large block above every page on mobile.

## Delivered changes (working tree on top of `7cfbad4`)

### Phase 1 — Foundation

- [x] Add a consistent page-header system (`.page-heading`, `.page-kicker`,
      `.page-heading-copy`, `.page-subtitle`) and apply it to all eight pages
      (Overview, Savings, Investing, Business, Activity, Profile, Admin, Look Studio).
      One title size per page (`--font-size-page-title`, `clamp(1.7rem, 3.4vw, 2.15rem)`),
      uppercase kicker eyebrow, muted supporting line, bottom rule.
- [x] Normalize card padding with a fluid `clamp(18px, 2.2vw, 22px)` on card surfaces;
      flatten nested panel chrome inside disclosures (border/radius/shadow removed so
      the disclosure is the surface).
- [x] Add the readable page-title type-scale token; section-level headings keep the
      existing scale.
- [x] Rebuild the empty-state component: dashed surface, orb mark, bold title line and
      a one-sentence "what to do next" copy line, shared by static markup and a new
      `createEmptyState()` helper in `app.js` (12 dynamic render sites updated).
- [x] Tighten entry motion: rise duration multiplier 2.5→2.0, per-element delay
      55→35ms, disclosures included; reduced-motion behavior untouched and retested.

### Phase 2 — Page hierarchy

- [x] Overview: keep shared scenarios first (tested contract), collapse the scenario
      response form into a labelled disclosure (`open` when a saved plan exists),
      cutting its always-on mobile height; page heading unified with the system.
- [x] Savings: unified page heading, structured goal-list empty state.
- [x] Investing: unified page heading, structured positions/trades empty states.
- [x] Business: business simulator stays the hero; marketplace, draft listings, and
      idea form each move behind labelled disclosures (mount order and all tested IDs
      unchanged); page heading with a "Browser-local" status pill.
- [x] Activity: purposeful empty state that names the three local actions that fill
      the log; page heading keeps the Refresh action beside the copy.
- [x] Profile: unified page heading (identity/progress/wealth blocks kept as-is).
- [x] Admin: header joined to the page system; roster-local-only warning box kept.
- [x] Look Studio: header joined to the page system without touching the 14 styles,
      appearance controls, four tabs, or saved looks (look-studio.test.mjs passes).

### Phase 3 — Mobile shell and interaction

- [x] Turn the tall privacy banner into a compact `<details>` notice: the summary line
      ("Local learning simulation · browser only. Privacy and data limits") stays
      visible on every page; one tap reveals the full required safety copy. All
      tested copy phrases remain in the DOM (controller-navigation checks pass).
      **Owner confirmation requested — see `blocker.md` item 5.**
- [x] Add an active-tab indicator to the mobile bottom navigation (accent bar above
      the current tab) reinforcing `aria-current="page"`.
- [x] Keep drawer, scrim, and swipe-gesture behavior unchanged (nav-gestures and
      portal-shell suites pass); mobile section nav on Overview scrolls edge-to-edge
      with hidden scrollbars.
- [x] Improve empty states on mobile so each explains the next local action (above).

### Phase 4 — QA evidence

- [x] Visual/CDP audit of the built `dist` at 390×844 and 1440×960: **no horizontal
      overflow on any of the eight routes** at either viewport.
- [x] Disclosure stress checks: opening the privacy banner, the Overview scenario
      disclosure, and all three Business disclosures introduces no overflow; the
      scenario form is visible and interactive when its disclosure is open.
- [x] Page-heading contract verified per route (scoped selectors): one `h1` per page,
      kicker present, `display: flex` + `space-between`, action controls right-aligned
      on desktop and stacked on mobile.
- [x] Mobile document heights after the work (390×844, saved-scenario state closed):
      Overview 5,207px (was 5,529), Business 3,344px (was 5,041), Activity 1,138px
      (was 286; the empty state now carries real guidance), plus unchanged overflow
      guarantees.
- [x] `npm test` and `npm run verify:build` rerun after the last source edit (results
      in the test log below).

## Changed files

| File | Change |
| --- | --- |
| `src/styles/tokens.css` | Added `--font-size-page-title` |
| `src/styles/components.css` | Page-heading system, demo-banner disclosure styles, first-run-hint layout, card padding clamp, rebuilt empty states |
| `src/styles/pages.css` | Tool-disclosure component used by Overview and Business |
| `src/styles/responsive.css` | Mobile heading stack, active-tab indicator, edge-to-edge overview section nav, disclosure mobile spacing |
| `src/styles/look-studio.css` | Look Studio header joined to the page system |
| `src/styles/motion.css` | Retimed entry motion; mobile heading exception for page headings |
| `src/AuthenticatedApp.svelte` | Privacy banner → compact disclosure (all required copy preserved) |
| `src/pages/OverviewPage.svelte` | Page heading + scenario-response disclosure (+ scoped styles) |
| `src/pages/SavingsPage.svelte` | Page heading + structured empty state |
| `src/pages/InvestingPage.svelte` | Page heading + structured empty states |
| `src/pages/BusinessPage.svelte` | Page heading + three tool disclosures |
| `src/pages/ActivityPage.svelte` | Page heading + purposeful empty state |
| `src/pages/ProfilePage.svelte` | Page heading |
| `src/pages/AdminPage.svelte` | Page heading |
| `src/pages/LookStudioPage.svelte` | Page heading |
| `app.js` | `createEmptyState()` helper; 12 empty-state render sites rewritten with title + next-action copy |
| `PROJECT_PROGRESS.md` | This document |
| `blocker.md` | Owner decisions and limits |

## Test log

| When | Command | Result |
| --- | --- | --- |
| 2026-12-04 (OpenCode baseline, pre-edit) | `npm test` | Started; session ended before completion |
| 2026-12-05, tree as handed over | `npm test` (serialized) | **355/355 passed, 0 failed, 0 skipped** (308.7s) |
| 2026-12-05, tree as handed over | `npm run verify:build` | Passed (canonical Svelte entry, 5 assets, Pages base, no backend connectors) |
| 2026-12-05, after final copy/CSS fixes | `npm test` (serialized) | **355/355 passed, 0 failed, 0 skipped** (299.4s), exit 0 |
| 2026-12-05, after final copy/CSS fixes | `npm run verify:build` | Passed (canonical Svelte entry, 5 assets, Pages base, no backend connectors) |
| 2026-12-09, branch `vibe/mh-orbs-approved-impl` (`4580b25`) | `npm test` (serialized, incl. the responsive overlap sweep) | Passed, exit 0 (suite size grew past 406 tests with the sweep passes) |
| 2026-12-09, same tree | `npm run verify:build` | Passed (canonical Svelte entry, 7 application assets, Pages base, no backend connectors) |

Interim note: the first post-fix rerun caught one banner-copy regression (a tested
`/not shared or synced/i` phrase had been dropped from the rewritten sentence); the
copy was corrected to "Information is not shared or synced with any other device or
service." and the exact-final checks above were rerun clean. Evidence is also recorded
in `QA_CHECKLIST.md` ("UI cohesion and mobile-first polish delivery", 2026-12-05).

### Overnight automated QA cycle (2026-12-09, branch only)

Small, independently verified fixes on `vibe/mh-orbs-approved-impl` (not on `main`):

- Wrong-context boot toast: `.form-message` changes inside hidden pages opened every
  visit with an irrelevant toast; hidden messages are now skipped (regression tested).
- Look Studio light mode: palette buttons and detail cards used raw white-alpha
  borders that vanished on light surfaces; now `color-mix`-based and visible in both
  themes.
- Landscape phones (~844×390): end-of-page clearance was width-capped at 760px, so at
  max scroll the sticky Overview section nav parked under the sticky topbar; the
  clearance is now `max-height`-based.
- Heading order: Cash Flow, Investing, Profile, Savings, and Activity opened their
  first panel with an h3 under the page h1; promoted to h2 with identical styling.
- The responsive sweep (headless Chromium) now enforces: all routes × phone/small
  phone/tablet/tablet-l/desktop/landscape-phone, admin route via persona switch, all
  14 Look Studio presets, expanded + light states, Look Studio tabs, reduced motion,
  no horizontal overflow, no control collisions, 44px touch floor, named controls,
  heading order, and no positive tabindex.

Human device review (Pixel 9a checklist in `QA_CHECKLIST.md`) is still pending with
the owner; automated checks do not replace it.

## Known issues / limits

- Layout, contrast, target-size, and overflow checks are performed with headless
  Chromium DOM/computed-style measurement plus screenshots for human review
  (`/tmp/mh-qa-results.json`, `/tmp/mh-qa2-out.log` in the working session); the agent
  cannot visually inspect PNGs. Human visual review is still recommended.
- No physical Android/iOS device was tested.
- Deployment verified: commit `144e37b` was pushed to `main`, its naturally triggered
  Pages workflow [47512685177](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47512685177)
  succeeded, and the live site serves the matching new bundle (2026-12-05).

## Decisions needing owner approval

See `blocker.md`.

## Follow-up header and disclosure review (2026-12-09; isolated candidate branch)

The follow-up UI work remains on `feat/mh-orbs-mobile-header-cards`; it has not been
merged into `main`.

- [x] Independent review found that an 8px reverse-scroll threshold could leave the
  compact header hidden during a small upward gesture. The regression now verifies
  reveal on a 1px upward scroll; the header reveals on any negative scroll delta while
  retaining the existing downward hide threshold.
- [x] Independent review found a double-escaped disclosure minus marker. The open-state
  CSS now uses one `\2212` escape; a parsed-CSSOM regression verifies the marker.
- [x] Red/green evidence: the 1px-scroll regression failed before the motion change and
  passed after; the disclosure CSSOM regression failed with the double escape and passed
  after correction. Focused motion and Home navigation tests each pass 2/2.
- [x] Fresh serialized `npm test`: **413/413 passed, zero failed or skipped** (303.19s).
- [x] `npm run verify:build`: passed; canonical Svelte entry, 7 application assets,
  GitHub Pages base `/Business-and-Finance-Club/`, and no backend connectors in the
  public bundle. Nonfatal Svelte accessibility warnings remain in untouched
  `BusinessPage.svelte` and `BottomSheet.svelte`.
- [x] Independent follow-up review completed with no Critical, Important, or Minor
  findings. Post-documentation `git diff --check` passed; the changes remain isolated to
  the candidate branch and have not been merged into `main`.
- [ ] Physical iOS/Android device review and actual assistive-technology checks remain
  unperformed; see `QA_CHECKLIST.md`.
