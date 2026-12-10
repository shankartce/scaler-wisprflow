# Architecture EOD build: safety net and a UI-ready app layer (Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the user chose sequential, one-after-another execution) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In one working day, make BolKhata safe to change (CI, type check, no silent data loss, 413s and request logs) and split the 915-line `app.js` into tested view, use-case and adapter modules. The next round of UI/UX features can then be built screen by screen without touching voice, sync or storage.

**Context.** The approved architecture design (`docs/superpowers/specs/2026-12-08-architecture-evolution-design.md`) is 16 days of work. The user wants what can be finished **today** with TDD, then plans to add new features and a better UI/UX. So this plan takes:
- **The Phase 0 safety net**, unchanged from `docs/superpowers/plans/2026-12-08-architecture-phase-0-1.md`.
- **The cheap, independent parts of Phase 1:** limiter pruning, the events cap and O(1) balances.
- **The UI-facing slice of Phase 2:** `core/policy.js`, an API adapter, a record-command use case, and pure view modules per screen.

It **defers** the risky or multi-day parts: the IndexedDB move (0-1 plan Tasks 11–13), batched pulls (0-1 plan Task 9), engine state-pattern handlers, moving existing modules into `core/`, the server router split, and everything in Phases 3–5.

**Architecture:** Existing modules stay where they are, so no import paths churn. New modules go straight into the spec's target folders (§6.1):
- `public/js/core/` (pure rules)
- `public/js/adapters/` (network I/O behind injected `fetch`)
- `public/js/app/` (use cases, no DOM)
- `public/js/ui/` (pure `view(vm) → html` functions plus `bind(root, deps)` DOM wiring)

`app.js` becomes the composition root, plus voice control and routing.

**Tech Stack:**
- Native ES modules in the browser, Node 20 standard library on the server, `node --test`.
- devDependency `typescript` only (`tsc --noEmit --checkJs`).
- GitHub Actions for CI.

**Spec:** `docs/superpowers/specs/2026-12-08-architecture-evolution-design.md` (§3, §5.1–5.4, §6.1–6.2, §7 rows 0–2, §8). Tasks marked "0-1 plan Task N" are carried out **exactly as written** in `docs/superpowers/plans/2026-12-08-architecture-phase-0-1.md`, with only the amendments listed here.

## Global Constraints
- No runtime npm dependencies and no build step. Browser and server code import only relative modules and `node:*`. The Dockerfile keeps not running `npm install`.
- devDependencies: `typescript@^5.6` only. `fake-indexeddb` is **not** added (IndexedDB is deferred).
- **No reply, balance or rendered screen may change.** Engine and parser test assertions stay as they are. There is one exception: the 0-1 plan's Task 6 health check fields.
- Any user-facing text the owner sees in the app needs en, ta and hi variants in `public/js/replies.js`.
- Entries are append-only. IDs are UUIDs. Offline never blocks an entry. The rule parser works with no key and no network.
- Every user value placed into `innerHTML` goes through `esc` (currently in `app.js:133`, moving to `ui/dom.js`).
- The command box stays `<input id="typein" type="text">` (Wispr Flow needs it).
- When any file under `public/js/` changes, bump `CACHE` in `public/sw.js`. New browser modules go into `SHELL`.
- Windows checkout uses CRLF, so scripted edits must normalise `\r\n`.
- Work on a new branch `arch/eod-safety-ui`, cut from `bolkhata-pilot`. Commit once per task. **Never push or merge**: merging to main redeploys Render.
- Every new module goes into `tsconfig.json` `files`, so the type check covers it from day one.

## Review Focus
1. **The outbox's own localStorage write fails because storage is full.** The entry must still show, the banner must appear, and the row must still be pushed. This is covered by the 0-1 plan's Task 3 test "outbox save failure raises the same persist error".
2. **An oversized body on any POST route** must get 413, never 500. This is covered by the 0-1 plan's Task 6 loop over four routes.
3. **The events cap drops an event that hasn't been pushed yet.** It must still be pushed. This is covered by the 0-1 plan's Task 10 test "a trimmed event is still in the outbox".
4. **Gemini is slow, returns 429 or is unreachable.** The command must silently use the rules, as it does today. This is covered by Task 9 here: `api.parse` returns `null` on timeout or non-2xx, and `createHybridParser` then returns the rules.
5. **A customer or item name contains HTML** (`<img src=x onerror=…>`) after the screens move. It must render escaped on every screen. This is covered by Task 11 and Task 12 tests named "escapes user values".

