# MH Orbs — Dark Editorial Fintech design system

This document records the visual system implemented in `src/styles/` and `src/features/look-studio/`. The supplied visual specification is the design authority; source tokens and shared component rules are canonical. This is a visual redesign of the existing product, not a product or data-layer rebuild. Existing content, routes, navigation and behavior remain in place.

## Visual direction

The interface combines a dark luxury-fintech atmosphere with editorial typography and restrained, usable components. The foundation stays charcoal/navy, while blue, copper and selected violet/cool atmospheres vary by route. Glass is selective: some cards are translucent, controls are more opaque, and navigation surfaces are comparatively solid. The background remains visible through glass without trading away text readability.

## Color tokens

| Token | Value | Use |
|---|---|---|
| Obsidian | `#10151F` | Main canvas |
| Deep Navy | `#182435` | Secondary background |
| Graphite | `#222735` | Solid/elevated surface |
| Warm Ivory | `#F5F4EF` | Primary text |
| Silver Slate | `#AEB9C9` | Secondary text |
| Copper Orange | `#FFAD72` | Primary action/accent |
| Burnt Copper | `#E77948` | Secondary accent |
| Champagne | `#FFD2A9` | Highlights and emphasis |
| Success Green | `#8ED9B0` | Positive states |
| Alert Red | `#FF9C9C` | Negative states |

Surface layers are distinct: main glass `rgba(205, 222, 246, 0.075)`, elevated `rgba(255, 255, 255, 0.105)`, secondary/quiet `rgba(255, 255, 255, 0.035)`, and warm tint `rgba(255, 168, 111, 0.105)`. Standard and highlight borders use `rgba(232, 242, 255, 0.19)` and `rgba(255, 221, 192, 0.43)`. Controls use a more opaque `rgba(16, 21, 31, 0.92)` fill. Route-specific radial atmospheres preserve the blue upper-left, warm upper-right and restrained lower cool/violet balance without making every page identical. Look Studio's optional day appearance remains available as an override.

## Typography and spacing

- Bundled **Manrope** (variable weights 400–800) is used for display headings and financial figures; bundled **DM Sans** (variable weights 100–1000) is used for body copy, labels and controls. Both use `font-display: swap` and system fallbacks. Font sources and SIL Open Font License 1.1 notices are in `assets/fonts/` (`SOURCE.txt`, `MANROPE-SOURCE.txt`, `OFL.txt`, and `MANROPE-OFL.txt`).
- Shared page titles use `clamp(2.25rem, 4vw, 3rem)` (36–48px), Manrope weight 780, tight tracking and balanced wrapping. Section headings use the 20–24px range; card headings are about 16px. Body copy is 14–16px, supporting text 12–14px and small metadata 10–12px. Financial values use tabular numerals.
- The spacing scale is 4, 8, 12, 16, 20, 24, 32, 40 and 48px. Common card radii are 20–24px (default Look Studio radius 22px); large surfaces use up to 28px and small nested controls 8–12px.

## Selective Liquid Glass

Panels use transparent tinted fills, layered shadows and a brighter top-edge highlight rather than flat white frosted cards. Default backdrop blur is 3px and is capped at 4px; backdrop saturation is 170%. The SVG definitions in `src/AuthenticatedApp.svelte` provide a radial bevel map and an `feDisplacementMap` at scale 5. CSS opts into `backdrop-filter: url(#liquid-refract)` only when the browser reports support; the normal `blur(...) saturate(170%)` treatment remains the baseline and is not claimed to provide identical refraction. Browsers without backdrop-filter get solid surface fallbacks.

`prefers-reduced-transparency: reduce` replaces glass fills with solid surfaces, removes backdrop blur, and disables the page-level atmosphere/art background. The CSS contract is covered by automated checks, but this browser QA run could not emulate that media preference; its rendered appearance is **not verified**.

## Components and responsive layout

Primary actions use a warm copper/champagne gradient, dark text, a 15px radius and 12px vertical / 16px horizontal padding. Secondary actions use tinted or transparent surfaces and borders. Buttons and controls keep clear interactive states; shared buttons are at least 44px high, form controls at least 46px, and the mobile menu is 44×44px. Panels, forms and data rows use differentiated surface weights rather than identical cards everywhere.

The desktop shell retains the existing top bar, side navigation and content hierarchy. At 760px and below, navigation adapts to an off-canvas menu and fixed four-item bottom bar, while the full page menu remains available. Mobile layout uses one-column cards, safe-area insets and reserved bottom space; wider data tables can scroll horizontally where needed. The 44px menu control and readable, stacked mobile forms are preserved at narrow widths.

