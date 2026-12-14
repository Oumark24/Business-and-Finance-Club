# Blockers and owner decisions

Last updated: 2026-12-09

## 1. Approved visual direction (RESOLVED 2026-12-08; navigation revised 2026-12-09)

**Status:** Resolved by the owner.

The owner approved the design direction in the 2026-12-08 implementation brief:
Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft
Minimalism; dark-first, solid-first surfaces, selective glass, purposeful
gradients, expressive but readable typography, and the established navy/gold
palette. The earlier "refined evolution of the current dark navy + brass
identity" assumption was confirmed as the working direction, with the owner
approving six implementation areas: Home hybrid IA (option C), privacy-banner
de-emphasis, navigation refinement, token-integrity work, docs truth-sync, and
a real-device testing checklist. Task 9 remains deferred (see item 6).

**Navigation revision (owner decision, 2026-12-09):** the drawer close control
is a clearly labeled, compact "Close menu" text button — no X glyph. This
supersedes the 2026-12-08 gold-X clarification recorded during implementation.
The owner also approved widening the swipe-to-open activation region from the
former 40–64px band to a safe inner margin up to about 45% of the viewport
width. Both are implemented on `main` and covered by `tests/nav-gestures.test.mjs`.

## 2. Look Studio / Admin baseline screenshots (tooling issue — resolved for QA)

**Status:** Resolved during final QA.

The first baseline audit accidentally navigated to Look Studio for both the
`look-studio` and `admin` entries. The final QA pass audited the Admin page directly
with scoped selectors (heading, warning box, tabs, panels verified; no overflow at
390×844 or 1440×960), so the delivered evidence no longer depends on the bad baseline.

## 3. Visual inspection is measurement-based

**Status:** Limit of the working environment.

Layout, contrast, target-size, and overflow checks are performed through headless
Chromium DOM/computed-style measurement. The agent cannot view image content, so
human visual review of the screenshots is still recommended before release.

## 4. No physical device verification (deployment is verified)

**Status:** Deployment verified; physical devices remain untested.

Android/mobile behavior is evaluated with Chromium device emulation at 390×844 and
related breakpoints. No physical Android/iOS device was available, so on-device
behavior (notch/gesture-bar safe areas, real touch latency) remains unverified.
Deployment itself is verified: commit `144e37b` pushed to `main`, Pages workflow
[47512685177](https://github.com/Oumark24/Business-and-Finance-Club/actions/runs/47512685177)
succeeded, and the live site serves the matching new bundle (2026-12-05).

## 5. Privacy banner is now a collapsed disclosure (owner confirmation requested)

**Status:** Implemented; owner sign-off requested.

`PRODUCT.md` principle 4 requires browser-local storage limitations to stay visible.
The banner now renders as a compact `<details>`: the always-visible summary line reads
"Local learning simulation · browser only. Privacy and data limits", and one tap
reveals the complete safety copy. Every phrase asserted by `tests/controller-navigation.test.mjs`
remains in the DOM (the suite passes), but the full copy is no longer permanently
expanded above every page.

**Owner action:** confirm the collapsed-but-visible trade-off, or ask to restore the
always-expanded banner (a one-line revert in `src/AuthenticatedApp.svelte` plus the
`.demo-banner` block in `src/styles/components.css`).

## 6. Task 9 approval queue — DEFERRED by owner (2026-12-08)

**Status:** Explicitly deferred by the owner; do not implement.

The owner has postponed the approval-system feature until after the current
design work. Requirements while deferred: keep the existing safe draft-only
behavior (business plans stay untradable drafts, loan requests stay pending
with the uncalled `approveLoan` configuration point in `src/sim/banking.js`);
no approval queue, no admin approval workflows, no new thresholds or
permissions, and no automatic execution of pending actions. The owner will
revisit the approval policy after the design work and before any new feature
work. The three policy questions recorded on 2026-12-02 (approval categories,
thresholds, reviewers) remain the agenda for that discussion.