---

### Task 0: Branch and save this plan
- [ ] Run `git switch -c arch/eod-safety-ui` from `bolkhata-pilot`.
- [ ] Copy this plan to `docs/superpowers/plans/2026-12-09-architecture-eod.md`.
- [ ] Commit with `docs: EOD architecture plan (safety net + UI-ready app layer)`.

## Part A: Safety net (Phase 0)

### Task 1: Dev-only type check and CI = 0-1 plan Task 1
**Amendments:**
- Step 1 adds `typescript@^5.6` only, not `fake-indexeddb`.
- The CI workflow file is `.github/workflows/ci.yml`. Leave `keepalive.yml` untouched.

**Exit:** `npm ci && npm test && npm run typecheck` is green (171 tests).

### Task 2: Storage write failures are reported, never swallowed = 0-1 plan Task 3
**Amendments:**
- The banner `#persist-banner` goes in `public/index.html` directly under `<header>`, styled like `.warn` (`public/styles.css:172`) and `hidden` by default.
- `app.js` sets its text with `say('notSaved', uiLang()).text`. Check how `say` shapes its return in `replies.js` and follow that.

**Exit:** 174 tests pass.

### Task 3: A corrupt stored ledger is kept, and a full pull restores it = 0-1 plan Task 4
No amendments. **Exit:** all tests pass.

### Task 4: A skipped remote settings row is pulled again = 0-1 plan Task 5
No amendments. The fix is at `public/js/sync.js:179-181`: don't advance `marks.settings` for a row that was skipped. **Exit:** all tests pass.

### Task 5: Request ids, JSON access log, 413 everywhere, richer health = 0-1 plan Task 6
No amendments. **Exit:** all tests pass, and `node server.js` with no env serves `/`, `/admin` and `/api/health` with 200.

### Task 6: Shared limiter that prunes expired keys = 0-1 plan Task 7
No amendments.

### Task 7: Keep the last 500 events on the phone = 0-1 plan Task 10
No amendments.

## Part B: A UI-ready app layer (Phase 2 slice)

### Task 8: `core/policy.js`: one home for thresholds and the parse-choice rule

**Files:**
- Create: `public/js/core/policy.js`
- Modify: `public/js/engine.js:14-15` (re-export from policy)
- Test: `tests/policy.test.js`

**Interfaces:**
- Produces:
  - `export const MIN_CONFIDENCE = 0.7`
  - `export const LARGE_AMOUNT = 3000`
  - `isConfident(parse) → boolean`: `(parse?.confidence ?? 0) >= MIN_CONFIDENCE`
  - `pickParse(rules, llm) → parse`: this is today's rule from `app.js:118-123`, moved **byte for byte**. It sets `llm.lang = rules.lang`. If `llm.intent === 'unknown'` or `(llm.confidence ?? 0) < Math.max(MIN_CONFIDENCE, rules.confidence)`, it returns `isConfident(rules) ? rules : llm`. Otherwise it returns `llm`.
- `engine.js` changes its two `export const` lines to `export { MIN_CONFIDENCE, LARGE_AMOUNT } from './core/policy.js'` plus an import for its own use. Existing importers keep working.

- [ ] **Step 1:** Write the failing tests:
  - `test('rules win ties')`: rules 0.9 and llm 0.9 return rules.
  - `test('a more confident llm parse wins and takes the rules language')`: rules `{confidence:0.6, lang:'ta'}` and llm `{intent:'credit', confidence:0.9}` return llm, with `lang === 'ta'`.
  - `test('an unknown llm parse falls back to rules when they are confident')`
  - `test('both weak: the llm parse is returned (today's behaviour)')`: rules 0.5 and llm `{intent:'unknown', confidence:0.2}` return llm.
  - `test('engine re-exports the same thresholds')`: `engine.MIN_CONFIDENCE === policy.MIN_CONFIDENCE`, and the same for `LARGE_AMOUNT`.
