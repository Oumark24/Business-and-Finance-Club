# MH Orbs implementation design specification

**Authority:** Implement the rules in [`DESIGN_RULEBOOK.md`](DESIGN_RULEBOOK.md). The complete owner questionnaire is preserved in [`DESIGN_DECISIONS_60.md`](DESIGN_DECISIONS_60.md). This document explains how those decisions fit the existing app and its CSS architecture.

## Product identity and design intent

MH Orbs combines a sophisticated, dark editorial foundation with expressive fintech energy. It should feel premium, intelligent, young, energetic, and distinctive—not like corporate banking or a childish student app. The identity comes from deep midnight-blue backgrounds, measured blue/violet/teal/amber accents, purposeful typography, layered solid surfaces, and selective gradients. The product is context-dependent but never arbitrary: every variation must have a reason in page purpose, information importance, content, or interaction.

This is a live, unfinished product, not a static concept. Keep existing functionality, routes, onboarding, app architecture, Look Studio customization, and local persistence. The app is currently browser-local and uses fictional learning data; interface language and visualizations must not imply real account connectivity or financial advice.

## Foundation and current implementation boundary

`src/main.js` loads `src/styles/tokens.css` first, then the modular product styles. Keep that import order and use the existing Svelte 5/Vite architecture. Do not create a parallel theme engine, change the Look Studio storage schema, or add dependencies to support the design system.

The shared base is dark-first, using deep navy rather than pure black. Light mode is a deliberately layered neutral palette—not an inversion. Keep these three facts distinct: **design-system default:** the CSS token defaults are solid-first, and regular panels plus the `--surface` compatibility alias resolve to solid surfaces; **optional preset:** Liquid Glass remains available in Look Studio for deliberate selection; **current runtime behavior:** `src/features/look-studio/catalog.js` defines `DEFAULT_STYLE_ID = 'liquid-glass'`, and `DEFAULT_PREFERENCES` in `store.js` uses that ID, so new/default runtime preferences still select Liquid Glass. This documentation-only task does not fix that mismatch or change application logic. A later implementation task should align new/default preferences with the approved solid-first direction while preserving all 14 existing style IDs, the current preference schema/key, and existing saved preferences.

## Color roles

Use semantic custom properties from `src/styles/tokens.css` instead of scattering hex colors through components.

| Role | Tokens | Use |
|---|---|---|
| Canvas and surface hierarchy | `--color-canvas`, `--color-surface-solid`, `--color-surface-raised`, `--color-surface-muted`, `--color-surface-quiet`, `--color-control` | Main page, opaque panels, raised groups, quiet details, and controls. Solid/raised surfaces are the default. |
| Optional glass material | `--color-surface-glass`, `--glass-blur`, `--glass-saturation`, `--look-style-panel-fill`, `--look-style-blur-cap` | Only for a chosen style or selected element where transparency clarifies depth. Always retain an opaque fallback. |
| Brand accents | `--color-brand-blue`, `--color-brand-violet`, `--color-brand-teal`, `--color-brand-amber` and their `--color-on-brand-*` counterparts | Expressive identity and selected featured elements. Use one or two accents in a region, not all four by default. |
| Feature identities | `--color-feature-savings`, `--color-feature-investing`, `--color-feature-business`, `--color-feature-activity` and `--color-on-feature-*` | Contextual wayfinding and visualization. These are not status indicators. The initial associations are savings→teal, investing→blue, business→violet, activity→amber; Look Studio colors may adapt them only if readability and meaning remain clear. |
| Status | `--color-positive`, `--color-negative`, `--color-warning`, `--color-info` and their `*-soft` variants | Positive, destructive/negative, caution, and informational states. Pair with copy or a shape/icon. |
| Text, lines, and focus | `--color-text`, `--color-text-muted`, `--color-text-subtle`, `--color-text-accent`, `--color-border`, `--color-border-strong`, `--color-focus-ring` | Readable hierarchy, deliberate dividers, and visible keyboard focus. |

The dark and light theme values must keep normal and muted text at 4.5:1 or higher against the canvas and solid surface, and action text at 4.5:1 or higher against the action fill. The existing `tests/design-system.test.mjs` checks those key text and accent pairs. Verify other feature, chart, and state pairings whenever they are used as text or essential indicators.

