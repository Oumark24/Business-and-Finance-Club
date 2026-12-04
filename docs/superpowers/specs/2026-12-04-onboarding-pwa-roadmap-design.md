# MH Orbs Onboarding and App-Like PWA Roadmap

## Product intent

MH Orbs is a browser-local Business & Finance Club learning simulation, not a demo financial account. First-run setup should feel calm and personal, prepare a fictional practice profile, and keep the student oriented inside the app. A profile that has not been saved as complete must not reach the simulator or any other page. The app stays no-login and no-backend; nothing in this flow asks for legal identity, contact details, real financial information, or a real address.

This design starts from the existing Svelte 5 five-stage wizard, local draft store, Liquid Glass styling, DM Sans typography, and responsive PWA shell. It adds a strict entry gate without changing the economics, roster, simulation permissions, or backend boundaries.

## Goals

- Require a confirmed, browser-local practice profile before a student can use any portal page or action.
- Keep setup resumable by active local profile and make save status and failures understandable.
- Use the existing wizard as a five-step process, with a separate completion confirmation that is not counted as a sixth step.
- Isolate the rest of the app from keyboard, pointer, and screen-reader interaction while setup is incomplete.
- Make direct URLs and browser-history navigation obey the same gate as visible navigation.
- Preserve the installed PWA shell, GitHub Pages base, DM Sans, Liquid Glass, safe-area work, and browser-local data model.

## Non-goals

- No login, real identity verification, remote profile sync, backend, or new data service.
- No legal names, contact details, addresses, real financial information, real transactions, or salary promises.
- No real student roster; the roster stays blank during development.
- No broad redesign of the simulator, existing economy, or mobile navigation in this increment.
- No claim that simulated browser tests prove physical iOS/Android or real assistive-technology behavior.

## Onboarding screens and transitions

The visible progress indicator remains **Step 1 of 5** through **Step 5 of 5**. The final “Your practice profile is ready” confirmation is a completion state, not an additional step. Drafts remain scoped to the selected local profile, and the interface says plainly whether changes are saved in this browser or only available for the current visit.

| Step | Screen and content | Primary action | Back/edit behavior |
|---|---|---|---|
| 1 | **Welcome to MH Orbs.** Explain that setup creates a fictional local practice profile saved only in this browser. Warn against private or financial details; state that NYC interests are not an address and career lenses do not promise salary or outcomes. | **Get started** → Personalization | No Back action. No Skip, close, or dismiss action while the active profile is incomplete. |
| 2 | **Make your practice profile yours.** Required display label is a first name or nickname only (maximum 24 characters). Choose NYC boroughs, then up to four neighborhoods in selected boroughs; “Anywhere” clears borough-specific selections. Select up to two career lenses with explicit no-salary-promise copy. | **Continue** after a non-empty nickname; save the current draft. | Back → Welcome. Invalid nickname stays here, focuses the labelled field, and exposes its inline error. |
| 3 | **Choose what you want to practice.** Select any of the existing club learning goals and up to three learning interests. Both groups are optional; no selection is a valid choice. | **Continue** → Preferences | Back → Personalization. Draft changes save locally. |
| 4 | **Choose an appearance.** Preview the existing accent choices and dark/light theme through Look Studio. Explain that other Look Studio settings remain unchanged. | **Continue** → Review | Back → Goals and interests. If appearance persistence fails, show a recoverable error; do not claim the change was saved. |
| 5 | **Review your setup.** Show profile/NYC interests, goals/interests, and appearance in separate groups, each with an Edit action returning to its corresponding step. | **Finish setup** only after the appearance and completed profile are confirmed saved in this browser. | Back → Preferences. Edit actions return to Personalization, Goals, or Preferences and then return to Review through the ordinary Continue flow. |
| Done | **Your practice profile is ready.** Confirm browser-only storage and that nothing was shared or synced. | **Go to Overview** closes the onboarding surface and enters the normal app. | The saved profile can later be edited from its Overview status card; editing reopens setup. |

### Error and persistence behavior

- A saved incomplete profile reopens on its last saved step. Stage changes and option changes keep the draft current.
- If local storage is unreadable, unavailable, or rejects a write, keep the wizard open, mark the draft unsaved, keep all in-session choices, and explain the recovery path. A failed write never unlocks a route or displays the completion claim.
- Finish is successful only after the profile store confirms the completed record. Appearance save failure or completed-profile write failure remains on Review with retry/edit available.
- Do not include “Skip for now” in any stage or error message.

## Strict entry gate and accessibility