- [ ] **Step 2:** Run `node --test tests/policy.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. Add `core/policy.js` to `tsconfig.json`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `refactor(core): policy module for confidence and large-amount thresholds and the parse choice`.

### Task 9: `adapters/api.js` and the hybrid parser: every network call out of `app.js`

**Files:**
- Create: `public/js/adapters/api.js`, `public/js/app/parse.js`
- Modify: `public/js/app.js` (replace `loadConfig`, `parse`, `transcribeParse`, `blobToBase64`, the health fetch and the TTS fetch)
- Test: `tests/api.test.js`

**Interfaces:**
- Produces, in `adapters/api.js`:
  - `catalogueFor(state) → { customers: [{name, honorific}], items: [{name, aliases, unit}] }`: the mapping now repeated at `app.js:111-112` and `app.js:250-251`.
  - `createApi({ fetch, storage, parseTimeoutMs = 7000, audioTimeoutMs = 9000 })` returns:
    - `config() → Promise<object>`: fetches `/api/config` and caches it under `storage` key `bolkhata.config`. If the fetch fails, it returns the cached value or `{}`.
    - `health() → Promise<{ llm: boolean, model: string|null }>`. On failure it returns `{ llm: false, model: null }`.
    - `parse(transcript, catalogue) → Promise<object|null>`: POST `/api/parse`. It returns `null` on a timeout (AbortController), a non-2xx response or a throw.
    - `transcribe(blob, catalogue) → Promise<object|null>`: base64 in 0x8000 chunks, as at `app.js:231-236`. POST `/api/transcribe-parse`. It returns `null` on any failure.
    - `tts({ text, lang }) → Promise<Blob>`: throws on non-2xx, so the caller keeps today's message.
- Produces, in `app/parse.js`:
  - `createHybridParser({ parseRules, api, getState, llmOn }) → (text) => Promise<parse>`.
    - It computes the rules parse first. When `!llmOn()` it returns the rules parse with no fetch.
    - Otherwise it calls `api.parse`. If that returns `null`, it returns the rules parse. Otherwise it returns `pickParse(rules, out)` (Task 8).
- `app.js`:
  - `const api = createApi({ fetch: globalThis.fetch.bind(globalThis), storage: localStorage })`
  - `const parse = createHybridParser({ ..., llmOn: () => llm.on })`
  - Its `transcribeParse(blob)` becomes `api.transcribe` followed by setting `r.lang` from `parseRules`, as today.

- [ ] **Step 1:** Write the failing tests, each with a fake `fetch` that records its calls:
  - `test('config caches on success and falls back to the cache offline')`
  - `test('parse returns null on 429, 502 and a throw')`
  - `test('parse times out and returns null')`: the fake `fetch` resolves only when `signal` aborts, with `parseTimeoutMs: 20`.
  - `test('transcribe posts base64 audio and the catalogue')`: `new Blob([Uint8Array.of(1,2,3)])` gives `audio === 'AQID'`.
  - `test('hybrid parser: no key means no fetch and the rules parse')`
  - `test('hybrid parser: an llm failure silently returns the rules parse')`: use the demo store and `parseRules`. The result deep-equals `parseRules(text, store.state)`.
  - `test('catalogueFor sends names, honorifics, aliases and units only')`: the demo store gives 5 customers and 15 items, with no `phone` keys.
- [ ] **Step 2:** Run `node --test tests/api.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement both modules and rewire `app.js`. Remove the now-unused helpers from `app.js`. Add both modules to `tsconfig.json`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `refactor(app): API adapter and hybrid parser behind injected fetch (rules fallback unchanged)`.

### Task 10: `app/record-command.js`: the command pipeline as a use case

**Files:**
- Create: `public/js/app/record-command.js`
- Modify: `public/js/app.js` (`run`, `runNow` at `app.js:314-337`; `lowConfidence` at 171)
- Test: `tests/record-command.test.js`

