# 008. Screens as pure views plus bind functions; `app.js` as the composition root
- **Status:** Accepted 2026-12-09
- **Spec:** §5.3, §6.1 (`ui/`), §6.2 (use cases)

## Context
The next round of work is new features and a better UI. While every screen was a function inside `app.js` that
read module-level state and wrote `innerHTML`, no screen could be tested, and changing one meant editing the file
that also runs the mic, sync and command pipeline.

## Decision
- Each screen is a module in `ui/screens/` (or `ui/views/` for parts of the home screen) that exports:
  - `<name>View(vm) → html`: a **pure** function of a view model. Every user value goes through `esc` (`ui/dom.js`).
    It never touches `document` at load time, so it runs under `node --test`.
  - `bind<Name>(root, deps)`: attaches the listeners, scoped to `root`. Screen state (tab, open customer, reminder
    queue) and navigation stay in `app.js` and arrive as `deps` callbacks. Globals such as `confirm` arrive as deps too.
- `app.js` is the composition root. It builds the adapters, use cases and engine, owns the screen state, and routes
  between screens.
- The command pipeline lives in `app/record-command.js`, and every server call in `adapters/api.js`.
- To add a screen: create the module, write a view test, and add it to `SHELL` in `sw.js` and to `tsconfig.json`.

## Consequences
- Screens are tested in Node: content, ordering, and that every user value is escaped.
- `app.js` went from 915 to 538 lines with no change to any reply, balance or screen. A headless-Chrome run of the
  README script gave identical output before and after.
- Still in `app.js`, to be extracted next: the voice controller (mic, earpiece, clip, reply window), the home
  screen's binding (dictation watcher, focus, edit chips) and onboarding setup.
- Rendering is still a full `innerHTML` replace per screen. A smarter update is a later UI decision.

## Alternatives considered
- **A UI framework (Preact or Lit):** a build step or a runtime dependency (ADR 002), and a rewrite of every screen.
- **Leaving binding inside `app.js` and extracting only the views:** that halves the gain, because screen behaviour
  would still be untestable and spread across the root.