## Accessibility and interaction

- Keyboard focus uses a 3px visible outline with 3px offset; controls have scroll margins for the shell. Semantic buttons, inputs, labels and navigation state remain in use.
- `prefers-reduced-motion` collapses transitions/animations and disables smooth scrolling. Look Studio's reduced-motion setting is also respected.
- `prefers-contrast: more` strengthens borders and muted text. `forced-colors: active` uses system colors and removes glass/shadows while keeping focus and selected states visible.
- Financial status is communicated with labels as well as semantic color. Focus, reduced motion, transparency fallbacks and key contrast contracts have automated coverage; actual device/assistive-technology behavior is not inferred beyond those checks.

## Look Studio compatibility

The redesign preserves Look Studio's local persistence contract and public identifiers: storage key `mh-orbs-product-look-studio:v1`, schema version `1`, all 14 style IDs (`minimalism`, `flat-design`, `material-design`, `fluent-design`, `glassmorphism`, `liquid-glass`, `neumorphism`, `claymorphism`, `neo-brutalism`, `cyberpunk`, `y2k-retro-futurism`, `bento-grid`, `aurora-ui`, `isometric-soft-3d`) and all eight page IDs (`overview`, `savings`, `investing`, `business`, `activity`, `profile`, `admin`, `look-studio`).

The default remains dark Liquid Glass with radius 22px, 18px icons, 1.8px icon stroke, comfortable density and standard motion. Default colors are primary `#FFAD72`, secondary `#AEB9C9` and accent `#FFD2A9`. Per-page overrides and saved looks remain browser-local and separate from simulation data, account identity and any future backend. Invalid or unavailable local storage continues to fall back safely.

## Product and data boundaries

This work changes visual presentation only. It adds no backend, account system, server authorization, shared-data service or real roster entry. The product's existing eight routes and local simulation behavior are retained. The real club roster remains blank during development; the admin render below used only the simulated admin persona. Student render checks used one fictional browser-local QA profile, not a real participant.

## Render evidence

All eight existing routes were inspected at **390×844** and **1440×960** after page transitions settled (16 route/viewport combinations). Settled screenshots are retained locally in `/workspace/mh-orbs-qa/` as `mobile-<route>.png` and `desktop-<route>.png`; they are QA artifacts, not committed product assets.

| Route | Mobile title | Desktop title | Horizontal overflow at either size | Notes |
|---|---:|---:|---|---|
| Overview | 36px | 48px | No | Mobile navigation and home summary visible |
| Savings | 36px | 48px | No | Form and empty-target state readable |
| Investing | 36px | 48px | No | Fictional market and trade form render |
| Business | 36px | 48px | No | Business simulation layout adapts to one column |
| Activity | 36px | 48px | No | Shared activity page retains its empty/local states |
| Profile | 36px | 48px | No | Profile facts stack within the viewport width |
| Admin | 36px | 48px | No | Empty roster confirmed in both renders |
| Look Studio | 36px | 48px | No | Appearance controls remain available on mobile and desktop |

Measured across all mobile routes: the navigation menu target was 44×44px. Primary actions measured 12px vertical and 16px horizontal padding, including the admin roster action. The admin roster rendered `0 entries`; no real roster records were created.

**Not verified in this render pass:** visual rendering under `prefers-reduced-transparency: reduce`, and performance profiling on a mid-range Android device. The CSS fallback contract exists, but neither is claimed as visually or physically device-tested.

## Initial verification (2026-12-05)

- `npm test`: **368 passed, 0 failed**.
- `npm run verify:build`: **passed**; the production artifact contains the canonical Svelte entry, seven application assets, the `/Business-and-Finance-Club/` Pages base, and no backend connectors.
- `git diff --check`: **passed**.

## Independent-review follow-up (2026-12-06)

The review found that the original reduced-transparency rule removed glass from components but left the route atmosphere and Look Studio art layers on the `body`. `src/styles/accessibility.css` now sets `body { background-image: none !important; }` inside the reduced-transparency media query, and the design-system regression test requires that behavior. The browser environment still could not emulate this preference, so rendered confirmation remains outstanding.

On this follow-up tree, all **24** tests in `tests/design-system.test.mjs` pass, `npm run verify:build` passes with the GitHub Pages artifact check, and `git diff --check` passes. The **368/368** full-suite result above was run on the preceding redesign commit and was not rerun after this focused accessibility follow-up.