**Interfaces:**
- Consumes: `createSerial` (`public/js/serial.js`), `isConfident` (Task 8), `parseRules`.
- Produces:
  - `chooseInput(text, alts, state, engineMode) → string`. When `engineMode === 'idle'`, `alts` is non-empty and the rules parse of `text` is not confident, it returns the first confident alternative. Otherwise it returns `text`. This is today's behaviour at `app.js:326-329`.
  - `isLowConfidence(texts, state) → boolean`: the same as `app.js:171`.
  - `createCommandRunner({ engine, store, before = () => {}, onReply })` returns `{ run(text, { alts = [], fromMic = false, source, parsed = null } = {}) → Promise<reply> }`.
    - Commands run one at a time through `createSerial`.
    - `before({ fromMic })` is called first. `app.js` uses it to abort the recogniser and clip and set the mic to processing.
    - In pilot mode with `engine.mode === 'idle'`, it adds `store.addEvent({ type: 'command', source })`.
    - It calls `engine.handle(input, parsed ? { source, parsed } : { source })`, sets `reply.heard = input`, calls `onReply(reply)` and returns the reply.
    - `source` defaults to `fromMic ? 'earpiece' : 'typed'`.
- In `app.js`, `run(text, alts, fromMic, source, parsed)` call sites become `runner.run(text, { alts, fromMic, source, parsed })`. `onReply` sets `micState = 'idle'` and calls `showReply(reply, true)`. `transcript = text` and `lastSource = source` move into `before`.

- [ ] **Step 1:** Write the failing tests, using the demo store and the real `createEngine({ store, parse: (t) => parseRules(t, store.state) })`:
  - `test('a confident alternative replaces a misheard top guess')`: `chooseInput('the weather is nice', ['the weather is nice too', 'Lakshmi akka two kilo rice'], store.state, 'idle')` returns `'Lakshmi akka two kilo rice'`. First assert that the rules parse of the top guess is below `MIN_CONFIDENCE`, so the test can't pass by accident.
  - `test('alternatives are ignored mid-dialogue')`: `engineMode 'confirm'` returns `text`.
  - `test('the README credit then sari saves with the same replies and balance')`:
    - `run('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar')` gives `status === 'pending'`.
    - `run('sari')` gives `status === 'saved'`.
    - `store.balance('c1') === 1865`.
  - `test('pilot mode records one command event per new command with its source')`: use a pilot store with one customer and one priced item. `run(…, { source: 'wispr' })` produces an event `{type:'command', source:'wispr'}`. The follow-up `'sari'` adds no second event.
  - `test('two commands sent together run one after the other')`: a `parse` that resolves after 10 ms. Start both runs without awaiting the first. The order of `onReply` calls is first, then second.
