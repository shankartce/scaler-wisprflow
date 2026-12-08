# Architecture Phases 0–1 (safety net, storage and scale) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make BolKhata safe to change and safe at pilot scale.
- **Phase 0:** CI, type checking, ADRs, a fix for each silent-data-loss bug, and server request logging with 413s.
- **Phase 1:** a storage port with write-behind persistence, an IndexedDB adapter behind a flag, O(1) balances, and
  batched pulls.

**Architecture:** this is the first step of the modular monolith in the spec.
- The store stays synchronous and in memory, so the engine and its tests don't change.
- Persistence moves behind a `LedgerRepo` port with per-record, write-behind writes.
- IndexedDB is one adapter, chosen at boot from the cached `/api/config` `features.storage`.
- The server gets request-id logging and a single 413 path around today's routes. The router split is Phase 2.

**Tech Stack:**
- Runtime: native ES modules in the browser and the Node 20 standard library on the server.
- devDependencies only: `typescript` (for `tsc --noEmit` type checking) and `fake-indexeddb` (tests).
- GitHub Actions for CI.

**Spec:** `docs/superpowers/specs/2026-12-08-architecture-evolution-design.md`. The sections that matter here are §3,
§5.1–5.2, §5.4, §6.5, §6.6, §7 rows 0–1 and §8.

## Global Constraints
- No runtime npm dependencies and no build step. `server.js` and `public/js/*` import only relative modules and
  `node:*`.
- devDependencies are allowed: `typescript`, `fake-indexeddb`.
- The Dockerfile keeps not running `npm install`.
- Phases 0–1 must not change any reply or balance:
  - The engine and parser tests keep their assertions.
  - Test files may change only imports and fixture setup.
  - Exception: the demo-mode `/api/config` assertion changes from `{}` to `{ features: { storage: 'local' } }`
    (Task 13).
- Demo mode must keep working with no env vars.
- Any user-facing text the owner sees on the main screen needs en, ta and hi variants in `public/js/replies.js`.
- Entries are append-only. IDs are UUIDs. Offline never blocks an entry.
- Windows checkout uses CRLF, so scripted edits must normalise `\r\n`.
- When any file under `public/js/` is added or changed, bump `CACHE` in `public/sw.js`. Add new browser modules to
  `SHELL`, except admin-only modules.
- `IndexedDB` is used only when the cached config says `features.storage === 'idb'` (env `STORAGE=idb`).
  Rollback = unset `STORAGE`.
- No dual writing to both stores.
- Commit per task (`feat:`, `fix:`, `chore:`, `docs:`). Never push or merge: merging to main redeploys Render.

## Review Focus
1. **A pilot phone with a real ledger and unsent rows opens the version with `STORAGE=idb`.** Migration must wait
   until the outbox is empty. After migration the ledger (customers, balances, recent entries) looks identical.
   → Task 13 tests "migration waits for an empty outbox" and "migrated store equals the legacy store".
2. **IndexedDB can't be opened** (private mode, blocked, or an old WebView). The app must fall back to localStorage
   and keep working, with no error screen.
   → Task 13 test "idb open failure falls back to local".
3. **The outbox's own localStorage write fails from quota.** The entry must still show on screen, the "not saved"
   banner state must be raised, and the row must still be pushed while the outbox is in memory.
   → Task 3 test "outbox save failure raises the same persist error".
4. **The events cap drops an event that hasn't been pushed yet.** The outbox must still push it.
   → Task 10 test "a trimmed event is still in the outbox".
5. **An oversized body on any POST route** (`/api/parse`, `/api/tts`, `/api/login`, `/api/admin/shops`) must get
   413 and never 500.
   → Task 6 test loops over all four routes.

---

## Phase 0: Safety net

### Task 1: Dev tooling, type check and CI

**Files:**
- Modify: `package.json`
- Create: `package-lock.json` (generated), `tsconfig.json`, `.github/workflows/ci.yml`
- Modify: JSDoc only, in the files listed in `tsconfig.json`

