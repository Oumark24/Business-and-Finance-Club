# Guided Onboarding — Design Spec

## Intent

Replace the current one-screen profile form with a calm, optional guided setup that helps a student personalize their local MH Orbs practice profile and arrive at the Overview dashboard ready to explore. The existing form already collects these choices; the problem is that it presents them all at once, has no meaningful sequence, and is mounted globally outside the normal page flow.

The first useful moment is reaching the Overview simulator with a profile and interests that feel like the student's own. Setup should take only a few minutes, explain its local-only nature, and never teach the whole product up front.

## Product context and constraints

MH Orbs is the real, unfinished Business & Finance Club product, not a demo. It is a browser-local learning simulation set in a connected NYC economy with fictional college students. This change remains frontend-only and does not add a backend, authentication, cloud sync, real identity data, real participants, live-market APIs, or external services.

The real participant roster stays blank during development. Only the existing fictional practice profiles are available. Do not request or store legal names, email, phone, exact addresses, account credentials, or personal financial data. A first name or pseudonym is sufficient. NYC selections are interests, not a home address; career lenses are interests, never salary promises.

Preserve:
- The three approved financial goal labels exactly as they appear in `src/features/onboarding/store.js`:
  - “Keep monthly cash flow positive after the scenario’s bills”
  - “Build a reserve equal to one month of those bills”
  - “Run the income-drop/cost-increase stress test to see how the shortfall changes”
- Existing profile-specific local storage schema v1, canonical active-member mapping, profile switching/reset behavior, Student/Admin switching, and the blank real roster.
- Appearance choices flowing through the existing Look Studio mapping, with the established liquid-glass styling, shared CSS tokens, and Lucide icons.
- The app shell, persistent navigation, responsive mobile behavior, local-only privacy notice, and GitHub Pages base-path compatibility.

## Goals

1. Guide a student through a short, progressive profile setup: welcome → personalization → goals and interests → appearance preferences → review → completion.
2. Show visible progress and clear Back/Continue controls, with inline validation for required information.
3. Save incomplete progress to the existing browser-local profile record and resume the current profile at its saved step.
4. Make Skip available and keep navigation to the rest of the app usable throughout setup.
5. Return completed profiles directly to Overview on later visits, with a compact way to edit the saved setup.
6. Keep user-entered data local to the browser and make storage failure honest and non-blocking.
7. Work with keyboard and touch input, screen readers, narrow phones, desktop, and reduced-motion settings.

## Non-goals

- Rebuilding the profile store, changing its schema/version or storage keys, adding a new service, or migrating to an account-based model.
- Replacing the shell or dashboard, moving navigation into an onboarding modal, forcing users to finish setup, or adding a tutorial tour.
- Collecting additional profile, identity, contact, financial, or location data.
- Changing the approved goals, the fictional simulation, profile roles, or other existing setup choices.
- Adding dependencies or introducing a new design system.

## Experience and behavior

The wizard lives on the Overview page, not as a global blocking overlay. While a student’s setup is active, the Overview content area shows the dedicated wizard surface; the header, local-only notice, and persistent app navigation remain visible and usable. Other pages remain reachable. Leaving Overview does not discard the draft; returning to Overview for the same active profile resumes it.

An Admin profile does not get the student onboarding flow and must never have its dashboard hidden by student setup state. Switching the active local profile selects that profile’s own onboarding record and progress. Existing simulation reset and profile-switch controls remain unchanged and continue to determine the canonical active profile.

A completed profile opens directly to the normal Overview dashboard on subsequent visits. A compact status card can expose “Edit setup”; an incomplete or previously skipped setup can expose “Resume setup”. This status is not a modal and does not cover the simulator. “Edit setup” opens at Personalization with the saved values; advancing or changing a value turns the record into an incomplete draft so an interrupted edit can resume. Saving Review restores completion.

“Skip for now” is available on every navigable stage. It attempts a best-effort draft save, never marks the profile complete, and returns to the normal Overview dashboard. If the write fails, keep the current values in memory for this browser session, mark the setup unsaved, and still let the student explore. Before an active-profile change, make one final best-effort save using the old profile ID; if it fails, retain that draft in a volatile in-memory map keyed by that profile ID. When switching back in the same session, offer that profile’s own draft. Never show a draft from one profile under another profile.

### Step 1 — Welcome

- Welcome the student to MH Orbs in one short, factual sentence and explain that setup personalizes their local practice profile.
- State that the profile is saved in this browser only and is not a secure financial account; ask them not to enter private or financial details.
- Show an honest short time estimate only if it can be verified in browser QA; otherwise omit it.
- Provide “Get started” and an equally visible “Skip for now”.

### Step 2 — Personalization

- Collect the existing nickname/alias (a first name or pseudonym), borough/neighborhood interests, and career lens choices.
- Neighborhoods remain interests, not an address; preserve the existing choice limits and borough-dependent options.
- The nickname is the only required field. Retain its existing length limit. Validate a blank/whitespace-only value inline when the student continues, identify the field in the error, and focus it.
- Explain briefly why a nickname is used: to label this local practice profile.

### Step 3 — Goals and interests

- Show the exact three approved financial goal labels above, with their existing meanings and saved values unchanged.
- Show the existing learning-interest options and selection limit. These selections are optional; the student can continue without picking any.
- Use native labelled controls and do not imply any guaranteed outcome, career salary, or real-world financial result.

### Step 4 — Preferences

- Offer the existing appearance choices and preview them without adding a second styling system.
- Apply and persist the chosen preferences through the existing Look Studio mapping when the profile is saved.
- Keep the existing defaults when the user makes no selection.

### Step 5 — Review

