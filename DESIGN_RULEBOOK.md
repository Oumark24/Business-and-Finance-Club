# MH Orbs Design Rulebook

> **Legacy design reference (retained, not product authority).** Written for
> the preserved browser-local MH Orbs application. Retained for shared visual
> tokens and styling context only; it does not describe or govern the unified
> MHS ORBS product. See [`PRODUCT.md`](PRODUCT.md),
> [`docs/architecture/application.md`](docs/architecture/application.md), and
> [`docs/history/README.md`](docs/history/README.md).

**Status:** Owner-approved design authority for MH Orbs interface work.
**Related documents:** `DESIGN.md` translates this rulebook into implementation guidance; `src/styles/tokens.css` supplies the shared token API.

## Authority and conflict resolution

This is the highest-level design authority for MH Orbs. `DESIGN.md` and the codebase must implement this rulebook, not quietly redefine it. Existing behavior and architecture are compatibility constraints to preserve unless a separately authorized implementation change says otherwise; they are not a reason to describe a known mismatch as already fixed.

Resolve design conflicts in this order: preserve user data, accessibility, privacy, performance, and existing product functionality; follow explicit owner decisions and clarifications; follow this rulebook; use `DESIGN.md` for implementation detail; then make the smallest documented design judgment that remains. If a conflict cannot be resolved without removing a feature, changing data behavior, or weakening accessibility, stop and ask the owner. Record intentional deviations and their tradeoffs.

## Non-negotiable rules

1. **Design for context, not uniformity.** Every page and component must serve a named user task. Reuse the MH Orbs foundations and component families, but do not force pages into one dashboard, card, color, density, or motion template. Every variation must have a reason tied to purpose, importance, content, or interaction.
2. **Preserve the product.** MH Orbs is a live, approved application—not a disposable concept. Do not remove working features, rewrite onboarding, break navigation or routes, replace Look Studio, or change the app architecture merely to make the visuals uniform. Keep existing detailed tools available when moving them into their own section or progressive disclosure.
3. **Make the home screen a useful overview.** Put current balance, key progress, recent activity, and a few small previews first. Detailed cash-flow, career, housing, and simulation tools belong in focused sections/pages or progressive disclosure, not an all-features home catalogue.
4. **Use solid-first surfaces.** Opaque, layered navy/blue-gray/graphite surfaces are the default foundation. Use selective glass only where translucency clarifies depth or focus. Liquid Glass is an optional Look Studio preset, never a requirement for every panel or the whole product. Every translucent surface needs a legible solid fallback and must honor reduced-transparency preferences.
5. **Use color with roles.** The shared palette includes blue, violet, teal, and amber; use them deliberately for brand and feature identities. Keep positive, negative, warning, and informational states semantically distinct. A feature color is not a status color. Never communicate status, selection, or chart meaning by color alone.
6. **Use gradients selectively.** Reserve the strongest linear, radial, or mesh-like treatments for featured surfaces or visual storytelling that explains progress or change. Supporting surfaces use solid fills or very quiet gradients. Do not make gradient text a routine treatment; headings, labels, and sentences remain solid and readable.
7. **Keep type legible before expressive.** Use expressive geometric display type selectively for the balance, a key milestone, or a featured message. Use functional, tabular typography for financial data and readable supporting text for explanations. Never shrink essential text to preserve a dense layout.
8. **Let hierarchy follow the task.** Information order, whitespace, surface, and density may vary by page. Group related information; give important sections breathing room; use compact density only when it improves scanning without cramping touch targets or copy.
9. **Make controls confident and familiar.** Solid controls are the default. A primary action is visually singular within a region; secondary, tertiary, and destructive actions are clearly distinct. Do not turn every button into a gradient or every interactive surface into a button.
10. **Make motion explain something.** Use motion to show state change, continuity, expansion, or feedback. Routine navigation stays fast. Avoid ambient, looping, or decorative motion that competes with reading or drains performance. Respect both the system reduced-motion preference and Look Studio's reduced setting.
11. **Build mobile first, then adapt.** Phones are the primary target; support tablet and desktop with layouts designed for their available space, not a stretched phone screen. Prevent page-level horizontal overflow. Reflow dense content or make only genuinely wide data scrollable.
12. **Use the agreed mobile navigation model.** A horizontal swipe opens a side drawer as an overlay above the existing app. Keep the app stationary and visibly dim it with a scrim; do not shift the app to make room. Provide a visible, accessible menu control as an alternative to swiping; the confirmed placement is the top-left header toggle. The opening gesture starts at a safe inner margin inside the left edge and may begin anywhere up to about 45% of the viewport width (owner decision, 2026-12-09); vertical scrolling and horizontal page interactions stay untouched. Include an explicit close control — a clearly labeled, compact "Close menu" text button in the drawer, with no X glyph (owner decision, 2026-12-09, superseding the earlier gold-X treatment); style it with the existing drawer control vocabulary and keep its accessible label. Close the drawer on outside tap, Escape, or a completed destination change. Remove the bottom “More” button; do not hide its old behavior under an unlabeled icon. The owner has rejected replacing “More” with a top-right button.
13. **Preserve keyboard, touch, and assistive access.** Every action must work without a pointer. Keep visible focus; label controls; expose selected/current state semantically; announce important async feedback; and keep text and essential graphics at WCAG AA contrast or better. Aim for at least 44 × 44 CSS-pixel touch targets, with 48px preferred for primary mobile navigation.
14. **Audit the rendered experience.** A passing build or token test is not proof of visual quality. Before a visual change is considered complete, inspect representative rendered screens at phone, tablet, and desktop widths and check balance, alignment, line wrapping, contrast, material fallback, interaction states, and reduced-motion behavior.

