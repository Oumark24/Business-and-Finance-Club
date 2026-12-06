# MH Orbs — PWA Design System (iOS-native, Android-parity)

**Status:** canonical. This file supersedes prior visual descriptions.
**Product:** client-side Svelte 5 + Vite 8 student finance & marketplace simulator. GitHub Pages, no backend, no account server, no real money.
**Scope:** every screen: Overview, Savings, Investing, Business, Activity, Profile, Admin, Look Studio.
**Implementation contract:** `src/styles/tokens.css` is the only file allowed to contain literal colors, shadows, radii, durations, or font stacks. This document is the only authority for layout geometry and interaction.

---

## 0. Reference → Feature Map

Each reference contributes one domain only. Do not import a reference's other habits.

| # | Reference | MH Orbs surface | Extract exactly | Never import |
|---|---|---|---|---|
| 1 | Apple iOS HIG | App shell: sticky header, tab bar, sheets, all type | SF-scale metrics, semantic surfaces, 20px material blur, 44px targets (48px Android hit area), safe areas, spring curves | Skeuomorphism, large hero images, iOS system blue as brand accent |
| 2 | Monzo | Overview balance, Savings budgets, Activity list | Hero balance block, 8px progress bar, date-grouped inset lists, 40px badge / merchant / amount row | Coral brand color, emoji category icons, marketing cards |
| 3 | Cash App | Peer transfers, Marketplace checkout, transaction status | Centered amount entry, 3×4 keypad, one status pill per transaction with plain reason | Cashtag handles, green brand wash, rounded display font, confetti |
| 4 | Square | Business page: Personal vs Business switcher, seller KPIs, receipts | 36px segmented control, 2-column KPI grid, itemized receipt rows | Square blue, POS hardware imagery, "Take a payment" sales funnel |
| 5 | Duolingo | Onboarding, Savings goals, lesson steps | One concept per card, 4px segmented progress, 50px CTA, calm completion state | Streaks, hearts, countdowns, red guilt nags, mascots, sounds |
| 6 | Khan Academy | Learn cards, glossary terms, mastery states | Checklist pathway, mastery ticks, dotted-underline term trigger → 2-sentence sheet | Video chrome, XP, gamified badges, dense course catalogs |
| 7 | Apple Stocks | Investing watchlist, market detail | 56px watchlist row, ticker + name, 64×24 sparkline, neutral % pill, scrubbed tooltip | Flashing tickers, confetti, "Buy now" urgency, red/green full-row fills |

**Domain isolation rule:** a Monzo list never borrows Cash App keypad styling; a Square KPI never borrows Stocks sparkline chrome. Shared tokens are allowed; shared motifs are not.

---

## 1. Architecture & Stack Constraints

### 1.1 File order (do not reorder)

```
src/main.js
  ./styles/tokens.css      tokens only
  ./styles/base.css        reset, document, type defaults
  ./styles/shell.css       header, rail, tab bar, page frame
  ./styles/components.css  shared primitives (.panel, .btn, rows, pills)
  ./styles/pages.css       route-specific layout
  ./styles/look-studio.css skin editor (exception layer)
  ./styles/responsive.css  breakpoints
  ./styles/motion.css      keyframes + reduced-motion guards
  ./styles/accessibility.css focus, forced-colors, contrast
```

### 1.2 CSS authoring contract

- Vanilla CSS only. **No Tailwind, no CSS-in-JS, no UI kit, no PostCSS nesting, no `@apply`.**
- Every value comes from `var(--token)`. A literal is allowed only for `0`, `100%`, `auto`, `1fr`, grid line numbers, and `calc()` arithmetic around tokens.
- Component CSS lives in the Svelte component's `<style>` block and is scoped by Svelte. Global CSS only in `src/styles/*`.
- `:global()` is banned except for `:global(html)`, `:global(body)`, `:global(#app)`.
- Max selector nesting: 2 levels. Max specificity: `0,3,0`. `!important` is banned outside `@media (forced-colors: active)`.
- Class names: `block`, `block-element`, `block--variant`, `is-state`. No utility classes.
- Never style by tag alone inside a component; always scope with a class.
- One component = one responsibility. A row does not own list padding; a list owns grouping.

### 1.3 Theme resolution

Precedence, highest first:

1. `html[data-theme="light"|"dark"]` — explicit user choice.
2. `html[data-look-light="day"|"night"]` — Look Studio / system resolver writes this.
3. `@media (prefers-color-scheme: dark)`.
4. `:root` — light.

`tokens.css` implements all four. Components must never branch on theme in JS or CSS; they consume `--color-*`. `color-scheme` is set per theme so native controls, scrollbars, and form widgets follow.

`index.html` ships `<html data-look-light="night">` so the first paint is the product's dark default with no white flash. Look Studio replaces that attribute at boot when the saved preference is light or system-light. Never remove the attribute without adding an inline pre-paint theme resolver.

Look Studio exception: it may override `--look-*` (radius, accent, density, blur) only. It may not change spacing, type metrics, layout, or status colors.

### 1.4 PWA viewport & safe areas

