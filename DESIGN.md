# MH Orbs design system

MH Orbs is a dark-first, finance-oriented product UI. This document records the implemented system in `src/styles/`; treat the source tokens and component rules as canonical. The public no-login preview is a separate fictional surface and is not this product’s design reference.

## Foundation

- **Default appearance:** dark mode (`color-scheme: dark`) with Liquid Glass as the default Look Studio style (`DEFAULT_STYLE_ID = "liquid-glass"`). A light/day theme is implemented as an override, not the baseline.
- **Font:** bundled variable **DM Sans** (`100–1000`, swap), with system sans fallbacks. System sans is also selectable in Look Studio. Use the mono stack for code, IDs, and tabular/amount values.
- **Canvas and surfaces:**
  - Canvas `#080d18`
  - Solid surface `#111a2c`
  - Raised surface `#182338`
  - Muted surface `#263650`
  - Glass surface `rgba(16, 25, 43, .86)`
  - Quiet surface `rgba(18, 27, 45, .64)`
  - Control background `rgba(7, 13, 25, .92)`
- **Text:** primary `#f0f4fc`; muted `#b3bfd3`; subtle `#9eabc2`; accent text `#f1dda8`.
- **Borders:** default `rgba(206, 220, 242, .16)`; strong `rgba(206, 220, 242, .28)`.
- **Brand/action accent:** accent `#dfbd76`; strong/text accent `#f1dda8`; on-accent ink `#241a08`; accent-soft `rgba(223, 189, 118, .12)`; accent-line `rgba(223, 189, 118, .32)`.
- **Semantic colors:** positive `#66d6a5` (soft `rgba(102, 214, 165, .12)`), negative `#ff9298` (soft `rgba(255, 146, 152, .12)`), info `#9abaff` (soft `rgba(154, 186, 255, .12)`), warning `#f1dda8` (soft `rgba(241, 221, 168, .12)`). Use semantic colors with their soft backgrounds and never rely on color alone for status.
- **Rail/top bar:** rail `rgba(12, 19, 34, .94)`, rail hover `#1a2a42`, top bar `rgba(8, 13, 24, .9)`, scrim `rgba(2, 5, 12, .64)`.

The implemented light/day override uses canvas `#eef3f8`, solid surface `#ffffff`, text `#17263b`, muted text `#4d5f75`, accent `#80580a`, on-accent `#ffffff`, and focus ring `#315b9b`. Both dark and light semantic themes are tested for WCAG AA contrast, including normal/muted text and action text on accent.

## Type scale and rhythm

- `xs` `0.75rem`, `sm` `0.875rem`, base `1rem`, `md` `1.125rem`, `lg` `1.25rem`, `xl` `1.5rem`, display `2.25rem`.
- Tight headings use line-height `1.18` and tracking `-0.025em`; body line-height is `1.55`; label tracking is `0.04em` with uppercase labels.
- Page headings are typically `2.25rem` display; auth hero headings are `3.25rem` desktop and `2.35rem` on small screens. Dashboard/admin headings reduce to `1.85rem` on small screens.
- Base spacing tokens: `4, 8, 12, 16, 20, 24, 32, 40, 48px` (`space-1` through `space-12`). Prefer these values and the existing component gaps rather than introducing one-off spacing.

## Shape, elevation, and glass

- Radii: small `8px`, controls `10px`, cards `14px`, panels `16px`, large `20px`, pills `999px`.
- Shadows: panel `0 18px 44px rgba(0, 0, 0, .28)`; raised `0 10px 26px rgba(0, 0, 0, .24)`. Look Studio can select none, soft `0 10px 28px rgba(4, 12, 24, .2)`, or lifted `0 16px 36px rgba(4, 12, 24, .26)`.
- Panels use the active Look Studio border/radius/fill, shadow, and capped backdrop blur. The default Liquid Glass treatment uses translucent fills, gradient color, `18px` blur, and saturation; solid fallback surfaces are required when `backdrop-filter` is unavailable.
- Respect `prefers-reduced-transparency: reduce`: panels, rails, tabs, mobile navigation, and previews become solid with no background image or blur.

## Shell and responsive behavior

- Desktop shell is a sticky 72px top bar, centered `.wrap` (`min(100% - 40px, 1280px)`), and a two-column portal: 214px sticky navigation plus flexible content with a 24px gap. Main content pads 32px top/48px bottom.
- Brand/home affordances retain a minimum 44px touch target; the brand mark is 42px desktop and 36px on small screens.
- At `760px` and below, the portal becomes a single column. The sidebar becomes an off-canvas rail (`max-width: 84vw`, capped at 320px) with a scrim and a fixed five-item bottom navigation. Main content reserves bottom safe-area space.
- Mobile wrap width is `100% - 28px` (or `100% - 24px` below `420px`). Cards and two-column content collapse to one column; admin controls and Look Studio controls stack as needed. Key breakpoints are `1040`, `900`, `820`, `760`, `520`, and `420px`.
- Use horizontal scrolling only for genuinely wide tables/tabs. Preserve readable content, overflow wrapping for IDs/names, and the existing safe-area variable `env(safe-area-inset-bottom, 0px)`.