**Interfaces:**
- Produces:
  - `npm run typecheck` (= `tsc --noEmit -p tsconfig.json`)
  - CI job `test` running `npm ci`, `npm test`, `npm run typecheck` on push and pull_request

- [ ] **Step 1:** Add devDependencies `typescript@^5.6` and `fake-indexeddb@^6`, and the script
  `"typecheck": "tsc --noEmit -p tsconfig.json"`. Run `npm install` to create `package-lock.json`.
  - `.gitignore` already ignores `node_modules`.
- [ ] **Step 2:** Create `tsconfig.json` with these compiler options and files:
  - `allowJs: true`, `checkJs: true`, `noEmit: true`, `strict: false`
  - `target` and `module`: `ES2022`; `moduleResolution: "bundler"`; `lib: ["ES2022", "DOM"]`; `skipLibCheck: true`
  - `files`: `public/js/numbers.js`, `public/js/translit.js`, `public/js/dates.js`, `public/js/match.js`,
    `public/js/parser.js`, `public/js/serial.js`, `public/js/data.js`, `public/js/sync.js`
- [ ] **Step 3:** Run `npm run typecheck`. Fix every error **with JSDoc annotations only**, never a runtime change.
  - If a file can't pass without a runtime change, remove it from `files` and list it in ADR 002 (Task 2) as
    "joins in Phase 2".
- [ ] **Step 4:** Prove the check bites.
  - Temporarily add `/** @type {number} */ const x = 'a';` to `public/js/dates.js`, run `npm run typecheck`.
    Expected: FAIL TS2322.
  - Remove the line, run again. Expected: exit 0.
- [ ] **Step 5:** Create `.github/workflows/ci.yml`: `ubuntu-latest`, `actions/setup-node@v4` with node 20 and npm
  cache, then `npm ci`, `npm test`, `npm run typecheck`.
- [ ] **Step 6:** Run `npm test` (expected 171/171) and `npm run typecheck` (expected exit 0).
- [ ] **Step 7:** Commit with `chore: dev-only type check (tsc --checkJs) and CI workflow`.

### Task 2: Architecture decision records

**Files:**
- Create: `docs/adr/README.md` (index plus the template: Status, Context, Decision, Consequences, Alternatives)
- Create: `docs/adr/001-modular-monolith.md` through `007-retrieval-by-fuzzy-matcher.md`

**Interfaces:**
- Produces: ADRs 001–007 exactly as spec §8 lists them, each 20–50 lines, each citing the spec section it comes from.
- ADR 002 lists any module left out of `checkJs` by Task 1.
- ADR 004 states write-behind, rollout by flag, rollback by unsetting it, and no dual writes (spec §6.6).

- [ ] **Step 1:** Write the seven ADRs and the index from spec §4, §6.2, §6.3, §6.4 and §6.6. Status: "Accepted
  2026-12-08". No new decisions beyond the spec.
- [ ] **Step 2:** Verify that `ls docs/adr` lists 8 files and that every link in `README.md` resolves.
  Run: `node -e "const fs=require('fs');const t=fs.readFileSync('docs/adr/README.md','utf8');for(const m of t.matchAll(/\]\((.*?\.md)\)/g)) if(!fs.existsSync('docs/adr/'+m[1])) throw m[1]"`
  Expected: no output.
- [ ] **Step 3:** Commit with `docs: ADRs 001-007 for the architecture evolution`.

### Task 3: Storage write failures are reported, never swallowed (P0, spec §5.1)

**Files:**
- Modify: `public/js/data.js` (`localBackend`, `createStore` save path)
- Modify: `public/js/replies.js` (key `notSaved`)
- Modify: `public/js/app.js` (banner)
- Test: `tests/data.test.js`, `tests/sync.test.js`