`index.html` viewport must be:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)" />
```

`interactive-widget=resizes-content` is ignored by iOS and stops the Android keyboard from covering the keypad and CTA.

- Page frame: `padding-inline: max(var(--page-gutter), var(--safe-area-left)) max(var(--page-gutter), var(--safe-area-right));`
- Sticky header: `padding-top: max(var(--space-2), var(--safe-area-top));` — `env()` is `0` on Android, so the `max()` supplies the base spacing on both platforms.
- Document: `html { background: var(--color-canvas); overscroll-behavior: none; -webkit-tap-highlight-color: var(--tap-highlight); }` — kills Android pull-to-refresh and the blue tap flash.
- Tab bar and sheets: `padding-bottom: calc(var(--space-2) + var(--safe-area-bottom));`
- Scroll containers: `min-height: 100dvh;` (never `100vh` alone), `overscroll-behavior-y: contain;` on sheets.
- Reserve tab-bar space: `padding-bottom: calc(var(--tabbar-total) + var(--space-4));` on `.portal-page`.
- No element may sit inside `env(safe-area-inset-*)` without the matching `max()`.

### 1.5 Offline-first rules

- No remote fonts, images, or icon CDNs. Fonts are bundled in `assets/fonts/`; icons are inline SVG or `@lucide/svelte`.
- `font-display: swap` for every `@font-face`; fallback stack must be metric-compatible (see §3.1).
- Images: inline SVG only. No `<img>` above 32×32 without explicit `width`/`height`.
- Data is local. A failed network call may never block a render or show a spinner over local data.
- Skeletons use `--color-skeleton`; they must never animate for more than 1.2s or loop under reduced motion.

### 1.6 Motion

- Motion explains hierarchy: sheet rises, row presses, list inserts. Nothing loops decoratively.
- Only `transform` and `opacity` may animate. Never animate `height`, `width`, `top`, `left`, `box-shadow`, or `filter`.
- Press: `transform: scale(0.97)` over `100ms var(--spring-press)`.
- Sheet: `transform: translateY(100%) → 0` over `420ms var(--spring-sheet)`.
- Scrim: `opacity 0 → 1` over `240ms var(--ease-out)`.
- `@media (prefers-reduced-motion: reduce)` sets all durations to `0ms` and springs to `linear` (already in tokens). Additionally: no `scroll-behavior: smooth`, no skeleton shimmer, no scale presses.

### 1.7 Platform parity: iOS + Android (normative)

One DOM, one stylesheet, one token file for both platforms. Platform differences are expressed only through tokens and the two `data-platform` hooks below — never through duplicated components.

1. **Platform flag (the only user-agent read allowed).** In `src/main.js`, before mount:
   ```js
   document.documentElement.dataset.platform =
     /android/i.test(navigator.userAgent) ? "android" : "ios";
   ```
   Allowed uses: `--safe-area-top` standalone override (§1.4), haptics guard. Banned: layout, type, or color branching by UA.
2. **Touch targets.** Visual minimum is `var(--touch-min)` = `44px` on both. Android's 48dp rule applies to the hit area: any control shorter than 48px in its padding box gets
   ```css
   .control { position: relative; }
   .control::after { content: ""; position: absolute; inset: calc(var(--hit-slop) * -1); }
   ```
   Rows (`56px`), keys (`64px`), buttons (`50px`), and inputs (`50px`) already clear 48px and need no slop.
3. **Fonts are bundled, not system.** DM Sans (UI) and Manrope (figures) ship in `assets/fonts/`, so Android renders the same metrics as iOS. Roboto must never appear as the first choice; it is a last-resort fallback only. Numeric classes always set both `font-variant-numeric: tabular-nums;` and `font-feature-settings: var(--numeric-features);` — Android Chrome ignores the first in some font stacks.
4. **Status bar and toolbar tint.** `theme-color` equals `--color-canvas` in both schemes, so the iOS status bar and the Android URL bar match the app. The `<html>` element paints `--color-canvas`, which prevents Android's white flash on cold start and on route change.
5. **Gestures.** Android back must close the top sheet before leaving the app: on sheet open call `history.pushState({ sheet: id }, "");` and on `popstate` close the sheet. Never trap back, never push history from a page that has no overlay open.
6. **Press feedback.** Same `transform: scale(0.97)` + fill change on both. No Material ripple, no elevation jump, no `-webkit-tap-highlight-color` flash. Haptics: `navigator.vibrate?.(8)` on keypad key press only; it is a no-op on iOS. Never vibrate on navigation, scroll, or validation errors.
7. **Keyboard.** Every `<input>` and `<textarea>` sets `font-size` ≥ `16px` (prevents iOS zoom and Android resize jump). Focused fields and the keypad live inside a container with `scroll-padding-bottom: calc(var(--tabbar-total) + var(--space-4));`.
8. **No install UI.** No `beforeinstallprompt` banner, no "Add to Home Screen" tooltip, no Android app-install interstitial.

### 1.8 Performance budget

- CSS shipped per route ≤ 60KB gzip. Tokens ≤ 20KB.
- No `backdrop-filter` outside header, tab bar, sheet, and segmented thumb. Maximum 4 concurrent blurred layers.
- No `filter: drop-shadow`. Shadows only via `--shadow-sheet` and `--shadow-key`.
- DOM depth for a list row ≤ 6 elements.

---

## 2. Color & Surface Tokens

### 2.1 Rules

1. Exactly five surface levels: canvas → grouped → card → raised → overlay. Do not invent a sixth.
2. Cards use a hairline, not a shadow. `--shadow-panel` and `--shadow-raised` are transparent by design.
3. Glass is reserved for chrome that content scrolls beneath: header, tab bar, sheet, segmented thumb. Never on a static card.
4. Text hierarchy is four levels. Primary for values and titles; secondary for labels and subtitles; tertiary for metadata and placeholders; quaternary for disabled only.
5. Status color is never the only signal. Always pair with a word (Completed / Pending / Declined) and an icon.
6. No gradients on components. The only gradient in the product is the flat `--screen-atmosphere` fill, which renders one solid color in both themes. No mesh, aurora, or radial washes.

### 2.2 Light theme (`:root`)

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--color-canvas` | `#f2f2f7` | Page background | — |
| `--color-surface-solid` | `#ffffff` | Grouped card, sheet, control | — |
| `--color-surface-raised` | `#ffffff` | Card on canvas | — |
| `--color-surface-muted` | `#e9e9ee` | Segmented track, skeleton base | — |
| `--color-surface-inset` | `#ececf2` | Input wells, progress track | — |
| `--color-surface-glass` | `rgba(255,255,255,0.86)` | Static translucency fallback | — |
| `--color-control` | `#ffffff` | Inputs and keypad keys | — |
| `--color-text` | `#0b0b0f` | Primary text | 17.60:1 on canvas |
| `--color-text-muted` | `#54545c` | Secondary text | 6.72:1 on canvas |
| `--color-text-subtle` | `#6e6e76` | Tertiary metadata | 4.53:1 on canvas |
| `--color-text-quaternary` | `#8a8a92` | Disabled only | 3.07:1 |
| `--color-border` | `rgba(60,60,67,0.12)` | Hairline separator | — |
| `--color-border-strong` | `rgba(60,60,67,0.22)` | Card outline, focused field | — |
| `--color-accent` | `#a34e17` | Primary action, active tab | 5.74:1 with white text |
| `--color-on-accent` | `#ffffff` | Text on accent | 5.74:1 |
| `--color-positive` | `#1b7a45` | Completed, gain | 5.36:1 on white |
| `--color-warning` | `#7a5200` | Pending, caution | 6.92:1 on white |
| `--color-negative` | `#b3261e` | Declined, loss | 6.54:1 on white |
| `--color-info` | `#0b5fbf` | Neutral system notice | 6.17:1 on white |
| `--color-focus-ring` | `#0b5fbf` | Keyboard focus | 6.17:1 on white |
| `--color-topbar` | `rgba(248,248,250,0.82)` | Sticky header material | — |
| `--color-tabbar` | `rgba(249,249,251,0.80)` | Tab bar material | — |
| `--color-scrim` | `rgba(0,0,0,0.32)` | Sheet backdrop | — |

