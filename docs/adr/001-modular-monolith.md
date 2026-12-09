# 001. Modular monolith with ports and adapters, not a framework migration
- **Status:** Accepted 2026-12-09
- **Spec:** §4 (approach A), §6.1, §6.2

## Context
BolKhata is live in a 50-shop pilot. One 915-line `app.js` held boot, sync wiring, three network call sites, voice
control, the command pipeline, five screens and routing. The domain core (engine, parser, matcher, numbers, dates,
sync merge) was already pure and well tested. The next work is AI features and a better UI, and none of it may put
a pilot shop's ledger at risk.

## Decision
Evolve the code in place into a modular monolith with hexagonal edges:
- `core/`: pure rules, with no I/O and no globals (`core/policy.js` first; the existing pure modules move in later).
- `adapters/`: I/O behind injected dependencies (`adapters/api.js` wraps every server call behind `fetch`).
- `app/`: use cases with no DOM (`app/parse.js`, `app/record-command.js`).
- `ui/`: screens (ADR 008).
- `app.js`: the composition root.

Plain functions and objects throughout, the pattern `clip.js` and `earpiece.js` already used.

## Consequences
- Every step lands behind the existing tests, one commit at a time, with no rewrite.
- Each layer is tested under `node --test` with fakes (fake `fetch`, in-memory store).
- The stack looks less mainstream to a reviewer than React or Vite. These ADRs are where it is justified.
- Not done yet: moving the existing pure modules into `core/`, the engine's per-mode handlers, the server router,
  and the voice controller out of `app.js`.

## Alternatives considered
- **TypeScript, Vite and Preact, with Hono or Fastify:** a near-rewrite of the UI plus a build step during the pilot,
  with no gain the owner would see.
- **A Python AI service in the request path:** two runtimes on a free tier and an extra network hop for every command.
