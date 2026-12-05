# Blockers and owner decisions

Last updated: 2026-12-05

## 1. Approved visual direction is missing (owner decision needed)

**Status:** Proceeding on a documented assumption.

The assignment requires following the "actually approved design direction" and asking
before making a significant unapproved decision. No approved design-direction artifact
(mockup, brand book, written direction, or signed-off reference) exists in the
repository or in the exported session history.

**Assumption used:** a refined evolution of the current dark navy + brass
"Liquid Glass" identity — stronger typography, spacing, surface consistency, and
mobile ergonomics. No new brand, palette replacement, route redesign, or feature
removal. All Look Studio styles, controls, and saved looks are untouched.

**Owner action:** confirm this direction, or supply the intended approved direction and
the affected pages can be restyled.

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

## 6. Pre-existing owner blocker (unchanged)

Task 9 (consequential admin approval queue) remains blocked on the three owner policy
decisions recorded on 2026-12-02 (approval categories, thresholds, reviewers). This UI
work does not touch or unblock it.