Soft fills: `--color-positive-soft`, `--color-warning-soft`, `--color-negative-soft`, `--color-info-soft`, `--color-accent-soft` are the same hue at `0.10` alpha.

### 2.3 Dark theme (`[data-theme="dark"]`, `[data-look-light="night"]`, OS dark)

| Token | Value | Contrast |
|---|---|---|
| `--color-canvas` | `#000000` | — |
| `--color-surface-solid` | `#1c1c1e` | — |
| `--color-surface-raised` | `#1c1c1e` | — |
| `--color-surface-muted` | `#2c2c2e` | — |
| `--color-surface-inset` | `#2c2c2e` | — |
| `--color-surface-glass` | `rgba(28,28,30,0.72)` | — |
| `--color-text` | `#ffffff` | 21.00:1 on canvas |
| `--color-text-muted` | `#aeaeb2` | 7.69:1 on card |
| `--color-text-subtle` | `#8e8e93` | 5.22:1 on card |
| `--color-text-quaternary` | `#6c6c70` | 3.25:1 |
| `--color-border` | `rgba(255,255,255,0.14)` | — |
| `--color-border-strong` | `rgba(255,255,255,0.24)` | — |
| `--color-accent` | `#ffb27a` | 10.50:1 with `#1a1206` |
| `--color-on-accent` | `#1a1206` | 10.50:1 |
| `--color-positive` | `#4cd97b` | 9.33:1 on card |
| `--color-warning` | `#ffd166` | 11.80:1 on card |
| `--color-negative` | `#ff6b60` | 6.10:1 on card |
| `--color-info` | `#64b5f6` | 7.68:1 on card |
| `--color-focus-ring` | `#ffc79b` | 11.26:1 on card |
| `--color-topbar` | `rgba(0,0,0,0.72)` | — |
| `--color-tabbar` | `rgba(18,18,20,0.78)` | — |
| `--color-scrim` | `rgba(0,0,0,0.60)` | — |

Soft fills use `0.14` alpha in dark.

### 2.4 Hairlines

- Separator inside a grouped list: `0.5px` via `box-shadow: inset 0 -0.5px 0 var(--color-border);` on the row (not `border`, to avoid layout shift).
- Card and control outline: `1px solid var(--color-border-strong)`.
- Header/tab-bar bottom edge: `inset 0 -0.5px 0 var(--color-border)`.
- Never stack two hairlines (row + list) on the same edge. The row owns it; the list clips with `overflow: hidden`.
- At `devicePixelRatio < 1.5`, `0.5px` renders as 1 physical pixel; never emulate with a 1px border plus opacity.

### 2.5 Forbidden color usage

- No raw `#hex`, `rgb()`, or `hsl()` outside `tokens.css`.
- No `opacity` on text to create hierarchy; use the correct text token.
- No tinted background on a whole page. Status tint is limited to a pill (`24px` tall) or a `4px` progress fill.
- No pure black text in dark mode and no pure white text in light mode beyond the tokens.

---

## 3. Typography & Numeric Rules

### 3.1 Stacks (exact)

```css
--font-ui: "DM Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
--font-display: "Manrope", "DM Sans", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
--font-financial: "Manrope", "DM Sans", ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace;
--font-system: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", Roboto, system-ui, sans-serif;
--font-rounded: ui-rounded, "SF Pro Rounded", "Manrope", system-ui, sans-serif;
--font-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
```

- DM Sans = all UI text, labels, body, buttons, inputs, tab labels.
- Manrope = page titles, hero balances, KPI values, watchlist prices.
- `--font-system` is the fallback and is used for system-owned chrome only (none today). Never mix it inside a Manrope/DM Sans block.
- On Apple platforms the SF stack is the fallback before `system-ui`; it must remain intact so an offline font failure still looks native.

### 3.2 Role scale (fixed; no fluid type except page titles)

| Role | Size | Line | Tracking | Weight | Family | Use |
|---|---|---|---|---|---|---|
| Large Title | `34px` | `41px` | `-0.4px` | `700` | display | Overview balance, page hero |
| Title 1 | `28px` | `34px` | `-0.4px` | `700` | display | Sheet title, savings goal title |
| Title 2 | `22px` | `28px` | `-0.35px` | `700` | display | Section title, KPI value |
| Title 3 | `20px` | `25px` | `-0.3px` | `600` | display | Card title, merchant detail |
| Headline | `17px` | `22px` | `-0.43px` | `600` | ui | Row title, list header, nav title |
| Body | `17px` | `22px` | `-0.43px` | `400` | ui | Paragraphs, lesson copy |
| Callout | `16px` | `21px` | `-0.32px` | `400` | ui | Primary body on desktop |
| Subhead | `15px` | `20px` | `-0.24px` | `400` | ui | Company name, secondary row |
| Footnote | `13px` | `18px` | `-0.08px` | `400` | ui | Timestamps, status reasons |
| Caption 1 | `12px` | `16px` | `0` | `400` | ui | Metadata, KPI labels |
| Caption 2 | `11px` | `13px` | `0.07px` | `400` | ui | Non-essential badges only |
| Tab label | `12px` | `14px` | `0` | `500` | ui | Bottom tab labels (accessibility floor) |