## Visual foundations

### Color and contrast

- Use `src/styles/tokens.css` as the semantic source for product colors. Use `--color-*` tokens for meaning and `--look-color-*` values only where Look Studio customization is intended. Do not scatter replacement hex values through page styles.
- Keep the dark canvas deep navy rather than pure black. Give it enough tonal separation from solid, raised, muted, and control surfaces to make hierarchy visible without outlining every card.
- Use brand blue, violet, teal, and amber in measured combinations. One focal region may use more than one; ordinary content should not display all accents at once.
- Use `--color-positive`, `--color-negative`, `--color-warning`, and `--color-info` for state. Pair state color with a label, icon, shape, or clear text. Keep charts' labels and legends visible in both themes.
- Theme changes may alter palette, surface material, lighting, and personality, but may not reduce contrast, hide focus, or make meaning depend on color.

### Gradients, light, and decoration

- Prefer quiet atmospheric lighting on the canvas and strong gradients only on selected featured elements. Do not put the same glow behind every card.
- Apply gradients to surfaces, backgrounds, icons, or a visual mark—not to long text. Keep copy on a sufficiently opaque, contrast-tested surface.
- Use geometric or organic decoration only when it helps explain progress, activity, change, or a feature identity. Keep decorative geometry out of the reading and interaction path.
- Shadows and highlights describe the material and elevation. Do not apply the same shadow, glow, blur, border, or lighting to every surface.

### Typography and geometry

- Use the existing Manrope display/financial faces, DM Sans interface face, system-sans option, and mono stack; do not add a font dependency without explicit need. Use tabular numerals for balances, dates, and aligned numeric comparisons.
- Use the existing type and spacing scale first. Display sizes are reserved for a small number of important values. Keep body copy comfortably readable and use concise, scannable labels.
- Let shape serve function: compact controls may be tighter, progress and identity elements may be rounded, and analytical tables can be square-edged. Do not make mixed geometry random; each variation should reinforce grouping or purpose.

## Components and information

- Build reusable component **families** with contextual variants. A balance, transaction, event, education/progress, and settings surface need not share one card template.
- Use solid fill and surface contrast as the first separation tools. Add a border only where it clarifies an edge, grouping, focus, or selected state. Some content may sit directly on the canvas.
- A card is justified by grouping, hierarchy, or an action. Do not wrap every paragraph or metric in a container.
- Give interactive cards a clear accessible name and a clear selected/pressed/current state. Non-interactive cards must not look like controls.
- Empty states explain what is missing, why it matters, and the next useful step. Keep guidance dismissible where it interrupts a user's task.
- Use simple line icons as the baseline and selective duotone accents. Icons support—not replace—labels. Avoid decorative 3D illustration unless it directly improves understanding.

## Pages and navigation

Each page gets a brief stating its user task, most important information, primary action, expected data density, and secondary tasks. Design that page for its purpose: an overview is glanceable; a market/investing view is analytical; savings explains goals and progress; business supports its own workflows; activity supports recency and trends; profile is personal/account context; Admin is operational; Look Studio previews and controls appearance. Do not create a page just to display a decorative theme or duplicate a working feature.