Keep the existing aliases (`--canvas`, `--surface`, `--surface-quiet`, `--surface-muted`, `--control-bg`, `--topbar-bg`, `--ink`, `--muted`, `--faint`, `--line`, `--line-strong`, `--gold`, `--gold-bright`, `--accent-fill`, `--accent-ink`, `--accent-soft`, `--accent-line`, `--ring`, `--blue`, `--green`, `--red`, `--shadow`, `--rail`, `--rail-hover`, `--rail-text`, `--rail-muted`, `--warning-soft`, `--danger-soft`, `--success-soft`, `--art-one`, and `--art-two`) until call sites are deliberately migrated. The aliases must resolve to semantic tokens rather than duplicate values. Do not rename or remove a compatibility variable until every dependent call site has been migrated and verified.

Static token compatibility check: `tokens.css` supplies semantic color roles with dark and light values, solid-first surface defaults, optional glass values and an opaque fallback token, Look Studio compatibility variables, the listed legacy aliases, gradient roles, typography, spacing, shadow, and motion tokens. This file-level inventory does not prove that every component applies fallbacks correctly or that every rendered contrast pairing passes; verify those at implementation and visual-QA time. Do not infer token support that is not defined in `tokens.css`.

## Typography and numeric data

Keep the bundled variable DM Sans and the current system-sans option; retain the mono stack for code, identifiers, and tabular numeric data. Use the existing scale: `--font-size-xs` through `--font-size-display`, with tight heading leading and comfortable body leading. Use expressive sizes for a small number of featured balances, progress milestones, and headlines; do not inflate every page title. Align financial figures with tabular numerals and distinguish an amount from its period, label, and change direction. Supporting text stays readable and solid-colored—never rely on gradient text for hierarchy.

## Gradients, lighting, geometry, and elevation

The token system includes small-purpose linear and atmospheric gradient roles. Use them on selected featured surfaces, visualizations, icons, or the canvas when they strengthen focus or explain change. Keep analytical pages and information-dense areas quieter. Avoid repeating the same glow behind every card. Keep decorative shapes away from text and controls.

The geometry scale remains purposeful and adjustable through Look Studio: compact controls, card/panel radii, larger feature radii, and pill shapes for labels or compact state. Vary geometry by role, not whim. Use surface contrast and spacing before borders; outlined cards are not the primary separation method. Use shadows and lighting to describe real hierarchy, not as a default effect. Solid fallback is required when blur/transparency is unsupported or reduced.

## Surface and component families

Use existing `.panel`, card, control, and feature classes where they fit; do not replace working components solely for visual uniformity. Component families may share typography, spacing, focus, and semantic colors while using different structure for a balance, savings goal, investment view, transaction, event/activity item, learning progress, profile fact, Admin operation, or Look Studio control.

A container must group related information, clarify hierarchy, or provide a useful action. Let short supporting content sit directly on the canvas when a card adds no value. Solid fills are the default; use quiet gradients or glass only in justified variants. Buttons use confident solid styling, familiar behavior, and a distinct destructive treatment. A gradient action is a deliberate exception, not the primary pattern. Keep controls large enough for touch and expose selected/current state with accessible semantics.

Empty states explain what is missing, why it matters, and one next step. Loading treatment may be a skeleton for page content, a small indicator for a quick action, or an expressive treatment for a selected important process. Errors vary by severity and recovery path. Routine confirmations stay inline; consequential choices can use a dedicated sheet or screen.

## Page-specific composition and information hierarchy

- **Overview/Home:** make the current fictional Orbs balance the main anchor. Show a small set of key progress indicators, recent activity, and compact previews that invite exploration. Move detailed cash-flow, career, housing, and simulation tools into focused sections/pages or progressive disclosure while retaining their functionality. Do not turn Home into a feature catalogue.
- **Savings:** prioritize goals, progress, contributions, and clear next steps; use teal as a contextual feature cue, not as proof of a positive outcome.
- **Investing:** privilege comparison, time range, explanation, and analytical charts where precision matters. Blue identifies the feature; positive/negative status still uses semantic tokens and labels.
- **Business:** present its workflows and indicators with its own hierarchy; violet can identify the feature without replacing state colors.
- **Activity:** make recency, category, and trends easy to scan; amber can accent featured activity, not imply that every item needs attention.
- **Profile:** provide identity and practice-profile context without silently rewriting appearance. The existing Profile copy says the learning-space look uses Look Studio preferences; keep that ownership contract.
- **Admin:** keep operational tables, warnings, and settings readable and direct; decorative treatment must never bury privacy or operational guidance.
- **Look Studio:** keep the preview honest and visibly tied to current settings. Preserve global/page scopes, the current page IDs, saved looks, controls, storage key, schema, and CSS variable contracts. Page-specific overrides merge over global preferences; reset restores inheritance.