Rules:
- Never use `11px` for anything a user must read to act. Minimum actionable size is `12px`.
- Line height is unitless only in prose blocks (`1.55` legacy). Component roles use the exact px above.
- Max line measure: `68ch` for prose, `42ch` for sheet copy.
- No `text-transform: uppercase` on money, names, or statuses. Uppercase is allowed only for `12px` section eyebrows with `letter-spacing: 0.06em`.
- Truncate merchant names at one line with `text-overflow: ellipsis`; never truncate amounts or status labels.

### 3.3 Numeric rules

```css
.tnum,
.amount-value,
.balance-amount,
.kpi-value,
.market-price,
.activity-amount,
.position-row > strong,
.receipt-row dd {
  font-family: var(--font-financial);
  font-variant-numeric: tabular-nums lining-nums;
  font-feature-settings: "tnum" 1, "lnum" 1;
  letter-spacing: 0;
}
```

- Every currency, percentage, share count, date, time, and keypad digit uses tabular numerals.
- Amounts are right-aligned in rows and use `white-space: nowrap`.
- Negative amounts use a leading minus (`−$4.50`), never parentheses or red-only.
- Currency symbol size equals the amount size in rows; in hero balances the symbol is `0.6em` and baseline-aligned.
- Rounding display: 2 decimals for currency, 1 for percentages, 0 for whole shares. Never show more precision than stored.

---

## 4. Spacing, Radius & Elevation

### 4.1 Spacing scale

`4, 8, 12, 16, 20, 24, 32, 40, 48` → `--space-1 … --space-12`. No other values.

| Context | Value |
|---|---|
| Icon ↔ label | `8px` |
| Badge ↔ row text | `12px` |
| Row horizontal padding | `16px` |
| Card padding | `16px` (compact) / `20px` (default) |
| Section gap | `24px` |
| Page gutter | `16px` phone, `24px` ≥ 760px |
| List group gap | `24px` |
| Sheet content padding | `16px` horizontal, `8px` top after grabber |
| Tab bar icon ↔ label | `3px` |

### 4.2 Radius

| Token | Value | Applies to |
|---|---|---|
| `--radius-xs` | `6px` | Inline code, tiny chips |
| `--radius-badge` | `10px` | Category badges, segmented control, tab highlight |
| `--radius-control` | `12px` | Inputs, selects, search fields |
| `--radius-button` | `14px` | All buttons, keypad keys |
| `--radius-card` | `16px` | Grouped cards, KPI cards, lesson cards |
| `--radius-panel` | `20px` | Desktop panels |
| `--radius-sheet` | `24px` | Bottom sheet top corners |
| `--radius-pill` | `999px` | Status pills, progress bars, grabber |

Nested rule: inner radius = outer radius − padding. A `16px` card with `16px` padding contains `0px`-radius full-bleed rows; with `12px` padding it contains a `4px` inner element. Never place a `16px` child inside a `16px` parent with `8px` padding.

### 4.3 Elevation

- Level 0: canvas.
- Level 1: card — `1px` hairline, no shadow.
- Level 2: sticky chrome — material blur + `0.5px` bottom hairline.
- Level 3: sheet — `--shadow-sheet` only.
- Level 4: toast — `--shadow-sheet`, `1px` hairline.
- `--shadow-key` is a `1px` bottom edge on keypad keys, not a blur.
- Maximum blur radius in the product: `32px`, used only by `--shadow-sheet`.

---

## 5. Component Blueprints

All CSS below is copy-paste ready and assumes `tokens.css` is loaded. Every component is a `<section>`/`<div>` with a class; no inline styles.

### 5.1 App shell: sticky header + bottom tab bar

```
┌──────────────────────────────────────────┐
│ safe-area-top                            │
├──────────────────────────────────────────┤
│ [back]        Activity          [filter] │ 44px sticky, blur 20
├──────────────────────────────────────────┤
│                                          │
│  content, max-width 680, gutter 16       │
│                                          │
├──────────────────────────────────────────┤
│  ◉ Home   ▤ Activity   ◔ Invest   ◍ You  │ 49px + safe-bottom
└──────────────────────────────────────────┘
```

```html
<header class="mh-header" data-collapsed="false">
  <button class="mh-header__icon" aria-label="Back">…</button>
  <h1 class="mh-header__title">Activity</h1>
  <button class="mh-header__icon" aria-label="Filter">…</button>
</header>

<nav class="mh-tabbar" aria-label="Primary">
  <a class="mh-tab" href="#/overview" aria-current="page">
    <svg class="mh-tab__icon" aria-hidden="true">…</svg>
    <span>Home</span>
  </a>
  <!-- 4 tabs total, never 5 on phones -->
</nav>
```

```css
.mh-header {
  position: sticky;
  z-index: var(--z-sticky);
  top: 0;
  display: grid;
  grid-template-columns: var(--touch-min) 1fr var(--touch-min);
  align-items: center;
  min-height: calc(var(--header-height) + var(--safe-area-top));
  padding: var(--safe-area-top) max(var(--space-2), var(--safe-area-left)) 0 max(var(--space-2), var(--safe-area-right));
  box-shadow: inset 0 -0.5px 0 var(--color-border);
  background: var(--color-topbar);
  backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate));
  -webkit-backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate));
}

.mh-header__title {
  margin: 0;
  overflow: hidden;
  color: var(--color-text);
  font-family: var(--font-ui);
  font-size: var(--type-headline-size);
  font-weight: var(--type-headline-weight);
  line-height: var(--type-headline-line);
  letter-spacing: var(--type-headline-tracking);
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mh-header__icon {
  display: grid;
  width: var(--touch-min);
  height: var(--touch-min);
  place-items: center;
  border: 0;
  border-radius: var(--radius-badge);
  color: var(--color-accent);
  background: transparent;
  transition: background-color var(--duration-quick) var(--ease-out), transform var(--duration-instant) var(--spring-press);
}

.mh-header__icon:active { background: var(--color-fill-quaternary); transform: scale(0.96); }

.mh-tabbar {
  position: fixed;
  z-index: var(--z-tabbar);
  inset: auto 0 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  height: var(--tabbar-total);
  padding: var(--space-1) max(var(--space-2), var(--safe-area-left)) var(--safe-area-bottom) max(var(--space-2), var(--safe-area-right));
  border-top: 0.5px solid var(--color-border);
  background: var(--color-tabbar);
  backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate));
  -webkit-backdrop-filter: blur(var(--material-blur)) saturate(var(--material-saturate));
}

.mh-tab {
  display: flex;
  min-height: var(--touch-min);
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 3px;
  border-radius: var(--radius-badge);
  color: var(--color-text-muted);
  font-size: var(--type-tab-label-size);
  font-weight: var(--type-tab-label-weight);
  line-height: var(--type-tab-label-line);
  text-decoration: none;
}

.mh-tab[aria-current="page"] { color: var(--color-accent); }
.mh-tab__icon { width: 24px; height: 24px; stroke-width: 1.8; }
```