Maintain clear routes, page identifiers, and existing functionality. On mobile, the drawer overlays the existing app, which remains stationary under a dimming scrim. Support both horizontal edge-swipe and a visible, accessible menu control; the confirmed placement is the top-left header toggle. The drawer must have a close button and close on outside tap, Escape, and completed destination change. The bottom navigation must not contain a “More” action. Do not move the alternative control to the top-right; replacing “More” with a top-right button was explicitly rejected.

## Interaction, motion, and feedback

- Give controls visible idle, hover, focus-visible, pressed, selected, disabled, loading, success, and error states as appropriate to the control.
- Confirm routine changes inline and briefly. Use a dedicated sheet/page for a consequential action only when explanation, choice, or recovery requires it.
- Keep destructive actions visually distinct and provide the established confirmation/recovery pattern where needed.
- Use the motion tokens in `tokens.css`. Do not animate layout properties when a transform/opacity treatment suffices. Avoid delaying interaction for a transition.
- With `prefers-reduced-motion: reduce` or Look Studio's `reduced` setting, remove nonessential motion and smooth scrolling while keeping state changes understandable.

## Responsive and accessibility rules

- Start from a narrow phone layout; add columns only when content and viewport support them. Preserve a minimum supported width of 320px.
- Keep the product's established breakpoint behavior unless a page-specific content test proves a different breakpoint is needed. Breakpoints belong in CSS media queries; do not pretend custom properties can replace them there.
- Use safe-area insets for fixed mobile controls. Do not obscure content or keyboard focus behind the top bar, drawer, bottom navigation, or sticky preview.
- Body and control text must meet WCAG 2.2 AA contrast targets: at least 4.5:1 for normal text and 3:1 for large text and essential non-text indicators. Check actual foreground/background pairs in both themes, not just palette swatches.
- Provide labels and instructions in text; do not use placeholder text as the only label. Preserve semantic headings, landmarks, status announcements, and `aria-current`, `aria-selected`, or `aria-pressed` when applicable.
- Keep focus visible, keep keyboard focus within a modal drawer when open, restore focus on close, and support Escape. Honor forced colors and high contrast. Do not disable zoom or text scaling.
- After onboarding, Look Studio owns appearance. Global Look Studio choices persist across page changes; intentional page-specific overrides remain scoped to their page. Profile must not silently override the selected look.

## Visual audit and new-page checklist

Before shipping a visual change, render and inspect it at a narrow phone width (320–375px), a common phone width (390–430px), a tablet width, and a desktop width. Inspect default dark, light, and any affected Look Studio styles; keyboard focus and selected states; text wrapping; empty/loading/error states; reduced motion and reduced transparency; and the page at realistic content length. Check for overflow, clipped controls, unnecessary containers, repeated glows, competing accents, and contrast failures.

For every new page or substantial feature, record: (1) user task and page identity; (2) hierarchy and the content that may be disclosed later; (3) component family and why a card is needed; (4) semantic tokens used; (5) data, empty, loading, error, and success states; (6) phone/tablet/desktop behavior; (7) keyboard, screen-reader, contrast, reduced-motion, and forced-color behavior; (8) visual audit evidence. Reuse the existing app architecture and GitHub Pages deployment path; do not introduce a new hosting platform as part of design work.

## Implementation status

This rulebook sets the target; it does not claim every target is already implemented. Where the target and the current code differ, the code is the source of truth for what ships today and the rulebook is the source of truth for what comes next.

As of 2026-12-13 on `main`, the previously documented mismatches are closed:

- The Look Studio runtime default is solid-first Minimalism: `src/features/look-studio/catalog.js` defines `DEFAULT_STYLE_ID = 'minimalism'`, and `DEFAULT_PREFERENCES` follows it. Liquid Glass remains an optional preset. Do not change existing style IDs, the preference schema, or saved preferences.
- The mobile drawer overlays a stationary app shell with a scrim; `responsive.css` no longer shifts shell content while the drawer is open.
- The bottom navigation is Home, Savings, Invest, and Activity. There is no “More” control.
- The accessible alternative to swiping is the labeled navigation toggle at the top-left of the header. The drawer closes through its labeled “Close menu” button, outside tap, Escape, or a completed destination change.

Re-verify these behaviors whenever shell, navigation, or token code changes, and audit on a real device; headless measurements do not prove visual quality.