While the active student profile is incomplete, render the wizard in a native modal `<dialog>` opened with `showModal()`. The dialog is an onboarding form flow, not a replacement for portal navigation. Its backdrop isolates the app shell; browser modal semantics keep focus within the dialog and make outside content inert. Focus the current stage heading when the dialog opens or a stage changes; validation focuses its invalid field. Preserve visible focus indicators and a readable logical label/heading order.

No dismiss control is provided for an incomplete profile. Prevent the dialog `cancel` event from closing it (including Escape), provide Back through the wizard, and preserve the draft. This intentional exception to a generic modal close affordance follows the user-approved strict gate: an incomplete profile cannot enter another page. The UI must therefore state the next step clearly, expose save status, and retain a usable recovery route on errors.

The page controller is a second boundary: until the active profile has a confirmed completed onboarding record, every requested route except Overview resolves to Overview. Apply this to initial `?page=` URLs, in-app navigation, and `popstate`; do not rely on a hidden page alone. Preserve unrelated query parameters and the GitHub Pages base. The fixture profile `test-admin` bypasses student setup; a completed local student profile enters normally. Browser-storage failure is fail-closed.

## App shell, navigation, and layout

### Navigation model

- Keep the current consistent app shell and current route set: Overview, Savings, Investing, Business, Activity, Profile, Admin, and Look Studio.
- On phones, keep the four primary quick destinations in the bottom bar. Do not add a bottom “More” button. Open secondary navigation with the existing side drawer gesture/menu affordance; the drawer overlays and dims the app without shifting its position. Keep the backdrop, Escape/close behavior, and focus return for the drawer after onboarding is complete.
- On wider screens, keep secondary routes in the existing sidebar. Keep active route indication and predictable browser back/forward behavior.
- Direct links remain available after setup. Before setup completion, they render the Welcome/active setup stage in Overview instead of exposing the destination.

### Responsive onboarding layout

- Reuse the existing semantic form controls, tokens, DM Sans type, accent/theme preview, and Liquid Glass card surface; do not add dependencies or a new visual system.
- On desktop/tablet, center a constrained wizard surface over the dimmed shell, with a readable content width, clear progress, grouped fields, and a consistent action row.
- On a phone, size the dialog to the usable viewport with the existing safe-area tokens, allow the wizard body to scroll without hiding its controls, and keep the action row reachable without introducing a second horizontal scroll region. Respect `dvh`, keyboard-visible viewport changes, narrow screens, and landscape height.
- Maintain minimum 44px control targets, visible focus, readable contrast in both themes, reduced-motion support, no horizontal overflow, and existing top/bottom safe-area handling.

## Prioritized PWA roadmap

1. **P0 — Strict onboarding gate (this increment).** Native modal isolation, no Skip/close path, route/history clamp, completion confirmation, and regression coverage for persistence failure, direct routes, saved profiles, and `test-admin`.
2. **P1 — Local profile recovery controls.** Add calm, clearly separated switch/reopen/reset controls inside an onboarding-safe surface rather than requiring access to blocked portal tabs. Keep profile selection browser-local; distinguish practice fixtures from user-created profiles; protect reset with a clear local-data warning. Preserve a blank public roster and the private admin-only pseudonym mapping if/when one is introduced.
3. **P2 — Navigation and shell consistency.** Validate the four-tab phone quick bar, swipe/menu overlay drawer, no bottom More button, focus return, deep links, route announcements, and state preservation across every current page. Keep drawer open/close behavior distinct from onboarding.
4. **P3 — Adaptive content and accessibility.** Review every page at phone, tablet, desktop, and landscape sizes; preserve safe areas and independent scroll behavior; measure light/dark contrast; test keyboard, reduced motion, enlarged text, and real assistive technology when available.
5. **P4 — PWA lifecycle and offline trust.** Build on the existing manifest, service worker, Pages base, and install guidance. Validate installed launch, offline fallback for already-cached app assets, update/reload messaging, storage-unavailable copy, and browser-engine behavior without adding a recurring paid API or backend.

Each roadmap increment remains small, independently testable, and browser-local. Do not make career salary assumptions or populate the real roster as part of these milestones.

## Acceptance criteria for P0

- An incomplete student sees the active setup dialog at Overview, with no Skip/dismiss path.
- Escape cannot close it; focus does not move to shell controls; a route request cannot reveal another portal page.
- Direct query-string and browser-history attempts for another page remain at Overview until the active profile is confirmed complete.
- `test-admin` bypasses; a saved completed profile enters the app normally.
- Failed or unavailable storage keeps the student gated and visibly unsaved; successful completion requires confirmed local persistence.
- Existing PWA base, privacy copy, blank roster, simulation behavior, and Liquid Glass/DM Sans identity remain intact.
- Automated checks cover desktop and simulated mobile browser behavior. Physical iOS/Android and real assistive-technology behavior remain explicitly unverified unless separately tested.