Rules: exactly 4 tabs; no badges on tabs except a `6px` accent dot offset `top: 8px; right: calc(50% - 16px)`; active tab changes tint only, not weight or size; tab bar never hides on scroll.

### 5.2 iOS bottom sheet

```
        ┌───────────────┐  scrim 0.32 / 0.60
        │     ▬ 36×5    │  grabber
        │  Title 22/700 │
        │  body 17/400  │
        │               │
        │  [ Primary ]  │ 50px
        └───────────────┘  radius 24, safe-bottom
```

```html
<div class="mh-sheet-root" data-open="false">
  <div class="mh-sheet__scrim" data-sheet-close></div>
  <section class="mh-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="mh-sheet__grabber" aria-hidden="true"></div>
    <header class="mh-sheet__head">
      <h2 class="mh-sheet__title" id="sheet-title">What is a budget?</h2>
      <button class="mh-sheet__close" aria-label="Close">…</button>
    </header>
    <div class="mh-sheet__body">…</div>
    <footer class="mh-sheet__foot"><button class="mh-btn mh-btn--primary">Got it</button></footer>
  </section>
</div>
```

```css
.mh-sheet-root { position: fixed; z-index: var(--z-sheet); inset: 0; display: grid; align-items: end; pointer-events: none; visibility: hidden; }
.mh-sheet-root[data-open="true"] { pointer-events: auto; visibility: visible; }
.mh-sheet__scrim {
  position: absolute; inset: 0;
  background: var(--color-scrim);
  opacity: 0;
  transition: opacity var(--duration-emphasis) var(--ease-out);
}
.mh-sheet {
  position: relative;
  width: min(100%, var(--sheet-max-width));
  max-height: calc(100dvh - var(--space-8) - var(--safe-area-top));
  margin-inline: auto;
  padding: var(--space-2) var(--space-4) calc(var(--space-4) + var(--safe-area-bottom));
  overflow-y: auto;
  overscroll-behavior-y: contain;
  border-radius: var(--radius-sheet) var(--radius-sheet) 0 0;
  background: var(--color-surface-solid);
  box-shadow: var(--shadow-sheet);
  transform: translateY(100%);
  transition: transform var(--duration-sheet) var(--spring-sheet);
}
.mh-sheet-root[data-open="true"] .mh-sheet { transform: translateY(0); }
.mh-sheet-root[data-open="true"] .mh-sheet__scrim { opacity: 1; }
.mh-sheet__grabber {
  width: 36px; height: 5px;
  margin: 0 auto var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--color-border-strong);
}
.mh-sheet__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--type-title-2-size);
  font-weight: var(--type-title-2-weight);
  line-height: var(--type-title-2-line);
  letter-spacing: var(--type-title-2-tracking);
}
.mh-sheet__body { padding-block: var(--space-3); color: var(--color-text); font-size: var(--type-body-size); line-height: var(--type-body-line); }
.mh-sheet__foot { display: grid; gap: var(--space-2); padding-top: var(--space-2); }
```

Behavior: opening sets `data-open="true"`, locks `body { overflow: hidden }`, moves focus to the title (`tabindex="-1"`). Closing restores focus to the trigger. Drag-to-dismiss when `translateY > 120px` or velocity `> 0.5px/ms`; otherwise spring back. Escape and scrim tap close. Never stack two sheets; the second replaces the first.

### 5.3 Monzo-style grouped transaction list

```
Today                              ← 13/600 muted, 8px below
┌──────────────────────────────────┐
│ (40)  Trader Joe's      −$42.18  │ 64px
│  🛒   Groceries                  │ 13/400 muted
├──────────────────────────────────┤ 0.5px, inset 68px
│ (40)  Club dues         −$5.00   │
│  🪙   Marketplace                │
└──────────────────────────────────┘
Yesterday
┌──────────────────────────────────┐
│ …                                │
└──────────────────────────────────┘
```

```html
<section class="mh-list-group" aria-labelledby="day-today">
  <h2 class="mh-list-group__label" id="day-today">Today</h2>
  <ul class="mh-list">
    <li class="mh-row">
      <a class="mh-row__link" href="#/activity/123">
        <span class="mh-row__badge" aria-hidden="true">…</span>
        <span class="mh-row__text">
          <span class="mh-row__title">Trader Joe's</span>
          <span class="mh-row__sub">Groceries · Completed</span>
        </span>
        <span class="mh-row__amount tnum">−$42.18</span>
      </a>
    </li>
  </ul>
</section>
```

```css
.mh-list-group { display: grid; gap: var(--space-2); }
.mh-list-group__label {
  margin: 0;
  padding-inline: var(--space-4);
  color: var(--color-text-muted);
  font-size: var(--type-footnote-size);
  font-weight: var(--weight-semibold);
  line-height: var(--type-footnote-line);
  letter-spacing: 0.02em;
}
.mh-list {
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-card);
  background: var(--color-surface-solid);
  list-style: none;
}
.mh-row + .mh-row .mh-row__link { box-shadow: inset 0 0.5px 0 var(--color-border); }
.mh-row__link {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-3);
  min-height: 64px;
  padding: var(--space-2) var(--space-4);
  color: inherit;
  text-decoration: none;
  transition: background-color var(--duration-quick) var(--ease-out);
}
.mh-row__link:active { background: var(--color-fill-quaternary); }
.mh-row__badge {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: var(--radius-badge);
  color: var(--color-accent);
  background: var(--color-accent-soft);
}
.mh-row__text { display: grid; min-width: 0; gap: 2px; }
.mh-row__title {
  overflow: hidden;
  color: var(--color-text);
  font-size: var(--type-headline-size);
  font-weight: var(--weight-medium);
  line-height: 20px;
  letter-spacing: var(--type-headline-tracking);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mh-row__sub {
  overflow: hidden;
  color: var(--color-text-muted);
  font-size: var(--type-footnote-size);
  line-height: var(--type-footnote-line);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mh-row__amount {
  color: var(--color-text);
  font-size: var(--type-headline-size);
  font-weight: var(--weight-semibold);
  line-height: 22px;
  text-align: right;
  white-space: nowrap;
}
.mh-row__amount[data-direction="in"] { color: var(--color-positive); }
```