**Interfaces:**
- Produces:
  - `localBackend(key?, { onError?: (err) => void } = {})`
    - `save(s)` returns `true` on success.
    - On failure it calls `onError(err)` and returns `false`. It never throws, because outbox and store callers
      run inside `onChange`.
  - Store gains:
    - `store.persist`: `{ ok: boolean, error: string|null }`
    - `store.onPersist(fn)`, which returns an unsubscribe function
    - `store.retrySave()`, which re-saves now and returns a boolean
  - A backend whose `save` returns `false` (or throws) sets `persist.ok = false`.
  - The next successful save sets `persist.ok = true` and notifies `onPersist` listeners.
  - Backends that return `undefined` (the existing test backends) count as success.
- `replies.js` `notSaved` (exact text):
  - en: `Not saved on this phone: storage is full. Free some space; entries still go to the server when online.`
  - ta: `இந்த போனில் சேமிக்க முடியவில்லை: இடம் நிரம்பிவிட்டது. இடத்தை காலி செய்யுங்கள்; இணையம் வந்ததும் சர்வரில் சேமிக்கப்படும்.`
  - hi: `इस फ़ोन पर सेव नहीं हुआ: जगह भर गई है. थोड़ी जगह खाली करें; इंटरनेट आने पर एंट्री सर्वर पर जाएगी.`

- [ ] **Step 1: Write the failing tests** in `tests/data.test.js`:
  - `test('a failed save keeps the entry in memory, raises persist.ok=false, and the next good save clears it')`
    - The backend's `save` throws `Object.assign(new Error('quota'), { name: 'QuotaExceededError' })` while
      `full = true`.
    - `addEntry` still returns an entry, and `store.balance('c1')` includes it.
    - The `onChange` listener fired once.
    - `store.persist` deep-equals `{ ok: false, error: 'quota' }`, and an `onPersist` spy was called with it.
    - Set `full = false`. `store.retrySave()` returns `true` and `store.persist.ok === true`.
  - `test('localBackend.save returns false and calls onError when storage throws')`
    - Stub `globalThis.localStorage` with a `setItem` that throws. Restore it in `finally`.
- [ ] **Step 2:** Write the failing test in `tests/sync.test.js`:
  - `test('outbox save failure raises the same persist error')`
    - Build `createOutbox(localBackend('k', { onError }))` with a throwing `localStorage` stub.
    - `push` does not throw, `size === 1`, and `onError` was called once.
- [ ] **Step 3:** Run `node --test tests/data.test.js tests/sync.test.js`. Expected: the 3 new tests FAIL.
- [ ] **Step 4:** Implement the `localBackend` and store changes above.
  - `save()` wraps `backend.save` in try/catch and treats a `false` return or a throw as failure.
  - Error text is `err.message || String(err)`.
- [ ] **Step 5:** In `app.js`, add the banner and retry:
  - Pass `onError` to both the store's and the outbox's `localBackend`. It sets one `storageError` flag and repaints.
  - Show a persistent banner `#persist-banner` (add it to `index.html` and style it in `styles.css`) with
    `notSaved` in the shop's reply language while `!store.persist.ok || storageError`.
  - Retry `store.retrySave()` every 30 s while it is not ok.
  - Add `notSaved` to `replies.js` with the three strings.
- [ ] **Step 6:** Run `npm test`. Expected: all pass (171 + 3).
- [ ] **Step 7:** Commit with `fix(data): a failed save on the phone is shown and retried, never swallowed`.

### Task 4: Corrupt stored ledger is kept, and a full pull restores it (P0)

**Files:**
- Modify: `public/js/data.js`, `public/js/sync.js`, `public/js/app.js`
- Test: `tests/data.test.js`, `tests/sync.test.js`

**Interfaces:**
- Produces:
  - Backends may implement `backup(raw: string)`.
    - `localBackend` writes `raw` to key `${key}.corrupt.${Date.now()}`, then `save` writes over the main key.
    - The corrupt text is kept under the new key; the main key is not left unparseable.
  - `store.recovered: boolean` is `true` when stored text existed but failed to parse.
  - `createSync({ ..., fullPull = false })`: when `true`, the saved cursor is ignored and replaced by `{}` on the
    first pull.
  - `app.js` passes `fullPull: store.recovered`.