Use a glanceable overview chart at Home, analytical views where comparison matters, breakdowns/trends in Activity, and progress indicators for learning. Add filters, time ranges, and tooltips only when they answer a real user question. Give every chart a readable label, legend or direct annotation, and a non-color cue. Never use expressive gradients in a way that hides precise values.

## Appearance ownership, onboarding, and persistence

Onboarding remains the first point where a practice profile chooses its initial appearance (currently a night/day mode and accent). Treat that choice as a one-time seed of the initial appearance settings. Afterward, Look Studio is the single owner of appearance: global choices persist across page changes, while intentional page-specific overrides remain scoped to their page and merge over global preferences. Profile may display the chosen look but must not silently reapply or overwrite it. Preserve Look Studio's local storage key `mh-orbs-product-look-studio:v1`, schema version `1`, global/page override model, preset behavior, and the existing page/style identifiers. Do not describe these local preferences as synchronized account settings.

This is the target ownership contract supplied by the owner; the current Look Studio defaults still select Liquid Glass, so runtime alignment is a separate code task. Do not alter stored IDs, the schema, or existing saved data in order to make the solid-first design baseline work.

## Navigation and responsive behavior

Use the existing mobile-first layout and retain support for 320px phones, larger phones, tablets/iPads, and desktop. Let pages add columns only when their content benefits from them. Avoid stretching the phone layout across wide screens. Keep long tables horizontally scrollable only when necessary; allow IDs and names to wrap safely; preserve safe-area spacing.

The required mobile navigation direction is a swipe-opened overlay drawer: the drawer sits above the existing app, which remains stationary, and a scrim dims the underlying interface. Provide a visible, accessible menu control as an alternative to swiping; include a close button and close on outside tap, Escape, or a completed destination change. Remove the bottom “More” button. The owner has rejected replacing “More” with a top-right button; the exact location of the accessible alternative remains unresolved, so do not assume that placement. The current `responsive.css` still shifts the app shell while the drawer is open, and `MobileBottomNavigation.svelte` still includes “More”; these are unfinished mismatches, not completed functionality. The supplied design files do not verify whether the alternative control or each close behavior is implemented, so check them during the later implementation task. These documentation copies do not change components or navigation logic.

Keep the established breakpoint set (1040, 900, 820, 760, 520, and 420px) unless visual testing demonstrates that a page needs a content-specific adjustment. CSS custom properties cannot be substituted into ordinary media-query conditions; keep breakpoint values explicit in media rules.

## Motion, feedback, and accessibility

Use `--duration-quick`, `--duration-standard`, `--duration-emphasis`, `--duration-expressive`, and the semantic easing tokens. Motion should explain continuity or state, not delay routine navigation. Prefer transforms and opacity for transitions that need movement. Support `prefers-reduced-motion`, the Look Studio reduced setting, reduced transparency, `prefers-contrast: more`, and forced colors. Focus stays visible; no control removes the outline without an equally clear replacement.

Keep keyboard access, semantic labels, landmarks, selected/current state, and live announcements. Maintain at least 44px targets for primary controls and 48px for mobile nav. Test normal text at 4.5:1, large text and essential non-text indicators at 3:1, across both themes and actual rendered surfaces. Do not convey status by color alone or hide content under sticky regions.

## Visual QA and implementation checks

Inspect rendered screens at 320–375px, 390–430px, tablet, and desktop widths. Include Home, one data-heavy page, Profile, and Look Studio; inspect the drawer and its dimming behavior, focus order, loading/empty/error states, theme modes, reduced motion, reduced transparency, and forced colors. Judge proportions, alignment, typography, visual hierarchy, contrast, surface/material behavior, text wrapping, and touch access—not just CSS validity or build output.

Run the design-system tests, the full test suite, and the build/artifact verification after token or shared-style changes. Keep the stylesheet order in `src/main.js`; preserve all existing compatibility variables and the Look Studio API. Deployment remains on GitHub Pages; these design deliverables do not change deployment configuration.
