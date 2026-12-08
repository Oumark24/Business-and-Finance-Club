# MH Orbs — Owner Decisions

**Last checked:** 2026-12-08 13:48 UTC. This register separates confirmed direction from decisions that still belong to Oumar. A later explicit owner instruction supersedes older repository wording.

## Confirmed decisions and constraints

| Topic | Owner direction / recorded choice | Implementation implication | Status |
|---|---|---|---|
| Branch governance | `main` is the source of truth; preserve its approved foundation; integrate selectively; use a separate Vibe integration branch from the exact current main commit; make a backup ref; never merge without explicit owner approval. | Keep all Vibe changes isolated. No force-push; no merge/cherry-pick to main without approval. | Decided |
| Roles | Vibe does roughly 80% of implementation. Coordinator/Globe and Audi compare, advise, challenge assumptions, and review; they do not implement product code in this handoff task. | Vibe owns code changes; review comments and decisions go in coordination files. | Decided |
| Visual identity | Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft Minimalism; dark-first, premium, youthful, contextual, expressive, accessible, responsive; solid-first surfaces with selective glass. | Preserve identity; no blanket glass effect or uniform templates. | Decided |
| Look Studio | Preserve Look Studio and theme customization. Current code defaults to `minimalism`; Liquid Glass remains selectable. | Do not change runtime default during doc correction; fix stale prose/comments only. | Current behavior verified; stale docs identified |
| Mobile menu | Keep menu toggle; remove separate X close; preserve swipe-to-open and swipe-to-close; move activation region to approximately 45% of screen width from left; keep accessible alternatives. | Keep the top-left accessible opener; preserve stationary-app overlay and dim scrim. Do not add bottom More. Use an activation strip/gesture anchor around the specified position, not a giant open region covering the left 45%; test and report if the geometry materially changes the interaction. | Direction decided; exact strip dimensions remain an implementation detail |
| Functionality / scope | Preserve existing routes, features, state, data contracts, and deployment. Current app is browser-local simulation; no backend, accounts, or real data in the present phase. | Visual work must not change product behavior or introduce services/data. | Decided |
| Globe integration | Globe branch is a source of selective candidates, not replacement main. | Avoid wholesale merge; inspect each candidate’s dependencies and regressions. | Decided |
| Install prompts | Main TODO Task 39 removed custom install UI and `beforeinstallprompt` interception. | Do not bring back Globe-only install guidance/prompt without a new owner decision. | Decided for current work |
| Current dark chrome | Main uses deep navy `#080d18`; Globe has a pure-black `#000000` variant. | Preserve main/canonical navy; do not copy pure black as an assumed improvement. | Decided for current work |

## Decisions still required from the owner

1. **Policy for consequential financial actions — BLOCKED — OWNER DECISION.** The existing Task 9 blocker asks for permitted action categories, thresholds/limits, and reviewer roles. Do not implement transaction-like actions, automated decisions, approvals, or thresholds until the owner decides.
2. **Identity, privacy, and expansion scope — BLOCKED where a proposed task depends on them.** `SCOPE.md` lists open questions around time advancement, identity/pseudonym policy, roles/approvals, market layers, peer comparison, AI, fictional narratives, backend/security. No current visual or navigation task should depend on these; keep the roadmap moving on independent work.
3. **Swipe activation geometry — owner intent is clear; no decision currently blocks a first prototype.** The instruction says approximately 45% from the left, but does not define the band width or whether 45% is the band’s start or center. Vibe may choose a narrow, testable implementation around that location and document the choice. If testing shows materially different UX options (e.g., broad gesture zone versus narrow handle), stop and present the concrete options and consequences to Oumar rather than silently changing the intent.

Do not record silence as approval. Add a dated entry whenever the owner makes a new decision; include the exact implementation boundary and any superseded decision.