Hero balance block above the list:

```css
.mh-balance { display: grid; gap: var(--space-1); padding: var(--space-5) var(--space-4) var(--space-6); }
.mh-balance__label { color: var(--color-text-muted); font-size: var(--type-footnote-size); }
.mh-balance__value {
  margin: 0;
  color: var(--color-text);
  font-family: var(--font-display);
  font-size: var(--type-large-title-size);
  font-weight: var(--weight-display);
  line-height: var(--type-large-title-line);
  letter-spacing: var(--type-large-title-tracking);
  font-variant-numeric: tabular-nums lining-nums;
}
.mh-budget { display: grid; gap: var(--space-2); }
.mh-budget__track { height: 8px; overflow: hidden; border-radius: var(--radius-pill); background: var(--color-surface-inset); }
.mh-budget__fill { height: 100%; border-radius: var(--radius-pill); background: var(--color-accent); transition: width var(--duration-emphasis) var(--ease-out); }
.mh-budget__fill[data-state="over"] { background: var(--color-negative); }
```

Rules: max one hero balance per screen; budget fill width is inline `style="width: 62%"` (the only allowed inline style); never show more than 3 budget rows before "See all".

### 5.4 Cash App-style amount keypad + status pill

```
                $ 42.18          ← 48/56 Manrope 700 tabular
        ┌─────┬─────┬─────┐
        │  1  │  2  │  3  │      64px keys, 8px gap
        ├─────┼─────┼─────┤
        │  4  │  5  │  6  │
        ├─────┼─────┼─────┤
        │  7  │  8  │  9  │
        ├─────┼─────┼─────┤
        │  .  │  0  │ ⌫  │
        └─────┴─────┴─────┘
        [   Send $42.18   ]      50px, radius 14
```

```html
<div class="mh-p2p">
  <output class="mh-p2p__amount tnum" aria-live="polite">$42.18</output>
  <div class="mh-keypad" role="group" aria-label="Amount keypad">
    <button class="mh-key" data-key="1">1</button>
    <!-- … 2–9, ., 0, backspace -->
  </div>
  <button class="mh-btn mh-btn--primary mh-btn--block">Send $42.18</button>
</div>
```

```css
.mh-p2p { display: grid; gap: var(--space-6); padding: var(--space-6) var(--space-4) calc(var(--space-6) + var(--safe-area-bottom)); }
.mh-p2p__amount {
  min-height: 56px;
  color: var(--color-text);
  font-family: var(--font-display);
  font-size: 48px;
  font-weight: var(--weight-bold);
  line-height: 56px;
  letter-spacing: -0.5px;
  text-align: center;
}
.mh-keypad { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-2); }
.mh-key {
  min-height: var(--keypad-key-height);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-button);
  color: var(--color-text);
  background: var(--color-control);
  box-shadow: var(--shadow-key);
  font-size: 24px;
  font-weight: var(--weight-medium);
  font-variant-numeric: tabular-nums;
  transition: transform var(--duration-instant) var(--spring-press), background-color var(--duration-instant) linear;
}
.mh-key:active { background: var(--color-control-pressed); transform: scale(0.97); }
.mh-key[data-key="backspace"] { color: var(--color-text-muted); }

.mh-btn {
  display: inline-flex;
  min-height: var(--control-min-height);
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: 1px solid transparent;
  border-radius: var(--radius-button);
  font-size: var(--type-headline-size);
  font-weight: var(--weight-semibold);
  line-height: 22px;
}
.mh-btn--primary { color: var(--color-on-accent); background: var(--color-accent); }
.mh-btn--block { width: 100%; }
.mh-btn:active { transform: scale(0.98); }
.mh-btn:focus-visible { outline: 3px solid var(--color-focus-ring); outline-offset: 3px; }
```

Status pill (one per transaction, always with a word):

```html
<span class="mh-status" data-state="pending"><span class="mh-status__dot" aria-hidden="true"></span>Pending</span>
<p class="mh-status__reason">The club treasurer hasn’t approved this transfer yet.</p>
```

```css
.mh-status {
  display: inline-flex;
  height: 24px;
  align-items: center;
  gap: 6px;
  padding-inline: var(--space-2);
  border-radius: var(--radius-pill);
  font-size: var(--type-caption-1-size);
  font-weight: var(--weight-semibold);
  line-height: 1;
}
.mh-status__dot { width: 6px; height: 6px; border-radius: var(--radius-pill); background: currentColor; }
.mh-status[data-state="completed"] { color: var(--color-positive); background: var(--color-positive-soft); }
.mh-status[data-state="pending"] { color: var(--color-warning); background: var(--color-warning-soft); }
.mh-status[data-state="declined"] { color: var(--color-negative); background: var(--color-negative-soft); }
.mh-status__reason { margin: var(--space-1) 0 0; color: var(--color-text-muted); font-size: var(--type-footnote-size); line-height: var(--type-footnote-line); }
```

Copy rules: reasons are one sentence, ≤ 90 characters, plain English, no codes. Declined example: "Your balance is $3.00 short. Add money or send a smaller amount." Never "Error 402".

### 5.5 Square-style Personal/Business switcher + KPI grid

```
┌──────────────────────────────┐
│  Personal  │   Business      │ 36px track, 2px inset, thumb white
└──────────────────────────────┘
┌──────────────┬───────────────┐
│ Gross sales  │ Orders        │ 96px min, 16 padding
│ $128.40      │ 14            │ 22/700 tabular
│ +$12.00 today│ 2 pending     │ 12/400 muted
└──────────────┴───────────────┘
```

