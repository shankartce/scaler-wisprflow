# 002. No runtime dependencies or build step; dev-only `tsc --checkJs`
- **Status:** Accepted 2026-12-09
- **Spec:** §3, §6.3

## Context
`docker compose up` must not be able to fail on npm, and the PWA must update the moment a file changes on the
server. The code still needs type safety as it grows.

## Decision
- The browser loads native ES modules as they are, and the server imports only `node:*` and relative modules.
  The Dockerfile never runs `npm install`.
- `typescript` is a **devDependency only**. `npm run typecheck` runs `tsc --noEmit` with `checkJs` over the files
  listed in `tsconfig.json`, and types come from JSDoc.
- Every new module joins `tsconfig.json` on the day it is written. Older modules join one at a time; a module that
  can't pass without a runtime change stays out until it is refactored.
- CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm test` and `npm run typecheck`.

## Consequences
- No build output and no bundler, so deploy cannot break at the build step.
- The type check catches mismatched shapes across modules, and it was shown to fail on a planted type error.
- `strict` is off for now. Tightening it is a later step.
- The only lockfile entry is `typescript`.

## Alternatives considered
- **Converting to `.ts`:** needs a build step.
- **No types:** cheaper today, but the AI and UI work ahead crosses many module boundaries.