## Components and interaction rules

- **Panels/cards:** use `.panel` or the established card classes; default padding is generally 18–24px. Cards use the shared border, radius, glass/solid fill, blur, and shadow tokens.
- **Controls:** `.control` is at least 46px high with 10px radius, 13px horizontal padding, strong border, and control background. Textareas are at least 116px high and remain vertically resizable.
- **Buttons/navigation:** buttons and primary navigation controls are at least 44px high; mobile nav tabs are at least 48px. Primary actions use the active Look Studio primary color and readable computed foreground. Secondary actions use raised surfaces; links remain visibly underlined.
- **States:** hover changes surface/border; active buttons translate down 1px; disabled controls use muted surfaces and reduced opacity. Selected navigation/tabs/look choices use accent-soft fill, accent-line border, and clear `aria-current`, `aria-selected`, or `aria-pressed` state.
- **Focus:** every keyboard-focusable control gets a `3px` solid `--color-focus-ring` outline with `3px` offset via `:focus-visible`; controls also receive scroll margin for sticky shell elements. Never remove the focus ring.
- **Motion:** standard transitions are `180ms`, quick interactions `120ms`, emphasis `240ms`, using `cubic-bezier(.2, .75, .25, 1)`. Reduced motion is supported by `prefers-reduced-motion: reduce` and Look Studio’s `reduced` setting; animation/transition durations collapse to near-zero and smooth scrolling becomes instant. Expressive Look Studio motion is `260ms`.
- **Contrast/high contrast:** `prefers-contrast: more` strengthens borders and muted text. `forced-colors: active` switches components to system Canvas/CanvasText/Highlight colors, removes glass/shadows, and preserves visible focus.
- **Icons:** default size `18px`, stroke `1.8`; Look Studio allows size `14–28px` and stroke `1–2.5`. Keep icons supplementary to accessible text/labels.

## Look Studio

Look Studio applies appearance to the global shell or one of these page scopes: `overview`, `savings`, `investing`, `business`, `activity`, `profile`, `admin`, and `look-studio`. Page overrides merge over global settings; resetting a page removes its override and makes it follow global appearance.

### Implemented style identifiers

These are the 14 catalog IDs used by `data-look-style` and persistence:

`minimalism`, `flat-design`, `material-design`, `fluent-design`, `glassmorphism`, `liquid-glass`, `neumorphism`, `claymorphism`, `neo-brutalism`, `cyberpunk`, `y2k-retro-futurism`, `bento-grid`, `aurora-ui`, `isometric-soft-3d`.

Styles share the component API but change real panel fills, border scales/styles, radius scales, background treatments, and blur caps. Liquid Glass is the default; its blur cap is `18px`. Other implemented caps include glassmorphism `14px`, Fluent `10px`, Claymorphism `6px`, and most opaque styles `0–4px` as defined in `look-studio.css`.

### User-adjustable tokens

The default global settings are: style `liquid-glass`; mode `dark`; lighting `night`; colors primary `#e8c477`, secondary `#8bb4cf`, accent `#8ed0cb`; typography `dm-sans`; icon size `18`, stroke `1.8`; radius `16px`; border `subtle`; shadow `soft`; density `comfortable`; art `aurora`; motion `standard`.

Look Studio can adjust:

- **Color and lighting:** three six-digit hex colors; mode `system | light | dark`; lighting `night | dusk | day`; art `none | aurora | orbit | wash`.
- **Details:** typography `dm-sans | system`; border `subtle | defined | bold` mapping to `1px | 1.5px | 2px`; shadow `none | soft | lifted`; density `compact | comfortable | spacious` mapping to `0.9 | 1 | 1.12`; radius `8–28px`; icon size `14–28px`; icon stroke `1–2.5`; motion `reduced | standard | expressive` mapping to `0ms | 180ms | 260ms`.

Color foregrounds for primary, secondary, and accent are computed from contrast against dark `#101827` and light `#ffffff`; use those generated `on-*` values rather than assuming a fixed text color.

## Persistence and product boundaries

- Preferences are stored only in this browser under `mh-orbs-product-look-studio:v1`, with schema version `1`; unavailable or invalid storage safely falls back to defaults for the session.
- Saved looks are local-only, not account or financial data. Names are trimmed and capped at 36 characters. A maximum of 24 presets is retained; presets can be saved, applied, duplicated, removed, and preserved when global appearance is reset.
- Each preset snapshots global settings and page overrides. Values are normalized before storage: unknown enum values are rejected, colors must be six-digit hex, radius/icon ranges are bounded, and malformed schema data is discarded in favor of safe defaults.
- Keep appearance persistence separate from authentication, backend state, and financial data. Do not document browser-local Look Studio settings as synchronized account preferences.