- [ ] **Step 1: Write the failing tests.**
  - In `tests/data.test.js`: `test('unparseable stored ledger is backed up before anything overwrites it')`
    - The backend's `load` returns `'{"customers":[{bad'` and records `backup` and `save` calls in order.
    - `createStore({ mode: 'pilot', backend })`.
    - `backup` was called with the raw text **before** any `save`, and `store.recovered === true`.
  - In `tests/sync.test.js`: `test('fullPull ignores a saved cursor and pulls from zero')`
    - Use the existing fake remote pattern in that file, with a cursor backend holding `{"entries": 999999}`.
    - After `pullOnce`, `remote.since` was called with `0` for every table.
- [ ] **Step 2:** Run `node --test tests/data.test.js tests/sync.test.js`. Expected: 2 FAIL.
- [ ] **Step 3:** Implement as in Interfaces. A backend without `backup` behaves as today.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `fix(data): keep a corrupt stored ledger and pull everything back from the server`.

### Task 5: A skipped remote settings row is pulled again (P0, `sync.js:179-181`)

**Files:**
- Modify: `public/js/sync.js` (`pullOnce`)
- Test: `tests/sync.test.js`

**Interfaces:**
- Produces: when a settings row is skipped because the outbox holds local settings, `marks.settings` is **not**
  advanced past it.

- [ ] **Step 1:** Write the failing test
  `test('a settings row skipped while local settings wait is applied on a later pull')`.
  - The outbox holds a settings change, and the fake remote returns settings `{ shopName: 'Remote', syncedAt: 50 }`.
  - The first `pullOnce` leaves `store.state.settings.shopName` unchanged and the saved cursor has no
    `settings >= 50`.
  - Clear the outbox with `ack`. The second `pullOnce` sets `shopName === 'Remote'`.
- [ ] **Step 2:** Run `node --test tests/sync.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement by moving the `marks[t]` update after the skip check.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `fix(sync): a remote settings change skipped during a local edit is not lost`.

### Task 6: Server request ids, JSON access log, 413 everywhere, richer health

**Files:**
- Modify: `server/http.js`, `server.js`
- Test: `tests/server.test.js`

**Interfaces:**
- Produces:
  - `readBody` rejects with an `Error('too large')` that has `status = 413`.
  - In `server.js`, the top-level catch maps `err.status === 413` to `send(res, 413, { error: 'too large' })`.
    Everything else stays 500.
  - `withRequestLog(handler, { log = (line) => console.log(line), now = Date.now } = {})` in `server/http.js`.
    - It wraps the request handler and sets the `x-request-id` response header.
    - The id is the incoming `x-request-id` if it matches `/^[\w-]{8,64}$/`, otherwise `crypto.randomUUID()`.
    - On `res` finish it logs one JSON line: `{"t":<iso>,"id":…,"method":…,"path":<pathname, no query>,"status":…,"ms":…}`.
    - It never logs bodies, headers or IPs.
  - `/api/health` returns `{ ok, llm, model, version, uptimeS, supabase: boolean, signIn: boolean }`.
    - `version` comes from `package.json`, read once at startup with `fs.readFileSync`.
    - `signIn` is `supabase && PIN_PEPPER`.
  - Update the header comment in `server.js`.

- [ ] **Step 1: Write the failing tests** in `tests/server.test.js`:
  - `test('an oversized body gets 413 on every POST route, never 500')`
    - Use `startServer({ GEMINI_API_KEY: 'test-key-not-real' })`.
    - POST 3 MB of `'x'` to `/api/parse`, `/api/tts`, `/api/login` and `/api/admin/shops`. Each status is 413.
  - `test('every response carries a request id and one JSON log line')`
    - The response header `x-request-id` is non-empty, and a supplied `x-request-id: test-req-12345678` is echoed.
    - Capture the child's stdout lines. One line parses as JSON with `path === '/api/health'`, `status === 200` and
      the same `id`.
  - `test('health reports version, uptime and what is configured')`
    - With no env: `version === '1.0.0'`, `typeof uptimeS === 'number'`, `supabase === false`, `signIn === false`.
  - `startServer` must expose the collected stdout lines: return `{ url, stop, lines }`.
- [ ] **Step 2:** Run `node --test tests/server.test.js`. Expected: 3 FAIL.
- [ ] **Step 3:** Implement as in Interfaces. Remove the now-redundant local 413 try/catch blocks only where the
  shared path covers them. Keep `/api/transcribe-parse`'s `content-length` pre-check.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(server): request ids, JSON access log, 413 on every route, richer health`.

**Phase 0 exit check:**
- `npm ci && npm test && npm run typecheck` (the CI job's three commands) are green locally.
- The workflow itself first runs when the product owner pushes; that is not done here.
- Demo smoke test: `node server.js` with no env, then `/`, `/admin` and `/api/health` all return 200.

---

## Phase 1: Storage and scale

### Task 7: Shared limiter that prunes expired keys

**Files:**
- Create: `server/limiter.js`
- Modify: `server/auth.js` (re-export `createLimiter` from `./limiter.js` so current imports keep working),
  `server.js` (import from `./server/limiter.js`)
- Test: `tests/limiter.test.js`

**Interfaces:**
- Produces: `createLimiter({ max = 5, windowMs = 900000, now = Date.now } = {})`
  → `{ hit(key): boolean, get size(): number }`.
  - At most once per `windowMs`, `hit` deletes every key whose window has ended.

- [ ] **Step 1:** Write the failing test `test('limiter forgets keys whose window has passed')`.
  - With a fake `now`, hit 1000 distinct keys, so `size === 1000`.
  - Advance `windowMs + 1` and hit one key. `size === 1`.
  - Also keep the existing behaviour: `max: 2` gives `true`, `true`, `false`.
- [ ] **Step 2:** Run `node --test tests/limiter.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. Move the function out of `auth.js` and re-export it.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `refactor(server): shared limiter module that prunes expired keys`.

### Task 8: O(1) lookups and balances in the store

**Files:**
- Modify: `public/js/data.js`
- Test: `tests/data.test.js`

**Interfaces:**
- Produces:
  - `store.get(table, id)`: an O(1) record lookup through a per-table `Map`, rebuilt on load and `reset()`, and kept
    up to date by every add, update, remove and applyRemote.
  - `customer(id)` and `item(id)` use it.
  - `balance(customerId)` reads a `Map<customerId, number>`.
    - It is updated on `addEntry`, `voidEntry` and remote entry apply (old live contribution out, new in).
    - It must equal the old scan.
  - `customersByDue()`, `entriesFor()` and `lastEntry()` keep their results. `entriesFor` uses a per-customer list
    index.

- [ ] **Step 1:** Write the failing test
  `test('indexed balances equal a full scan after random adds, voids and remote merges')`.
  - Use a seeded PRNG (mulberry32, seed 42) for 2000 random operations on the demo store: `addEntry`
    credit/payment, `voidEntry`, and `applyRemote('entries', …)`, including a remote void of a local entry and a
    remote new entry.
  - After every 100 operations, for every customer, `store.balance(id)` equals
    `entries.filter(live && customerId).reduce(±amount)` computed in the test.
  - Also assert `store.get('customers','c1') === store.state.customers[0]`.
- [ ] **Step 2:** Run `node --test tests/data.test.js`. Expected: FAIL (`store.get` is not a function).
- [ ] **Step 3:** Implement the indexes as in Interfaces.
- [ ] **Step 4:** Run `npm test`. Expected: all pass. The engine's balance assertions are unchanged.
- [ ] **Step 5:** Commit with `perf(data): O(1) record lookups and balances (index kept in step with every write)`.

### Task 9: Batched pull: one persist per page, no O(n²)

**Files:**
- Modify: `public/js/data.js` (`applyRemoteMany`), `public/js/sync.js` (`pullOnce`)
- Test: `tests/sync.test.js`

**Interfaces:**
- Consumes: `store.get(table, id)` (Task 8).
- Produces: `store.applyRemoteMany(table, records)`.
  - Same semantics as `applyRemote` per record.
  - One persist and one subscriber notification per call.
  - `pullOnce` merges each page with `mergeRecord(t, store.get(t, r.id), r)` and applies it through
    `applyRemoteMany`.
  - Settings keep their per-row path, including the Task 5 rule.

- [ ] **Step 1:** Write the failing test `test('pulling 10k entries persists once per page and takes under 2 s')`.
  - The fake remote returns 10,000 entries for one customer in pages of 1000, with a backend that counts `save`
    calls.
  - `save` count ≤ 10 + 4 (pages plus tables).
  - Elapsed time from `performance.now()` is under 2000 ms.
  - `store.balance(customerId)` equals the sum.
- [ ] **Step 2:** Run `node --test tests/sync.test.js`. Expected: FAIL (save count is about 10,000).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `perf(sync): apply each pulled page in one write`.

### Task 10: Keep the last 500 events on the phone

**Files:**
- Modify: `public/js/data.js` (`addEvent`, `normaliseState`; `export const EVENTS_KEPT = 500`)
- Test: `tests/data.test.js`, `tests/sync.test.js`

**Interfaces:**
- Produces: after `addEvent`, `state.events.length <= EVENTS_KEPT`, keeping the newest. `normaliseState` trims on
  load too.

- [ ] **Step 1: Write the failing tests.**
  - `test('only the newest 500 events are kept on the phone')`: 600 `addEvent` calls give `length === 500`, and the
    first kept event is the 101st added.
  - `test('a trimmed event is still in the outbox')`: with sync wired to a failing remote, add 600 events. The
    outbox holds 600 event changes, and the earliest event's id is among them.
- [ ] **Step 2:** Run the two files. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `perf(data): cap stored events at 500 (the server keeps all)`.

### Task 11: `LedgerRepo` port, write-behind queue, memory repo

**Files:**
- Create: `public/js/ports.js` (JSDoc `@typedef` only), `public/js/adapters/memory-repo.js`, `public/js/write-queue.js`
- Modify: `public/js/data.js` (`openStore`; the store accepts `repo`)
- Test: `tests/write-queue.test.js`, `tests/data.test.js`

**Interfaces:**
- Produces:
  - The `LedgerRepo` typedef is all async:
    - `loadAll(): Promise<{customers, items, entries, events, settings, meta} | null>`
    - `putMany(table, records)`; `table` is one of `customers`, `items`, `entries`, `events`
    - `removeMany(table, ids)`
    - `putSettings(settings)`
    - `putMeta(key, value)`
    - `clear()`
  - `createMemoryRepo(initial?)` implements it. It also exposes `calls` (an array of `[method, table, count]`) for
    tests.
  - `createWriteQueue(repo, { onStatus = () => {}, retryMs = 5000, setTimer = setTimeout })`
    → `{ put(table, record), remove(table, id), settings(obj), flush(): Promise<void>, get status() }`.
    - It coalesces by `table:id` and writes in arrival order.
    - On a rejected write it keeps the batch, reports `{ ok: false, error }` through `onStatus`, and retries after
      `retryMs`.
    - Success reports `{ ok: true, error: null }`.
  - `openStore(opts & { repo })` → `Promise<store>`.
    - It awaits `repo.loadAll()`. When that returns `null` it starts from the same defaults as `createStore`
      (demo seed, or the pilot's empty data) and writes them.
    - It returns a store with the same API whose persistence goes through the write queue: per-record `put`, item
      tombstones go to `remove`, and device and shared settings go to `settings`.
    - `store.persist` follows the queue status (Task 3's contract).
    - `createStore({ backend })` is unchanged, so existing tests keep using it.

- [ ] **Step 1: Write the failing tests.**
  - `tests/write-queue.test.js`:
    - `test('writes are per record, coalesced, in order')`: two puts of the same id plus one other give one
      `putMany` per table after `flush()`, with the last version of the record.
    - `test('a failed write is kept, reported, and retried')`: the repo rejects once. `status.ok` is `false` with
      an error, the fake `setTimer` fires, `flush()` resolves, the repo holds the record, and `status.ok` is
      `true`.
  - `tests/data.test.js`:
    - `test('openStore writes each change as one record, never the whole ledger')`: open the demo store on a
      memory repo and do one `addEntry`. After `flush`, the only new call is `['putMany','entries',1]`.
    - `test('openStore reloads what it wrote')`: open, add a customer and an entry, flush, then open a second
      store on the same repo. Balances and `customer()` are equal.
- [ ] **Step 2:** Run the two files. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement. Have `openStore` share code with `createStore`: extract the store body into an
  internal `buildStore(state, persistence)`. `createStore` passes the legacy whole-state persistence;
  `openStore` passes the queue.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(data): LedgerRepo port with per-record write-behind persistence`.

### Task 12: IndexedDB adapter

**Files:**
- Create: `public/js/adapters/idb-repo.js`
- Test: `tests/idb-repo.test.js` (uses `import { indexedDB } from 'fake-indexeddb'`)

**Interfaces:**
- Consumes: the `LedgerRepo` typedef (Task 11).
- Produces: `openIdbRepo({ indexedDB, name })` → `Promise<LedgerRepo>`.
  - Database version 1, with object stores `customers`, `items`, `entries` and `events` (keyPath `id`) and `kv`
    (out-of-line keys, holding `settings` and `meta:*`).
  - `putMany` and `removeMany` each run in one readwrite transaction and resolve on `complete`, rejecting on
    `error` or `abort`.
  - `loadAll()` returns `null` when every store is empty and `kv` has no settings.
  - It rejects (never hangs) when open is `blocked` or errors, within 3000 ms.
  - The `name` for a pilot shop is `bolkhata.pilot.<shopId>`; for the demo it is `bolkhata.v1`.

- [ ] **Step 1: Write the failing tests.**
  - `test('round-trips records, settings and meta')`
  - `test('removeMany deletes only the given ids')`
  - `test('loadAll of a fresh database is null')`
  - `test('a failing open rejects instead of hanging')`: pass a fake factory whose `open()` request fires
    `onerror`.
- [ ] **Step 2:** Run `node --test tests/idb-repo.test.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with the raw IndexedDB API and small promise helpers. No library.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(data): IndexedDB adapter for the ledger`.

### Task 13: Choose storage at boot, one-time migration, rollback

**Files:**
- Create: `public/js/storage.js`
- Modify: `server.js` (`/api/config` always returns `features`), `public/js/app.js` (async boot), `public/sw.js`
  (`SHELL` + `CACHE`), `.env.example`, `docker-compose.yml`, `CLAUDE.md`
- Test: `tests/storage.test.js`, `tests/server.test.js`

**Interfaces:**
- Consumes: `openStore`, `createStore`, `localBackend` (Tasks 3, 11), `openIdbRepo` (Task 12),
  `createSync({ fullPull })` (Task 4).
- Produces:
  - `chooseStorage({ wanted, marker, outboxSize, mode })` → `{ kind, migrate, rollback }`. It's a pure function.
    - `kind` is `'idb'` or `'local'`; `migrate` and `rollback` are booleans.
    - `wanted` is `'idb'` or `'local'`, read from the **cached** config `features.storage`, default `'local'`.
    - `marker` is `null` or `{ kind: 'idb', at }`, from localStorage key `bolkhata.storage.<storeKey>`.

    | wanted | marker | outbox (pilot) | Result |
    |---|---|---|---|
    | `local` | none | any | `{ kind: 'local', migrate: false, rollback: false }` |
    | `local` | idb | any | `{ kind: 'local', migrate: false, rollback: true }` |
    | `idb` | idb | any | `{ kind: 'idb', migrate: false, rollback: false }` |
    | `idb` | none | > 0 | `{ kind: 'local', migrate: false, rollback: false }` (wait for sync) |
    | `idb` | none | 0, or demo mode | `{ kind: 'idb', migrate: true, rollback: false }` |

  - `openLedger({ storeKey, mode, shopId, deviceId, wanted, outboxSize, localStorage, indexedDB, onError })`
    → `Promise<{ store, kind, rollback }>`.
    - Migrate: read the legacy state via `localBackend(storeKey)`, `repo.clear()`, write every table, then set the
      marker `{kind:'idb', at: Date.now()}`. The legacy key is left untouched.
    - Rollback: delete the marker and return `rollback: true`. The caller then passes `fullPull: true` to
      `createSync`.
      - The spec (§6.6) says the cursor resets to the migration time. A full pull is a superset of that: simpler,
        no stored time to trust, and it costs one full pull.
      - Ledger this as a ruling when executing.
    - If `openIdbRepo` or the migration throws: use `createStore` with `localBackend` and no marker, so the next
      boot tries again.
  - `/api/config` returns `{ features: { storage } }` plus the Supabase keys when configured.
    - `storage` is `'idb'` when `process.env.STORAGE === 'idb'`, else `'local'`.
  - `app.js`:
    - Boot becomes `const { store, rollback } = await openLedger(...)`. Top-level await is fine in a module.
    - `wanted` comes from the cached `bolkhata.config`. A flag change takes effect on the next app open.
    - `createSync` gets `fullPull: store.recovered || rollback`.

- [ ] **Step 1: Write the failing tests.**
  - `tests/storage.test.js`:
    - `test('chooseStorage follows the table')`: one assertion per row above.
    - `test('migration waits for an empty outbox')`: pilot mode with `outboxSize: 3` gives `kind 'local'` and no
      marker set.
    - `test('migrated store equals the legacy store')`
      - Seed a localStorage stub with a pilot state: 3 customers, 40 entries including a void, and settings.
      - `openLedger` with `wanted 'idb'` and fake-indexeddb.
      - `kind === 'idb'`, the marker is set, the legacy key is unchanged.
      - `customersByDue()`, `recentEntries(5)` and `settings` deep-equal those from
        `createStore({ backend: localBackend(key) })`.
    - `test('idb open failure falls back to local')`: an `indexedDB` whose open errors gives `kind 'local'`, no
      marker, and a working store.
    - `test('rollback clears the marker and asks for a full pull')`: marker set and `wanted 'local'` give
      `rollback === true` and the marker removed.
  - `tests/server.test.js`: change the demo-mode `/api/config` assertion to
    `{ features: { storage: 'local' } }`, and add `STORAGE: 'idb'` → `features.storage === 'idb'`.
- [ ] **Step 2:** Run `node --test tests/storage.test.js tests/server.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement `storage.js` and `/api/config`.
- [ ] **Step 4:** Wire `app.js`, then do the housekeeping:
  - Add `storage.js`, `write-queue.js`, `ports.js`, `adapters/memory-repo.js` and `adapters/idb-repo.js` to `SHELL`,
    and bump `CACHE` to `bolkhata-shell-v4`.
  - Document `STORAGE` (default unset = localStorage) in `.env.example`, `docker-compose.yml` and the CLAUDE.md
    Env section.
  - In CLAUDE.md's Architecture list, add `storage.js`, `write-queue.js` and `adapters/`.
- [ ] **Step 5:** Run `npm test` and `npm run typecheck`. Expected: all pass, exit 0.
- [ ] **Step 6:** Commit with `feat(storage): IndexedDB behind STORAGE=idb, one-time migration, rollback by unsetting it`.

**Phase 1 exit check:**
- `npm test`, `npm run typecheck`.
- Demo smoke test with no env (`/`, `/admin`, `/api/health`, and `/api/config` → `{ features: { storage: 'local' } }`).
- `STORAGE=idb node server.js` and `/api/config` shows `idb`.
- The 10k-entry test from Task 9 passes.
- The phone checks are the product owner's (browser only, not automatable here). Write them in the ledger as open
  items:
  - With `STORAGE=idb`, the demo opens twice (the first open caches the config, the second migrates), the ledger
    looks the same, and DevTools → Application → IndexedDB shows `bolkhata.v1`.
  - Unset `STORAGE` and open twice, and the ledger is still there.