```html
<div class="mh-segment" role="tablist" aria-label="Ledger">
  <button class="mh-segment__item" role="tab" aria-selected="true">Personal</button>
  <button class="mh-segment__item" role="tab" aria-selected="false">Business</button>
</div>
<div class="mh-kpi-grid">
  <article class="mh-kpi"><p class="mh-kpi__label">Gross sales</p><p class="mh-kpi__value tnum">$128.40</p><p class="mh-kpi__delta">+$12.00 today</p></article>
</div>
```

```css
.mh-segment {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  min-height: var(--touch-min);
  padding: 4px;
  border-radius: var(--radius-badge);
  background: var(--color-surface-muted);
}
.mh-segment__item {
  min-height: 36px;
  border: 0;
  border-radius: 8px;
  color: var(--color-text-muted);
  background: transparent;
  font-size: var(--type-footnote-size);
  font-weight: var(--weight-semibold);
  line-height: 1;
}
.mh-segment__item[aria-selected="true"] {
  color: var(--color-text);
  background: var(--color-surface-solid);
  box-shadow: 0 1px 2px var(--color-shadow);
}
.mh-kpi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.mh-kpi {
  display: grid;
  gap: var(--space-1);
  min-height: 96px;
  padding: var(--space-4);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-card);
  background: var(--color-surface-solid);
}
.mh-kpi__label { margin: 0; color: var(--color-text-muted); font-size: var(--type-caption-1-size); line-height: var(--type-caption-1-line); }
.mh-kpi__value { margin: 0; color: var(--color-text); font-family: var(--font-financial); font-size: var(--type-title-2-size); font-weight: var(--weight-bold); line-height: var(--type-title-2-line); }
.mh-kpi__delta { margin: 0; color: var(--color-text-muted); font-size: var(--type-caption-1-size); line-height: var(--type-caption-1-line); }
```

Rules: exactly 2 columns, never 3 on phones; KPIs are read-only; Personal ≠ Business data never shares a card; switching modes changes the ledger scope and header subtitle, not the layout. At ≥ 760px the grid may become 4 columns with the same `8px` gap and `96px` min height.

### 5.6 Duolingo/Khan lesson card + inline glossary

```
┌────────────────────────────────┐
│ ▬▬▬▬▬▬▬▬░░░░░░  2 of 5         │ 4px progress
│ Build a starter budget         │ 22/700
│ One concept. One action.       │ 15/400 muted
│ ○ Set income                   │ 44px checklist row
│ ● Pick two fixed costs         │ mastery dot → check
│ [ Continue ]                   │ 50px
└────────────────────────────────┘
```

```html
<article class="mh-lesson">
  <div class="mh-progress" role="progressbar" aria-valuemin="0" aria-valuemax="5" aria-valuenow="2">
    <span class="mh-progress__fill" style="width: 40%"></span>
  </div>
  <p class="mh-lesson__step">Step 2 of 5</p>
  <h2 class="mh-lesson__title">Build a starter budget</h2>
  <p class="mh-lesson__copy">A budget is a plan for next month’s money. You decide where each dollar goes before you spend it.</p>
  <ul class="mh-checklist">
    <li class="mh-checklist__item" data-done="true"><span class="mh-checklist__dot" aria-hidden="true"></span>Set income</li>
  </ul>
  <button class="mh-btn mh-btn--primary mh-btn--block">Continue</button>
</article>

<p class="mh-copy">Money you keep is called <button class="mh-term" data-term="savings">savings</button>.</p>
```

```css
.mh-lesson {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-card);
  background: var(--color-surface-solid);
}
.mh-progress { height: 4px; overflow: hidden; border-radius: var(--radius-pill); background: var(--color-surface-inset); }
.mh-progress__fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent); transition: width var(--duration-emphasis) var(--ease-out); }
.mh-lesson__step { margin: 0; color: var(--color-text-muted); font-size: var(--type-caption-1-size); font-weight: var(--weight-semibold); letter-spacing: 0.06em; text-transform: uppercase; }
.mh-lesson__title { margin: 0; font-family: var(--font-display); font-size: var(--type-title-2-size); font-weight: var(--type-title-2-weight); line-height: var(--type-title-2-line); letter-spacing: var(--type-title-2-tracking); }
.mh-lesson__copy { margin: 0; color: var(--color-text-muted); font-size: var(--type-subhead-size); line-height: var(--type-subhead-line); }
.mh-checklist { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.mh-checklist__item {
  display: flex;
  min-height: var(--touch-min);
  align-items: center;
  gap: var(--space-3);
  border-top: 0.5px solid var(--color-border);
  color: var(--color-text);
  font-size: var(--type-subhead-size);
}
.mh-checklist__dot { display: grid; width: 20px; height: 20px; place-items: center; border: 1.5px solid var(--color-border-strong); border-radius: var(--radius-pill); }
.mh-checklist__item[data-done="true"] .mh-checklist__dot { border-color: var(--color-positive); background: var(--color-positive); }
.mh-checklist__item[data-done="true"] .mh-checklist__dot::after { width: 8px; height: 4px; border-bottom: 2px solid var(--color-surface-solid); border-left: 2px solid var(--color-surface-solid); content: ""; transform: rotate(-45deg) translateY(-1px); }

.mh-term {
  position: relative;
  padding: 0;
  border: 0;
  border-bottom: 1px dotted var(--color-text-subtle);
  color: inherit;
  background: none;
  font: inherit;
  text-underline-offset: 3px;
}
.mh-term::after { position: absolute; inset: -12px; content: ""; }
```

Glossary sheet content: term as Title 2, exactly two sentences at Body 17/22, one `Got it` primary button. No related links, no upsell, no "next lesson" inside the sheet.

Completion state: replace the step eyebrow with `Completed` in `--color-positive`, fill the progress bar to `100%`, and show a `28px` positive circle with a check. No confetti, no sound, no streak counter, no countdown.

### 5.7 Apple Stocks-style watchlist row

```
┌──────────────────────────────────────────┐
│ AAPL   Apple Inc.        ╱╲╱╲   +1.24%  │ 56px
│ 15/600 12/400 muted     64×24   24px pill│
└──────────────────────────────────────────┘
```

```html
<a class="mh-watch" href="#/investing/AAPL">
  <span class="mh-watch__id">
    <span class="mh-watch__ticker">AAPL</span>
    <span class="mh-watch__name">Apple Inc.</span>
  </span>
  <svg class="mh-watch__spark" viewBox="0 0 64 24" aria-hidden="true">…</svg>
  <span class="mh-watch__change tnum" data-direction="up">+1.24%</span>
</a>
```