- Summarize the nickname, borough/neighborhood interests, career lenses, goals, learning interests, and appearance choices in clear groups.
- Provide a way to return to the relevant step and edit its values.
- “Finish setup” validates the nickname, saves the completed profile with the existing schema-v1 API, applies Look Studio preferences, and opens the completion state only when the save is confirmed.
- If browser storage rejects a write, show a clear error that the setup could not be confirmed as saved. Keep the user’s inputs in the current view, allow retry, and provide a non-blocking way to leave setup and explore without claiming completion or persistence.

### Completion

- Show a brief, low-key confirmation and a direct “Go to Overview” action that reveals the real simulator.
- Completion remains represented by the existing profile record and `completed` flag. The visible success step is transient; a returning completed profile goes straight to the dashboard.
- For a pointer-initiated first completion only, a short CSS opacity/transform entrance may provide state feedback. Use existing motion tokens and a duration under 300 ms; reduced-motion users receive an opacity-only or instant variant, and keyboard-initiated completion must not be delayed by movement. No animation library, celebration effect, or motion on routine form controls.

## Progress, persistence, and privacy

Reuse `src/features/onboarding/store.js` and its schema-v1 keys. Persist the five navigable stages as steps 1–5; keep the completion screen out of the persisted step range and use the existing completion flag. Save the active profile’s draft when its values change and whenever the user moves Back or Continue. Resume only the canonical active profile’s record—never another profile’s last-saved choices.

Draft writes are best-effort and never block Back, Continue, Skip, navigation, or profile switching. After a failed write, keep the user’s in-memory values, show a persistent unsaved warning until a later write succeeds, and never promise that failed data will survive a reload. A reload restores the last confirmed local write. Before switching profiles, flush the old profile’s state; if the write still fails, keep it only in the session-local map keyed by its canonical profile ID. Skipping setup must not mark it complete or erase a saved draft. Existing completed records must continue to load into the normal Overview, and their appearance must still be interpreted by the existing Look Studio integration.

The visible privacy copy must accurately describe browser-local storage: data is not synced across devices and may be lost when browser data is cleared. No analytics, network calls, or storage of profile data outside the existing local store are introduced.

## Interaction, accessibility, and visual direction

- Keep the incumbent app identity. Use existing glass panels, semantic colors, typography, spacing, borders, focus styles, and Lucide icon conventions; avoid decorative imagery or a new palette.
- Use a visible step label such as “Step 2 of 5” plus a semantic progress indicator. The completion state is announced as success, not as step 6 of 5.
- Use real buttons and labelled native controls. Controls need accessible names, visible keyboard focus, and at least 44×44 px touch targets where interactive.
- Place validation beside its field, connect it with `aria-describedby`, and announce save/error status without repeatedly interrupting screen readers.
- On step changes, move focus to the new step heading after rendering while preserving a sensible Back/Continue order. Navigation must remain keyboard-accessible; no focus trap.
- At 320 px, 390 px, tablet, and desktop widths, keep content within the viewport, allow long goal labels to wrap, and keep buttons reachable above fixed mobile navigation.
- Respect the existing global reduced-motion rules. Any transition is purposeful feedback only and must not animate layout dimensions.

## Acceptance criteria

1. A new student profile opens the Welcome step within Overview; shell navigation remains visible, usable, and does not trap focus.
2. The five persisted steps appear in the specified order with visible progress and functional Back/Continue controls. Blank nickname validation is inline and focusable; other choices may be skipped.
3. Draft choices survive reload and resume for the same canonical profile. Switching profiles shows the other profile’s saved setup; switching back restores the first profile without cross-contamination. Existing simulation reset behavior remains intact.
4. Skip leaves the app usable, does not mark onboarding complete, and preserves any saved draft. A completed profile returns directly to Overview after reload and can reopen setup through its edit affordance.
5. The exact goal labels and existing selection limits remain unchanged. Appearance choices apply through the existing Look Studio mapping.
6. Browser-local privacy is described accurately; storage failure is visible and does not falsely claim progress or completion was saved.
7. Keyboard and screen-reader behavior, reduced motion, touch target sizes, and responsive layout pass targeted QA at 320 px, 390 px, tablet, and desktop sizes.
8. No backend, authentication, new external service, dependency, real participant data, or live-market integration is introduced.

## Implementation calls for the builder

- Use the current Overview route and app shell rather than adding a new route or modal. This preserves predictable navigation, avoids changing the user’s last-page behavior, and makes setup optional.
- Keep the existing onboarding store and canonical profile mapping; do not alter the store schema unless a failing behavior test proves the current API cannot support the specified flow.
- Treat the six visible beats as five saved stages plus a transient completion state to remain compatible with the store’s current 1–5 progress limit.
- Reuse the existing form choices and exact labels; avoid copy or product claims not approved above.

## Builder check and resolved calls

A fresh read-only builder check found four state and persistence questions. They are resolved here as product calls, without a user approval pause, because the user explicitly asked for autonomous continuation and the choices preserve local data rather than discard it:

1. Skip is available on every stage, attempts a save, returns to Overview, and does not complete the profile. Failed drafts remain in memory for the current session and are visibly marked unsaved.
2. Editing a completed profile starts at Personalization; the next edit/save marks it incomplete until Review is successfully saved. This makes interrupted edits resumable rather than silently treating them as finished.
3. Autosave failures never block navigation. Keep the current profile’s in-memory values, show an unsaved warning, and only claim completion after a confirmed write.
4. On profile change, attempt a final save for the old canonical profile ID. If unavailable, retain that draft only in the session-local map under that ID; load the new profile’s own persisted or volatile draft without mixing state.
