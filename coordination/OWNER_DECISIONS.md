# MH Orbs — Owner Decisions

**Last checked:** 2026-12-08 13:59 UTC. This register separates confirmed direction from decisions that still belong to Oumar. The owner’s mission document was explicitly supplied as current instructions and its navigation decision is approved; it supersedes older repository wording.

## Confirmed decisions and constraints

| Topic | Owner direction / recorded choice | Implementation implication | Status |
|---|---|---|---|
| Branch governance | `main` is the source of truth; preserve its approved foundation; integrate selectively; use a separate Vibe integration branch from the exact current main commit; make a backup ref; never merge without explicit owner approval. | Keep all Vibe changes isolated. No force-push; no merge/cherry-pick to main without approval. | Decided |
| Roles | Vibe does roughly 80% of implementation. Coordinator/Globe and Audi compare, advise, challenge assumptions, and review; they do not implement product code in this coordination task. | Vibe owns code changes; review comments and decisions go in coordination files. | Decided |
| Visual identity | Modern Editorial Fintech + Dark Luxury Fintech + Contemporary Product / Soft Minimalism; dark-first, premium, youthful, contextual, expressive, accessible, responsive; solid-first surfaces with selective glass. | Preserve identity; no blanket glass effect or uniform templates. | Decided |
| Look Studio | Preserve Look Studio and theme customization. At main `ad5efb3`, the actual catalog has 14 styles; runtime defaults to `minimalism`, and Liquid Glass remains selectable. | Inspect/preserve every actual catalog ID and the schema; do not assume a fifteenth style or change the runtime default while correcting stale docs. | Current behavior verified; stale docs identified |
| Mobile navigation | Remove the X glyph, not keyboard-accessible dismissal. Keep a clearly labeled text control “Close menu” and the accessible top-left opener; preserve swipe-open/close; put swipe activation about 45% from the left; keep accessible alternatives, stationary shell and dim scrim. | Keep Escape, backdrop, destination dismissal and focus management. No bottom More. Acceptance criteria are in `ROADMAP.md` and `HANDOFF.md`. | **Approved and unblocked by the owner’s mission.** No further approval needed for the stated behavior. |
| Functionality / scope | Preserve existing routes, features, state, data contracts, and deployment. Current app is browser-local simulation; no backend, accounts, or real data in the present phase. | Visual work must not change product behavior or introduce services/data. | Decided |
| Globe integration | Globe branch is a source of selective candidates, not replacement main. | Avoid wholesale merge; inspect each candidate’s dependencies and regressions. | Decided |
| Install prompts | Main TODO Task 39 removed custom install UI and `beforeinstallprompt` interception. | Do not bring back Globe-only install guidance/prompt without a new owner decision. | Decided for current work |
| Current dark chrome | Main uses deep navy `#080d18`; Globe has a pure-black `#000000` variant. | Preserve main/canonical navy; do not copy pure black as an assumed improvement. | Decided for current work |

## Decisions still required from the owner

1. **Collapsed privacy notice — BLOCKED — OWNER DECISION.** Do not collapse, hide, or otherwise reduce the notice's visibility until Oumar decides.
2. **Policy for consequential financial actions — BLOCKED — OWNER DECISION.** The existing Task 9 blocker asks for permitted action categories, thresholds/limits, and reviewer roles. Do not implement transaction-like actions, automated decisions, approvals, or thresholds until the owner decides.
3. **Identity, privacy, and expansion scope — BLOCKED where a proposed task depends on them.** `SCOPE.md` lists open questions around time advancement, identity/pseudonym policy, roles/approvals, market layers, peer comparison, AI, fictional narratives, and backend/security. Independent visual and accessibility work may proceed.

Do not record silence as approval. Add a dated entry whenever the owner makes a new decision; include the exact implementation boundary and any superseded decision. The approved navigation mission must not be labeled blocked.
