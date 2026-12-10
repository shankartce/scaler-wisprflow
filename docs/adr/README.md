# Architecture decision records

One file per decision, numbered in the order the architecture design (spec §8) lists them. Each record says what
was decided, why, and what it costs. A record is never edited to change its decision: a later record supersedes it.

| # | Decision | Status |
|---|---|---|
| [001](001-modular-monolith.md) | Modular monolith with ports and adapters, not a framework migration | Accepted 2026-12-09 |
| [002](002-no-runtime-deps-dev-tsc.md) | No runtime dependencies or build step; dev-only `tsc --checkJs` | Accepted 2026-12-09 |
| [003](003-python-offline-eval-only.md) | Python only for offline evaluation | Accepted 2026-12-09 |
| 004 | IndexedDB behind a repository (write-behind, rollout by flag) | Planned: written with the storage phase |
| 005 | AI gateway with versioned prompts and schema-checked output | Planned: written with the AI phase |
| 006 | Command traces as the data flywheel, plus privacy and retention | Planned: written with the AI phase |
| 007 | Retrieval by the existing fuzzy matcher instead of embeddings | Planned: written with the parsing phase |
| [008](008-ui-views-and-composition-root.md) | Screens as pure views plus bind functions; `app.js` as the composition root | Accepted 2026-12-09 |
| [009](009-hosting-render-free.md) | Stay on Render's free plan; do not move to Vercel yet | Accepted 2026-12-09 |

Spec: `docs/superpowers/specs/2026-12-08-architecture-evolution-design.md`.

## Template

```markdown
# NNN. Title
- **Status:** Proposed | Accepted YYYY-MM-DD | Superseded by NNN
- **Spec:** section

## Context
## Decision
## Consequences
## Alternatives considered
```