```css
.mh-watch {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 64px auto;
  align-items: center;
  gap: var(--space-3);
  min-height: var(--row-height);
  padding: var(--space-2) var(--space-4);
  border-top: 0.5px solid var(--color-border);
  color: inherit;
  text-decoration: none;
}
.mh-watch:first-child { border-top: 0; }
.mh-watch__id { display: grid; min-width: 0; gap: 1px; }
.mh-watch__ticker { color: var(--color-text); font-size: var(--type-subhead-size); font-weight: var(--weight-semibold); line-height: 18px; }
.mh-watch__name { overflow: hidden; color: var(--color-text-muted); font-size: var(--type-caption-1-size); line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
.mh-watch__spark { width: 64px; height: 24px; }
.mh-watch__change {
  display: inline-flex;
  height: 24px;
  align-items: center;
  padding-inline: var(--space-2);
  border-radius: var(--radius-pill);
  color: var(--color-text-muted);
  background: var(--color-surface-muted);
  font-size: var(--type-caption-1-size);
  font-weight: var(--weight-semibold);
  font-variant-numeric: tabular-nums;
}
.mh-watch__change[data-direction="up"] { color: var(--color-positive); background: var(--color-positive-soft); }
.mh-watch__change[data-direction="down"] { color: var(--color-negative); background: var(--color-negative-soft); }
```

Chart rules: sparkline stroke `1.5px`, color `var(--color-text-subtle)` for neutral and `var(--color-accent)` for selected; fill none; no area gradient. Detail chart gridlines `0.5px` `var(--color-border)` at 0/25/50/75/100%; axis labels `11px` `var(--color-text-subtle)`. Scrubbing shows a vertical `1px` rule and a tooltip card (`radius 10`, `padding 8px 10px`, `1px` hairline, no blur) anchored above the point, flipping sides at 12% from either edge. No flashing, no full-row color fill, no "Buy" CTA inside the row.

---

## 6. Strict Anti-Patterns — NEVER DO THIS

- **No raw values outside `tokens.css`.** Any `#hex`, `rgb()`, `hsl()`, `box-shadow` literal, or `cubic-bezier()` in a component is a defect.
- **No Tailwind, Bootstrap, Material, Chakra, shadcn, or CSS framework classes.** No `@apply`, no inline utility strings.
- **No generic SaaS dashboard.** No 4-up stat strip at the top of every page, no sidebar-inside-card, no "Welcome back, [name]" hero.
- **No heavy shadows.** No blur > `32px`; no shadow on cards, buttons, inputs, rows, or pills; no colored glow.
- **No floating ungrouped cards.** Rows belong to a grouped `--radius-card` container with `overflow: hidden`; no card-per-row.
- **No glass everywhere.** `backdrop-filter` only on header, tab bar, sheet, segmented thumb. Never on static content cards.
- **No dark patterns.** No streak loss, countdown timers, fake urgency, "last chance", pre-checked consent, or guilt copy.
- **No trading gamification.** No confetti on trades, no rocket emoji, no "you're on fire", no leaderboard, no price flashing.
- **No red/green whole-row fills.** Color is limited to the amount, the status pill, and the `4px` progress fill.
- **No color-only status.** Every status has text; icons are supplementary.
- **No icon-only destructive actions.** Delete/decline requires a label and a confirm sheet.
- **No tap targets below `44×44px` visually or `48×48px` as a hit area on Android.** Inline glossary terms get a `::after` inset of `calc(var(--hit-slop) * -1)`; icon buttons are exactly `44px` inside a padded `48px` box.
- **No text below `11px`; no actionable text below `12px`.** No `0.7rem` magic numbers.
- **No centered body copy.** Center only amounts, sheet titles, and empty-state headings.
- **No full-width paragraphs.** Max `68ch`; sheet copy `42ch`.
- **No `100vh`.** Use `100dvh`; never let content sit under the home indicator.
- **No animation of layout properties.** No `transition: all`, no `height`/`top`/`box-shadow` animation.
- **No infinite decorative loops.** No shimmer, pulse, or marquee except a ≤1.2s skeleton that stops under reduced motion.
- **No uppercase money, names, or statuses.** No letter-spacing on numerals.
- **No proportional numerals for money.** `tabular-nums` is mandatory on every financial value and the keypad.
- **No images of charts.** Sparklines are inline SVG with `viewBox` and no external requests.
- **No backend assumptions.** No loading spinner blocking local data, no optimistic state that requires a server, no auth wall.
- **No theme branching in components.** Never `if (dark)`; never a `.dark &` selector.
- **No new spacing values.** `10px`, `14px`, `18px`, `28px` are defects except where this document specifies them.
- **No `border-radius: 50%` on rectangular badges.** Use tokens; circles only for dots and avatars.

---

## 7. Acceptance Checks (run before shipping)

```bash
# 1. No literal colors outside tokens
rg -n "#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(" src --glob '!styles/tokens.css' --glob '!*.js'

# 2. No Tailwind or utility frameworks
rg -n "tailwind|@apply|class=\"[^\"]*\b(flex|grid|p-[0-9]|text-[a-z]+-[0-9])" src

# 3. No banned motion or shadow
rg -n "transition:\s*all|box-shadow:.*blur|filter:\s*drop-shadow" src

# 4. Touch targets
rg -n "min-height:\s*(4[0-3]|[0-3][0-9])px" src/styles src/components

# 5. Tests
npm test
```

Manual gates:
1. At `320px` width, no horizontal scroll; tab bar labels are `12px`; header title truncates.
2. In both themes, every text/background pair in §2 passes 4.5:1; status pills pass 4.5:1.
3. With `prefers-reduced-motion: reduce`, sheets appear instantly and no element scales.
4. With `prefers-color-scheme: dark` and `html[data-theme="light"]`, the explicit theme wins.
5. Offline reload renders Overview, Activity, Business, and Savings from local state with zero network requests.
6. Every sheet traps focus, closes on Escape, restores focus, and never leaves `body` scroll-locked.
7. No page shows more than one hero balance, one primary CTA, and one grouped list style.