- [ ] **Step 2:** Run `node --test tests/record-command.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement, rewire `app.js`, and add the module to `tsconfig.json`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `refactor(app): record-command use case (serial queue, alternatives, command events)`.

### Task 11: `ui/dom.js` and the home views (reply card, entry row, setup card, home)

**Files:**
- Create: `public/js/ui/dom.js`, `public/js/ui/views/reply.js`, `public/js/ui/views/home.js`
- Modify: `public/js/app.js` (`replyCard`, `setupCard`, `renderHome`'s template, `entryRow`, `TRY`, `MIC_SVG`, helpers at 132-135 and 577), `public/js/admin.js:13` (import `esc` from `./ui/dom.js`)
- Test: `tests/views-home.test.js`

**Interfaces:**
- Produces, in `ui/dom.js` (moved as is):
  - `esc(s)`
  - `$(sel, root = document)` (it touches `document` only when called)
  - `fmtTime(ts)`, `LANG_NAME`, `langLabel(l)`
- Produces, in `ui/views/reply.js`: `replyCard(reply|null) → html`. This is the body of `app.js:457-505`, unchanged.
- Produces, in `ui/views/home.js`:
  - `TRY`, `MIC_SVG`
  - `entryRow(store, entry) → html`
  - `setupCard({ store, contactsSupported: boolean }) → html` (it returns `''` unless pilot mode and not onboarded)
  - `homeView({ store, reply, transcript, contactsSupported, speechSupported, ttsSupported, earpiece: { supported, armed } }) → html`: the template string from `renderHome` at `app.js:516-537`.
  - `bindHome(root, deps)` is **not** created. Home binding stays in `app.js`, because it is entangled with voice, dictation and focus. Its extraction is deferred with the voice controller.
- All view modules are pure. They import only from `ui/dom.js`, `numbers.js`, `whatsapp.js` and `replies.js`, and they never touch `document` at load time.

- [ ] **Step 1:** Write the failing tests, using the demo store `createStore({ backend: { load: () => null, save: () => {} } })`:
  - `test('reply card: ready state, pending draft with yes/no/cancel, and total')`
    - A pending draft for c1 with lines `[{qty:2,unit:'kg',name:'Ponni rice',price:60,amount:120}]`, total 120 and balanceAfter 1838.
    - The html contains `data-say="yes"`, `₹120` and `₹1,838`.
  - `test('reply card escapes user values')`: `text: '<img src=x onerror=alert(1)>'` gives html containing `&lt;img` and not `<img src=x`.
  - `test('home view shows today's credit, total due and the recent entries')`: total due for the seed is `₹8,458` (1718+950+1240+2450+2100). `id="typein"` has `type="text"`.
  - `test('setup card shows only for a pilot shop that has not finished setup')`
  - `test('entry row escapes user values')`: a customer named `<b>x</b>`.
- [ ] **Step 2:** Run `node --test tests/views-home.test.js`. Expected: FAIL.
- [ ] **Step 3:** Move the code. `app.js`'s `renderHome` becomes `$('#view').innerHTML = homeView({...})` followed by today's binding lines. Add the modules to `tsconfig.json`, and to `SHELL` in `sw.js` (bump `CACHE` once in Task 13).
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `refactor(ui): shared dom helpers and pure home views`.

### Task 12: Customer, reminder, price and settings screens as view and bind modules

**Files:**
- Create: `public/js/ui/screens/customers.js` (list, detail and reminders), `public/js/ui/screens/prices.js`, `public/js/ui/screens/settings.js`
- Modify: `public/js/app.js` (`renderReminders`, `renderCustomers`, `renderDetail`, `renderPrices`, `renderSettings`, `shopCard`, `bindShopCard`, `LOGIN_ERRORS`, `bindSetup`)
- Test: `tests/views-screens.test.js`

**Interfaces:**
- Pattern for every screen:
  - `xView(vm) → html` is pure and tested.
  - `bindX(root, deps)` attaches the same listeners as today. Each `$('#id')` becomes `root.querySelector('#id')`, and each closure over module state becomes a `deps` call.
  - `deps` is an object of callbacks supplied by `app.js`, for example `{ store, rerender, openDetail(id), track(type), startReminders(), … }`.
  - The listener code is moved, not rewritten.
- Produces, in `ui/screens/customers.js`:
  - `customersView({ store, due })`
  - `detailView({ store, customer })`
  - `remindersView({ store, reminders, voiceOk })`
  - `bindCustomers`, `bindDetail`, `bindReminders`
- Produces, in `ui/screens/prices.js`: `pricesView({ store })`, `bindPrices`.
- Produces, in `ui/screens/settings.js`:
  - `settingsView({ store, llm, voices: { ta, hi }, speechSupported, contactsSupported, pendingSync })`
  - `shopCard(...)`
  - `LOGIN_ERRORS`
  - `bindSettings`
- `app.js` keeps the screen state (`tab`, `detailId`, `reminders`) and `render()` routing.
- The direct writes `store.state.settings.* =` at `app.js:35-36` and `809-810` move to `store.setSetting`, with one exception. `shopName` in the demo is set with `setSetting('shopName', …)`. This fires `onChange`, but demo mode has no sync, so it changes nothing visible. Write that down in the commit body.

- [ ] **Step 1:** Write the failing tests:
  - `test('customers view lists highest due first with a reminder count')`: the first row is `Selvi akka ₹2,450`, and the button says `Send reminders (${dueCustomers(store).length})`.
  - `test('detail view shows balance, entries and the WhatsApp link for c1')`: it contains `₹1,718` and `wa.me/`.
  - `test('reminders view walks the queue and ends with "All reminders done"')`
  - `test('prices view shows every item and counts unpriced ones')`: 15 `price-row`. After `store.addItem({ name:'Kadalai paruppu' })` it says `1 item(s) have no price yet`.
  - `test('settings view: demo has Reset, pilot has Sync now and Sign out')`
  - `test('screens escape user values')`: a customer `"><script>` renders escaped in the customers, detail and reminders views, and an item named the same in prices.
- [ ] **Step 2:** Run `node --test tests/views-screens.test.js`. Expected: FAIL.
- [ ] **Step 3:** Move the code and rewire `app.js`. Add the modules to `tsconfig.json` and `SHELL`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass. `wc -l public/js/app.js` should be about 450 or less, from 915.
- [ ] **Step 5:** Commit with `refactor(ui): customer, reminder, price and settings screens as view and bind modules`.

### Task 13 (stretch: do it only if time allows; nothing later depends on it): O(1) lookups and balances = 0-1 plan Task 8
No amendments. The seeded random test (mulberry32, seed 42, 2000 operations) proves that balances equal a full scan.

### Task 14: Docs, service worker and end-to-end smoke

**Files:**
- Modify: `public/sw.js` (`CACHE` → `bolkhata-shell-v4`; `SHELL` adds `/js/core/policy.js`, `/js/adapters/api.js`, `/js/app/parse.js`, `/js/app/record-command.js`, `/js/ui/dom.js`, `/js/ui/views/reply.js`, `/js/ui/views/home.js`, and `/js/ui/screens/{customers,prices,settings}.js`)
- Modify: `CLAUDE.md` (Commands: `npm run typecheck`. Architecture: the new folders, one line each, plus "new screens: add `ui/screens/<name>.js` with `xView`/`bindX` and a view test")
- Create: `docs/adr/README.md`, `docs/adr/001-modular-monolith.md`, `002-no-runtime-deps-dev-tsc.md`, `003-python-offline-eval-only.md`, `008-ui-views-and-composition-root.md`. The README lists 004–007 as "planned, written in their phase" (spec §8 numbering kept).

- [ ] **Step 1:** Write the ADRs (20–40 lines each) from spec §4, §6.2 and §6.3. ADR 008 records the `xView`/`bindX` pattern, the pure-view rule and what is still deferred: the voice controller, home binding and engine handlers.
- [ ] **Step 2:** Check that every `/js/…` entry in `SHELL` exists. Run `node -e "const t=require('fs').readFileSync('public/sw.js','utf8');for(const m of t.matchAll(/'(\/js\/[^']+)'/g)) if(!require('fs').existsSync('public'+m[1])) throw m[1]"`. Expected: no output.
- [ ] **Step 3:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 4:** Browser smoke test (the `run` skill or claude-in-chrome) against `node server.js` with no env, in demo mode, after "Reset demo data":
  - Type the README script into `#typein`: credit → `sari` → `Ravi 500 kuduthaan` → `sari` → `Who owes more than two thousand?` → `Cancel last entry` → `sari` → `Send reminder to Lakshmi akka`.
  - The replies match the README table. Lakshmi akka's balance is ₹1,865 after the first save.
  - Open every tab: Customers → detail → back, Send reminders → Next, Prices (edit an alias and see it saved), Settings. No console errors.
  - Tap a "Try saying" chip; it runs as `chip`.
- [ ] **Step 5:** Commit with `docs: ADRs and CLAUDE.md for the new layers; sw: cache the new modules`.

---

## Deferred (written down so the next plan picks them up)
- IndexedDB storage behind `STORAGE=idb` (0-1 plan Tasks 11–13). First measure real store sizes on pilot phones.
- Batched pull (0-1 plan Task 9).
- The voice controller and home binding out of `app.js`.
- Engine state-pattern handlers. Moving existing modules into `core/`.
- The server router and `routes/`. Admin on a shared PostgREST adapter.
- Phases 3–5: AI gateway, traces and eval, retrieval, learning, copilot, photo import.

## Verification (end of day)
- Run `npm ci && npm test && npm run typecheck`. All green: 171 existing tests plus about 35 new ones.
- Run `node server.js` with no env: `/`, `/admin` and `/api/health` give 200, and `/api/health` includes `version` and `uptimeS`.
- POST 3 MB to `/api/parse` and get 413.
- The browser smoke from Task 14, Step 4 passes.
- `git log --oneline bolkhata-pilot..` shows one commit per task. Nothing is pushed.
