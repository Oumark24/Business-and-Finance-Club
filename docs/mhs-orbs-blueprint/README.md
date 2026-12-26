# MHS ORBS blueprint workspace

This workspace is a working record for the unified Business & Finance Club application. It is not an approval to deploy or to treat every documented requirement as implemented.

## Evidence labels

- **CONFIRMED** — explicitly approved product direction.
- **VERIFIED** — checked in the current source, schema, configuration, or tests.
- **PROPOSED** — a technical recommendation or implementation assumption, not a product decision.
- **OPEN** — requires a product decision or further specification.
- **BLOCKED** — cannot be completed safely without additional information or access.

## Current integration baseline

- The original `main` and `Startover` branches are protected.
- Active implementation is on the local `vibe/mhs-orbs-unified` worktree, based on `Startover` commit `856c4957aa896d02e6ddd82d0925f3a62deaaf4d`.
- No remote push, deployment, branch merge, or destructive database operation is authorized by this workspace.
- The earlier blueprint directory was absent when this work began; this focused record replaces it rather than claiming to restore unseen files.

## Documents

- [Decision register](06-decision-register.md) — approved direction, verified current state, assumptions, and open questions.

## Current implementation boundary

The first implementation slice aligns the existing server-backed sandbox shell with the five approved destinations, adds a session-owned **My Profile** page, and introduces a membership-checked school-code join/selection API. Financial rescaling, registration/membership separation, session-based multi-school selection in the UI, resident continuity, loans, monetary policy, and the remaining business workflows are not represented as complete until their code and tests are present.
