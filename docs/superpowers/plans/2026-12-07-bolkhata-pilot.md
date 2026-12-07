# BolKhata Pilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the BolKhata demo into a pilot-ready installable web app for 50 Tamil Nadu shops. It needs earpiece and Wispr Flow voice modes, offline-first Supabase sync, shop code + PIN sign-in, voice-note bills, onboarding, pilot metrics and a staff admin page.

**Architecture:**
- **Phone:** the existing browser modules stay the core. `data.js` becomes an offline-first store with UUIDs, append-only entries and a change feed that an outbox syncs to Supabase (Postgres + Auth + RLS per `shop_id`).
- **Server:** `server.js` stays dependency-free and is split into `server/*.js` modules. It adds PIN login (proxying Supabase Auth with a server-side pepper), Gemini audio parsing, Gemini TTS, and staff-only shop creation.
- **Admin:** a separate static page (`/admin`) that talks to Supabase under a staff role.

**Tech Stack:** Node ≥20 (std-lib only), native browser ES modules, no build step, `node:test`, Supabase (PostgREST + GoTrue over `fetch`), Gemini API (text, audio-in, TTS), Web Speech API, Media Session API, Contact Picker API, Web Share API, Service Worker.

**Spec:** `docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md`

## Global Constraints

- Zero npm runtime dependencies and no build step. Browser code is native ES modules under `public/js/`. Engines: `"node": ">=20"` (for global `crypto.randomUUID` and `fetch`).
- Nothing is written to the ledger until the owner confirms ("sari" / "haan" / "ok"). Entries above `LARGE_AMOUNT` (3000) need a second confirmation. Confidence below `MIN_CONFIDENCE` (0.7) gets "say again".
- The LLM never does price maths. It only returns `{intent, customer, items:[{name,qty,unit}], amount, confidence}`.
- The rule parser works with no key and no network. Every Gemini or TTS failure falls back silently (rules / text bill). Timeouts: server 6000 ms, client 7000 ms.
- The mic is never always-listening: on-screen button or earpiece press, plus one optional 6-second reply window.
- Every user-facing reply has `en`, `ta`, `hi` variants in `replies.js`.
- Entries are append-only: cancel or undo sets `voidedAt` and never deletes. Balances ignore voided entries.
- IDs are UUIDs (`crypto.randomUUID()`).
- Offline never blocks an entry.
- Reminders are never sent without the owner's tap (wa.me and Web Share only).
- The command box stays `type="text"`.
- Every entry records `source` ∈ `earpiece | wispr | typed | chip` and `outcome` ∈ `first_time | corrected | undone | voided`. Any change before confirmation counts as `corrected`.
- Starter items have `price: null, priceStatus: 'unconfirmed'` until confirmed. No unconfirmed price ever reaches a bill.
- Demo mode (no sign-in, seeded data, no sync) must keep working at the public URL. Pilot shops start empty.
- `SUPABASE_SERVICE_ROLE_KEY` and `PIN_PEPPER` are server-only and never sent to the browser. The app must start with no env vars set.
- Existing 26 tests keep passing at every commit.

## Review Focus

1. **Long offline period, then reconnect, while staff edited the same shop in admin.** Expectation: no entry lost, and an entry voided on either side stays voided. Pinned in Task 6 (`merge keeps earliest voidedAt; entries never overwritten`).
2. **Phone already has old demo data in localStorage** (sequential `e1` IDs, no new fields). Expectation: demo still loads, balances are unchanged, and new IDs never collide. Pinned in Task 2 (`old-format state loads and normalises`).
3. **Repeated wrong PINs.** Expectation: the 6th attempt within 15 min for a shop code gets HTTP 429 and never reaches Supabase. Pinned in Task 5.
4. **Wispr Flow inserts text in several bursts, or while the reply window mic is open.** Expectation: exactly one submit, with the final text, and the field is cleared. Pinned in Task 11.
5. **An unconfirmed-price item reaches a bill or total.** Expectation: the engine asks for the price first, and a bill never shows `NaN` or `₹0` lines. Pinned in Task 3 and Task 12.

## File Map

| File | Responsibility |
|---|---|
| `public/js/data.js` (modify) | Store: UUIDs, entry fields, void, normalise old state, demo/pilot modes, change feed, `applyRemote` |
| `public/js/engine.js` (modify) | `handle(text, meta)`: source/outcome/transcript tracking, void-based undo, unconfirmed prices, `opening` intent |
| `public/js/parser.js` (modify) | `opening` intent ("old balance") |
| `public/js/dates.js` (new) | `parseSpokenDate(text, now)` in en/ta/hi |
| `public/js/sync.js` (new) | Outbox, `createSync`, `supabaseRemote` |
| `public/js/session.js` (new) | Login/refresh/logout against `/api/login` and Supabase refresh |
| `public/js/earpiece.js` (new) | Media Session earpiece trigger |
| `public/js/clip.js` (new) | MediaRecorder audio clip capture |
| `public/js/dictation.js` (new) | Wispr Flow text detection + auto-submit |
| `public/js/metrics.js` (new) | Pure pilot metrics (shared by app and admin) |
| `public/js/onboarding.js` (new) | Contacts import, starter-item loader |
| `public/js/whatsapp.js` (modify) | `buildBillSpeech`, `dueCustomers` |
| `public/js/app.js` (modify) | Boot (demo/pilot), sign-in screen, wiring of all of the above |
| `public/js/admin.js`, `public/admin.html` (new) | Staff admin page |
| `public/sw.js` (new) | App-shell cache |
| `public/data/starter-items.json` (new) | About 150 Tamil Nadu kirana items, no prices |
| `server.js` (modify) | Routing only |
| `server/gemini.js`, `server/supabase.js`, `server/auth.js`, `server/admin.js`, `server/tts.js`, `server/http.js` (new) | Server modules |
| `supabase/migrations/001_pilot.sql` (new) | Schema + RLS |
| `.github/workflows/keepalive.yml` (new) | Health ping cron |
| `docs/pilot-handbook.md` (new) | Setup checklist, metric definitions, Wispr Flow notes |

All new tests are flat `tests/<name>.test.js` files, so the existing `npm test` script (`node --test tests/*.test.js`) picks them up unchanged.

---

## Day 1

### Task 1: Phone spike (throwaway) and the A-vs-B decision

**Files:**
- Create (throwaway, deleted at the end of this task): `public/spike/index.html`, `public/spike/spike.js`
- Create (kept): `docs/superpowers/spikes/2026-12-07-phone-spike.md`

**Interfaces:**
- Produces: the decision (A or B) plus answers that later tasks read. Task 9 needs check 4 and Task 11 needs check 7.

- [ ] **Step 1: Build the spike page.** The page has one button per check, and each check logs to an on-screen `<pre>` with timestamps:
  1. **Arm earpiece:** loop a 1-second silent WAV (made as a data URI in JS) in `<audio loop>`, then set `navigator.mediaSession.setActionHandler` for `play`, `pause`, `nexttrack`, `previoustrack` and log each event.
  2. **Earpiece → recognise:** inside the media handler, call `new webkitSpeechRecognition().start()` with `lang='ta-IN'` and log the result or error.
  3. **Which mic:** log `navigator.mediaDevices.enumerateDevices()` audio inputs while the BT headset is connected.
  4. **Recognition + MediaRecorder:** start both together, record 4 s, and log the blob size and the recognition result.
  5. **Share WAV:** `navigator.canShare({files})`, then `navigator.share({files:[new File([wav],'bill.wav',{type:'audio/wav'})], text:'test'})`.
  6. **Contacts:** `'contacts' in navigator`, then `navigator.contacts.select(['name','tel'],{multiple:true})`.
  7. **Wispr:** a `<input type="text">` that logs every `keydown` (key, keyCode), `beforeinput` (inputType), `input` (inputType, value) and `change`, each with timestamps.
  8. **Voices:** list `speechSynthesis.getVoices()` filtered to `ta`/`hi`.

- [ ] **Step 2: Serve the page to the phone.** Run `node server.js`. Tell the user to open `chrome://flags/#unsafely-treat-insecure-origin-as-secure` on the phone, add `http://<PC-LAN-IP>:3000`, relaunch Chrome, and open `http://<PC-LAN-IP>:3000/spike/`. Find the PC's IP with `ipconfig`.

- [ ] **Step 3: The user runs all 8 checks.** For check 7, they dictate the 7 README demo commands with Wispr Flow (Tamil selected, then English selected) and paste the logs back.

- [ ] **Step 4: Record the results** in `docs/superpowers/spikes/2026-12-07-phone-spike.md`: a table of check → result → consequence. **Decision rule:**
  - If check 1 or 2 fails, the result is **B**. Stop after this task and write a separate plan for the Capacitor shell. Days 2–4 tasks that don't touch speech still apply.
  - If check 4 fails, Task 9 uses the "say it again" clip mode.
  - If check 7 shows no `input` event, Task 11 uses polling.
  - If check 5 fails, Task 12 drops the voice-note button.

- [ ] **Step 5: Delete `public/spike/`, then commit the results doc.**
```bash
git rm -r --cached public/spike 2>/dev/null; rm -rf public/spike
git add docs/superpowers/spikes/2026-12-07-phone-spike.md
git commit -m "docs: phone spike results and A/B decision"
```

### Task 2: Store with UUIDs, append-only entries, demo/pilot modes and a change feed

**Files:**
- Modify: `public/js/data.js`, `package.json` (engines `>=20`)
- Test: `tests/data.test.js` (new)

**Interfaces:**
- Produces, on `createStore({ backend, mode = 'demo', shopId = null, deviceId = null, now })`:
  - `mode` is `'demo' | 'pilot'`. In demo mode the store seeds via `seedData()`. In pilot mode it starts from `emptyData()`: no customers, no items, no entries, `settings: { recogLang: 'ta-IN', speak: true, autoListen: true }`.
  - `addEntry({ customerId, type, items, amount, method, ts, source, outcome, transcript, confidence, parser })` returns an entry with `id` (UUID), `shopId`, `deviceId`, `recordedBy: deviceId`, `updatedAt` (ms), `voidedAt: null`.
  - `voidEntry(id, reason)` sets `voidedAt` and `voidReason`, updates `updatedAt`, and returns the entry or `null`.
  - `setEntryOutcome(id, outcome)`.
  - `removeEntry` is **deleted**.
  - `balance`, `entriesFor`, `recentEntries`, `todaysCredit`, `lastEntry` and `customersByDue` all **skip voided entries**.
  - `addItem({..., price, priceStatus = 'confirmed'})` and `confirmPrice(itemId, price)`.
  - `addEvent({ type, source = null, ts })` with `type ∈ 'app_open' | 'command' | 'reminder_text' | 'reminder_voice'`.
  - `onChange(fn)`, where `fn({ table: 'customers'|'items'|'entries'|'events'|'settings', record })` fires after every write. It returns an unsubscribe function.
  - `applyRemote(table, record)` applies a pulled record **without** firing `onChange`.
- `export function emptyData()` and `export function normaliseState(raw)`.
- Customers, items and events also get UUID `id`, `shopId`, `updatedAt`.

- [ ] **Step 1: Write the failing tests** in `tests/data.test.js`:

```js
test('new entries get UUIDs and pilot metadata', () => {
  const s = createStore({ backend: mem(), mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
  const c = s.addCustomer({ name: 'Lakshmi', honorific: 'akka' });
  const e = s.addEntry({ customerId: c.id, type: 'credit', items: [], amount: 100, source: 'earpiece', outcome: 'first_time' });
  assert.match(e.id, /^[0-9a-f-]{36}$/);
  assert.equal(e.shopId, 'S1'); assert.equal(e.deviceId, 'D1'); assert.equal(e.voidedAt, null);
});
test('pilot mode starts empty; demo mode seeds', () => {
  assert.equal(createStore({ backend: mem(), mode: 'pilot' }).state.customers.length, 0);
  assert.equal(createStore({ backend: mem() }).state.customers.length, 5);
});
test('voided entries are kept but excluded from balance', () => {
  const s = createStore({ backend: mem() });
  const e = s.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 147 });
  assert.equal(s.balance('c1'), 1865);
  s.voidEntry(e.id, 'undo');
  assert.equal(s.balance('c1'), 1718);
  assert.ok(s.state.entries.find((x) => x.id === e.id).voidedAt);
});
test('old-format state loads and normalises', () => {
  const old = JSON.stringify(seedData()); // sequential ids, no new fields
  const s = createStore({ backend: { load: () => old, save() {} } });
  assert.equal(s.balance('c1'), 1718);
  const e = s.addEntry({ customerId: 'c1', type: 'credit', items: [], amount: 1 });
  assert.notEqual(e.id, 'e101');
  assert.ok(s.state.entries.every((x) => 'voidedAt' in x));
});
test('onChange fires for writes but not for applyRemote', () => { /* count calls: addCustomer → 1, applyRemote → still 1 */ });
test('unconfirmed item has null price until confirmPrice', () => {
  const s = createStore({ backend: mem(), mode: 'pilot' });
  const it = s.addItem({ name: 'Kadalai Paruppu', unit: 'kg', price: null, priceStatus: 'unconfirmed' });
  assert.equal(it.price, null);
  s.confirmPrice(it.id, 120);
  assert.equal(s.item(it.id).priceStatus, 'confirmed'); assert.equal(s.item(it.id).price, 120);
});
```

- [ ] **Step 2: Run `node --test tests/data.test.js`.** Expected: FAIL.
- [ ] **Step 3: Implement the interfaces above in `data.js`.** `normaliseState` fills missing `voidedAt: null`, `updatedAt: ts`, `priceStatus: 'confirmed'` and `events: []`. It keeps existing IDs (old `c1`/`e1` IDs stay valid strings). Drop `seq`/`nextId` for new records. Replace the engine's single `store.removeEntry` call with `store.voidEntry(id, 'undo')`. Task 3 adds the outcome logic.
- [ ] **Step 4: Run `npm test`.** Expected: all pass, including the original 26.
- [ ] **Step 5: Commit** with `git commit -m "feat(data): UUIDs, append-only entries, pilot mode, change feed"`.

### Task 3: Engine tracks source, outcome and transcript, and handles unconfirmed prices

**Files:**
- Modify: `public/js/engine.js`
- Test: `tests/engine.test.js` (append)

**Interfaces:**
- Consumes: Task 2 `addEntry` fields, `voidEntry`, `setEntryOutcome`, `confirmPrice`.
- Produces: `engine.handle(text, meta = {})`, where `meta = { source?: 'earpiece'|'wispr'|'typed'|'chip', parsed?: ParseResult }`.
  - `meta.parsed` lets Task 9 pass a Gemini-audio parse and skip `parseFn`.
  - The draft records `source`, `transcript`, `confidence` and `parser` (`'rules' | 'gemini-text' | 'gemini-audio'`, mapped from `parsed.source` values `'rules' | 'gemini' | 'gemini-audio'`) from the **first** command of the draft.
  - `draft.corrected = true` when the draft passes through `choose`, `askCustomer`, `askItems` or `askAmount`, or when `deny` or `applyCorrection` runs. `askPrice`, `newCustomer`, `askPhone` and `large` do **not** set it.
  - `commit()` writes `outcome: corrected ? 'corrected' : 'first_time'`.
  - Undo (on confirm) calls `voidEntry(id,'undo')` and `setEntryOutcome(id,'undone')`.
  - A resolved item with `priceStatus === 'unconfirmed'` goes to `askPrice`. The answer calls `confirmPrice(item.id, price)` instead of `addItem`.

- [ ] **Step 1: Write the failing tests** (use `setup()`, plus a pilot-mode variant where needed):

```js
test('first-time confirm records outcome and source', async () => {
  const { engine, store } = setup();
  await engine.handle('Lakshmi akka two kilo ponni rice one aavin milk udhaar', { source: 'earpiece' });
  const r = await engine.handle('sari');
  assert.equal(r.entry.outcome, 'first_time'); assert.equal(r.entry.source, 'earpiece');
  assert.equal(r.entry.transcript, 'Lakshmi akka two kilo ponni rice one aavin milk udhaar');
  assert.equal(r.entry.parser, 'rules');
});
test('voice correction before sari counts as corrected', async () => { /* 'no, milk two' then 'haan' → outcome 'corrected' */ });
test('disambiguation counts as corrected', async () => { /* 'Lakshmi one kilo sugar' → choose → 'first one' → 'sari' → 'corrected' */ });
test('new item price question does not count as corrected', async () => { /* kadalai paruppu flow → 'first_time' */ });
test('undo voids instead of deleting', async () => {
  const { engine, store, bal } = setup();
  await engine.handle('Ravi paid 500 cash'); await engine.handle('sari');
  await engine.handle('cancel last entry'); await engine.handle('sari');
  const e = store.state.entries.find((x) => x.type === 'payment');
  assert.ok(e.voidedAt); assert.equal(e.outcome, 'undone'); assert.equal(bal('c3'), 1240);
});
test('unconfirmed item asks price and confirms it in place', async () => {
  // pilot store + customer Lakshmi + item Sugar {price:null, priceStatus:'unconfirmed'}
  // 'Lakshmi two kilo sugar udhaar' → status 'pending', en matches /Price for Sugar/
  // '45' → readback en matches /₹90/; store.item(id).priceStatus === 'confirmed'; items.length unchanged
});
```

- [ ] **Step 2: Run `node --test tests/engine.test.js`.** Expected: the new tests FAIL.
- [ ] **Step 3: Implement the interfaces above in `engine.js`.**
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with `git commit -m "feat(engine): record source/outcome/transcript; void-based undo; unconfirmed prices"`.

### Task 4: Supabase schema, RLS and project

**Files:**
- Create: `supabase/migrations/001_pilot.sql`, `supabase/README.md` (how to apply, and a pointer to the project)

**Interfaces:**
- Produces tables (snake_case columns; the client maps camelCase ↔ snake_case in Task 6):
  - `shops(id uuid pk, code text unique not null, name text, lang text default 'ta', owner_name text, created_at timestamptz default now())`
  - `customers(id text pk, shop_id uuid not null references shops, name, honorific, phone, lang, updated_at bigint)`
  - `items(id text pk, shop_id, name, aliases jsonb, unit, price numeric null, price_status text, updated_at bigint)`
  - `entries(id text pk, shop_id, customer_id text, type text, items jsonb, amount numeric, method, ts bigint, source, outcome, transcript, confidence numeric, parser, device_id, recorded_by, voided_at bigint, void_reason, note, updated_at bigint)`
  - `events(id text pk, shop_id, type, source, ts bigint, device_id)`
  - `settings(shop_id uuid pk, data jsonb, updated_at bigint)`
  - `checkins(id uuid pk default gen_random_uuid(), shop_id, week_start date, notebook_count int, bolkhata_count int, disputes int, kind text check (kind in ('weekly','baseline')), notes text, staff_id uuid, created_at timestamptz default now())`
  - Index `(shop_id, updated_at)` on every synced table.
  - IDs are `text`, so old demo IDs and UUIDs both fit.
- RLS helper functions:
  - `auth_shop_id()`: `(auth.jwt() -> 'app_metadata' ->> 'shop_id')::uuid`
  - `is_staff()`: `(auth.jwt() -> 'app_metadata' ->> 'role') = 'staff'`
- Policies on every table:
  - shop users: `select/insert/update` where `shop_id = auth_shop_id()`
  - staff: all rows
  - no `delete` policy for shop users

- [ ] **Step 1: Write the migration as above.**
- [ ] **Step 2: Ask the user to confirm creating a Supabase project** ("bolkhata-pilot", free tier, region `ap-south-1`), then create it with the Supabase MCP tools: `list_organizations` → `create_project`. Apply the migration with `apply_migration`.
- [ ] **Step 3: Verify RLS.** Run `get_advisors` (security) and expect no "RLS disabled" findings. With `execute_sql`, impersonate a shop user:
```sql
set local role authenticated;
set local request.jwt.claims = '{"app_metadata":{"shop_id":"<shopA>"}}';
select count(*) from entries where shop_id = '<shopB>';
```
  Expected: `0`.
- [ ] **Step 4: Record the project URL and env var names** in `supabase/README.md` and `.env.example` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PIN_PEPPER`). No secrets go in the repo.
- [ ] **Step 5: Commit** with `git commit -m "feat(db): pilot schema with per-shop RLS and staff role"`.

### Task 5: Server split and shop PIN login

**Files:**
- Create: `server/http.js` (`send`, `readBody`, `serveStatic`, moved from `server.js`), `server/gemini.js` (`callGemini`, `sanitize`, `buildPrompt`, `LLM_ON`, moved), `server/supabase.js`, `server/auth.js`
- Modify: `server.js` (routing only), `Dockerfile` (add `COPY server ./server`)
- Test: `tests/auth.test.js`

**Interfaces:**
- `server/supabase.js`: `createSupabase({ url, anonKey, serviceKey, fetch = globalThis.fetch })` returns:
  - `passwordGrant(email, password)` → `{ access_token, refresh_token, expires_in, user }` (POST `/auth/v1/token?grant_type=password`)
  - `getUser(accessToken)` → user or null
  - `adminCreateUser({ email, password, app_metadata })` (POST `/auth/v1/admin/users` with the service key)
  - `rest(path, { method, body, token })`
- `server/auth.js`:
  - `shopEmail(code)` → `` `${code.toLowerCase()}@shops.bolkhata.app` ``
  - `shopPassword(code, pin, pepper)` → hex HMAC-SHA256(pepper, `${code.toLowerCase()}:${pin}`)
  - `createLimiter({ max = 5, windowMs = 15*60*1000, now = Date.now })` → `{ hit(key): boolean }`, which returns false when blocked
  - `createLoginHandler({ supabase, pepper, limiter })` → `async (body) => ({ status, json })`
- Route: `POST /api/login {code, pin}`
  - 200 with `{ access_token, refresh_token, expires_in, shop_id }`
  - 400 for a bad shape (code `^[A-Za-z0-9]{3,12}$`, PIN `^\d{4}$`)
  - 401 for a wrong PIN
  - 429 when rate-limited
  - 503 when Supabase env is missing (demo-only deployment)

- [ ] **Step 1: Write the failing tests** with a fake supabase:

```js
test('correct PIN returns tokens and shop_id', async () => { /* fake passwordGrant resolves user.app_metadata.shop_id='S1' → status 200, json.shop_id 'S1' */ });
test('password is HMAC of code:pin with pepper, never the raw pin', async () => { /* capture password passed to fake; !== '1234'; equals shopPassword('ANNAI','1234','pep') */ });
test('wrong PIN → 401', async () => {});
test('6th attempt in 15 min → 429 without calling supabase', async () => { /* count fake calls === 5 */ });
test('bad shape → 400', async () => { /* pin '12a4' */ });
```

- [ ] **Step 2: Run `node --test tests/auth.test.js`.** Expected: FAIL.
- [ ] **Step 3: Implement.** Move the existing code into `server/http.js` and `server/gemini.js` without changing behaviour, wire `/api/login`, and update the Dockerfile.
- [ ] **Step 4: Run `npm test` and `node server.js`.** `curl localhost:3000/api/health` should return `{"ok":true,...}`, and `curl -XPOST localhost:3000/api/login -d '{}'` should return 503 with no env set.
- [ ] **Step 5: Commit** with `git commit -m "feat(server): split modules; shop code + PIN login with pepper and rate limit"`.

### Task 6: Outbox and sync

**Files:**
- Create: `public/js/sync.js`
- Test: `tests/sync.test.js`

**Interfaces:**
- Consumes: Task 2 `onChange` and `applyRemote`; Task 4 table names and columns.
- Produces:
  - `createOutbox(backend)` → `{ push(change), peek(n): change[], drop(n), size }`, persisted as JSON through `backend.load/save` (localStorage key `bolkhata.outbox.<shopId>`; localStorage is enough at pilot volume).
  - `createSync({ store, remote, outbox, cursor: {load,save}, now })` → `{ pushOnce(): Promise<number>, pullOnce(): Promise<number>, syncNow(): Promise<{pushed,pulled}>, start({ intervalMs = 30000 }), stop() }`. It subscribes `store.onChange` → `outbox.push`.
  - `mergeRecord(table, local, remote)` → the winner: last write wins by `updatedAt`. **Except for entries:** every field comes from whichever side was created first (they're immutable), and `voidedAt` = the earliest non-null of the two.
  - `supabaseRemote({ url, anonKey, getToken, fetch })` → `{ upsert(table, rows), since(table, updatedAfter): rows }`. It maps camelCase ↔ snake_case and upserts with `Prefer: resolution=merge-duplicates`.

- [ ] **Step 1: Write the failing tests** with an in-memory fake remote:

```js
test('writes queue offline and push when remote is reachable', async () => { /* remote.fail=true → pushOnce rejects/returns 0, outbox.size 2; fail=false → pushed 2, size 0 */ });
test('pull applies remote rows without re-queuing them', async () => { /* remote has customer → pullOnce → store has it; outbox.size 0 */ });
test('merge keeps earliest voidedAt; entries never overwritten', () => {
  const a = { id: 'x', amount: 100, updatedAt: 1, voidedAt: null };
  const b = { id: 'x', amount: 999, updatedAt: 5, voidedAt: 3 };
  assert.deepEqual(mergeRecord('entries', a, b), { ...a, voidedAt: 3, updatedAt: 5 });
});
test('customers: last write wins by updatedAt', () => {});
test('cursor advances to max updatedAt pulled', async () => {});
```

- [ ] **Step 2: Run `node --test tests/sync.test.js`.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(sync): offline outbox and Supabase sync with append-only entry merge"`.

### Task 7: Offline app shell and keep-awake cron

**Files:**
- Create: `public/sw.js`, `.github/workflows/keepalive.yml`
- Modify: `public/js/app.js` (register the SW; ping `/api/health` on open), `public/manifest.webmanifest` (`start_url: "/"`, `display: "standalone"`)

**Interfaces:**
- `sw.js`: cache name `bolkhata-shell-v1`. It precaches `/`, `/index.html`, `/styles.css`, `/icon.svg`, `/manifest.webmanifest` and every `/js/*.js` module. Static assets are cache-first with a background refresh, `/api/*` is network-only, and the cache is versioned so old caches are deleted on `activate`.
- Cron: `schedule: '*/10 1-16 * * *'` (UTC ≈ 06:30–22:30 IST) runs `curl -fsS "$BOLKHATA_URL/api/health"`, with `BOLKHATA_URL` as a repository variable.

- [ ] **Step 1: Implement both.**
- [ ] **Step 2: Verify** with `node server.js`. In desktop Chrome, open DevTools → Application: the SW should be "activated". Then Network → Offline → reload, and the app should still load and accept a typed command.
- [ ] **Step 3: Commit** with `git commit -m "feat: offline app shell and keep-awake health ping"`, and remind the user to set the repo variable `BOLKHATA_URL` on GitHub.

## Day 2

### Task 8: Pilot boot, sign-in screen and sync wiring

**Files:**
- Create: `public/js/session.js`
- Modify: `public/js/app.js`, `public/styles.css`, `server.js` (add `GET /api/config` → `{ supabaseUrl, supabaseAnonKey }` or `{}`)
- Test: `tests/session.test.js`

**Interfaces:**
- Consumes: Task 5 `/api/login`, Task 6 `createSync`, `supabaseRemote`.
- Produces:
  - `session.js`: `loadSession(storage)`, `login(code, pin, { fetch })` → `Session = { accessToken, refreshToken, expiresAt, shopId }`, `refreshIfNeeded(session, { supabaseUrl, anonKey, fetch, now })` (refreshes when less than 5 min is left, POSTing `/auth/v1/token?grant_type=refresh_token`), and `logout(storage)`. The session is stored under the localStorage key `bolkhata.session`.
  - Boot in `app.js`:
    - **No session:** demo mode, exactly as today, plus a "Shop sign-in" card in Settings.
    - **Session:** `createStore({ mode: 'pilot', shopId, deviceId, backend: localBackend('bolkhata.pilot.' + shopId) })`, then `createSync(...).start()`, and record an `app_open` event once per load.
  - A `deviceId` UUID is stored under `bolkhata.device`.
  - Every `engine.handle` call that starts a new command (engine mode was `idle`) records `addEvent({ type: 'command', source })`. Task 14 uses these for daily use and per-source counts.
  - The topbar badge shows the sync state: `synced` / `n waiting` / `offline`.

- [ ] **Step 1: Write the failing tests:** `refreshIfNeeded` refreshes at 4 min left but not at 10 min; `login` maps the 401 response to the error `'wrong-pin'` and the 429 response to `'locked'`.
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Manual check:**
  1. Create a test shop with SQL (an auth user made through `adminCreateUser` from a node REPL).
  2. Sign in on desktop Chrome and add a credit entry.
  3. Go offline and add another entry. The badge should show `1 waiting`.
  4. Go online. The badge should show `synced`, and `select count(*) from entries` should return 2.
- [ ] **Step 6: Commit** with `git commit -m "feat(app): pilot sign-in, per-shop store and background sync"`.

### Task 9: Gemini audio parsing when confidence is low

**Files:**
- Create: `public/js/clip.js`
- Modify: `server/gemini.js` (add `callGeminiAudio`), `server.js` (route `POST /api/transcribe-parse`), `public/js/app.js`
- Test: `tests/gemini-audio.test.js`

**Interfaces:**
- Consumes: Task 1 check 4 (concurrent or retry mode), Task 3 `handle(text, { parsed })`.
- Produces:
  - `callGeminiAudio({ audioBase64, mimeType, customers, items, lang, fetch })` → the same shape as `sanitize()` plus `transcript: string` and `source: 'gemini-audio'`. It sends an `inline_data` part plus the existing prompt, asking for a JSON `transcript` in Latin script. The body limit is 1.5 MB, and the 6000 ms timeout still applies.
  - Route: 200 with the parse, 503 with no key, 413 when too large, 502 on a Gemini failure.
  - `clip.js`: `createClipRecorder({ getUserMedia, MediaRecorder })` → `{ start(): Promise<void>, stop(): Promise<Blob|null>, active }`. It prefers `audio/webm;codecs=opus`.
- App rule: after a final transcript, if `engine.mode === 'idle'`, `parseRules(text).confidence < 0.7`, a key is on, and a clip exists, POST the clip and call `engine.handle(result.transcript, { source, parsed: result })`. Otherwise use the current path.
  - **Concurrent mode** (spike check 4 passed): the clip records alongside recognition.
  - **Retry mode** (check 4 failed): reply "Sorry, say again?" and record the next press as a clip only.

- [ ] **Step 1: Write the failing tests** with a fake fetch:
  - the request body has `inline_data.mime_type === 'audio/webm'`
  - the response JSON with `transcript` maps to `source: 'gemini-audio'`
  - an `amount` the model invents for credit items is still passed through `sanitize` (the engine ignores it for item lines)
  - an abort after 6000 ms throws
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Manual check** with `GEMINI_API_KEY` set. On the phone (via the flags trick), mumble a credit command. The network tab should show `/api/transcribe-parse`, and the readback should be correct.
- [ ] **Step 6: Commit** with `git commit -m "feat(speech): Gemini audio parse fallback for low-confidence commands"`.

### Task 10: Earpiece trigger and big on-screen button

**Files:**
- Create: `public/js/earpiece.js`
- Modify: `public/js/app.js`, `public/styles.css`, `public/js/replies.js` (an `earpieceArmed` string in en/ta/hi)
- Test: `tests/earpiece.test.js`

**Interfaces:**
- Produces: `createEarpieceTrigger({ mediaSession, makeAudio, onPress, debounceMs = 600, now })` → `{ arm(): Promise<void>, disarm(), armed }`.
  - `arm()` must run from a user tap: it plays the looping silent audio, then registers `play`, `pause`, `nexttrack` and `previoustrack` handlers, which all call `onPress()`.
  - Presses within `debounceMs` are ignored.
- App behaviour:
  - Home gets a "Start shop day 🎧" button that arms the earpiece.
  - An earpiece press while the mic is idle starts recognition with source `earpiece`. A press while it is listening stops it.
  - The mic button becomes a full-width **tap-to-toggle** target (held presses still work), with source `typed` for typing and `chip` for chips.

- [ ] **Step 1: Write the failing tests** with a fake `mediaSession` (records handlers) and a fake audio (`play()` resolves):
  - `arm` registers 4 handlers and calls `play`
  - two presses 100 ms apart call `onPress` once
  - presses 700 ms apart call it twice
  - `disarm` sets the handlers to `null`
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Phone check** with the BT earpiece: press → beep → speak → readback → "sari" in the reply window → saved. Repeat with the screen dimmed.
- [ ] **Step 6: Commit** with `git commit -m "feat(speech): Bluetooth earpiece trigger and tap-to-talk button"`.

### Task 11: Wispr Flow dictation detection

**Files:**
- Create: `public/js/dictation.js`
- Modify: `public/js/app.js` (command box wiring; `type="text"`, `inputmode="text"`, `autocomplete="off"`)
- Test: `tests/dictation.test.js`

**Interfaces:**
- Consumes: Task 1 check 7 (event pattern), Task 3 `handle(text, { source })`.
- Produces: `createDictationWatcher({ input, onSubmit, quietMs = 700, keyWindowMs = 80, now, setTimer, clearTimer, pollMs = 0 })` → `{ dispose() }`.
  - Typing is `keydown` within `keyWindowMs` before an `input` event. The Android soft keyboard sends `keyCode 229`, which still counts as typing.
  - Dictation is an `input` event with no recent keydown.
  - After `quietMs` with no further input, it calls `onSubmit(input.value.trim(), 'wispr')` once and clears `input.value`.
  - Typed text submits only on Enter, with source `'typed'`.
  - If `pollMs > 0` (spike showed no input event), it polls `input.value` and treats any change that had no keydown as dictation.

- [ ] **Step 1: Write the failing tests** with a fake input (an EventTarget-like object with `value`) and `mock.timers`:

```js
test('dictated text in bursts submits once with final value', () => {
  // input events at t=0 ('Lakshmi'), t=300 ('Lakshmi akka two kilo rice') no keydowns; advance 700 → onSubmit called once with full text, source 'wispr'; input.value === ''
});
test('typed text does not auto-submit', () => { /* keydown(229) then input, advance 2000 → not called; Enter → called with 'typed' */ });
test('dictation while mic reply window open still submits', () => {}); // watcher is independent of mic state
test('poll mode detects value change without events', () => {});
```

- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Phone check** with Wispr Flow (Tamil selected): dictate demo command 1. It should auto-submit, then "sari" by voice in the reply window saves it, and the entry has `source: 'wispr'`.
- [ ] **Step 6: Commit** with `git commit -m "feat(input): auto-submit Wispr Flow dictation with source tagging"`.

## Day 3

### Task 12: Voice-note bills and the reminder queue

**Files:**
- Create: `server/tts.js`
- Modify: `server.js` (`POST /api/tts`), `public/js/whatsapp.js`, `public/js/app.js`
- Test: `tests/tts.test.js`, `tests/whatsapp.test.js`

**Interfaces:**
- `server/tts.js`:
  - `pcmToWav(pcm: Buffer, sampleRate = 24000)` → a WAV Buffer (44-byte header, mono, 16-bit).
  - `callGeminiTts({ text, lang, fetch })` → WAV Buffer. Model from `GEMINI_TTS_MODEL`, default `gemini-2.5-flash-preview-tts`; check the current model name in the Gemini docs at implementation time. It reads `inlineData` base64 L16 PCM.
  - Route: input text is at most 600 characters. 200 `audio/wav`, 503 with no key, 502 on failure.
- `whatsapp.js`:
  - `buildBillSpeech(store, customer)` → a short spoken bill in the customer's language: greeting, shop, last up to 5 non-voided entries with totals, then the total due.
  - `dueCustomers(store, { min = 1 })` → `[{ customer, balance, hasPhone }]`, sorted by balance descending.
  - `buildBill` skips voided entries and never prints an item line whose amount isn't a finite number.
- App: Customers tab → "Send reminders" opens a queue that goes one customer at a time:
  - "Send bill" opens the wa.me link and records a `reminder_text` event.
  - "+ Voice note" fetches `/api/tts`, calls `navigator.share({ files: [bill.wav] })` and records a `reminder_voice` event.
  - "Next" moves on. A customer with no phone shows "Add number" instead. Nothing is sent automatically.

- [ ] **Step 1: Write the failing tests:**
  - `pcmToWav` header: `RIFF` and `WAVE` markers, data length = PCM length, byte rate 48000
  - `buildBill` excludes a voided entry and contains no `NaN`
  - `dueCustomers` skips zero balances and flags `hasPhone: false`
  - `buildBillSpeech` in `ta` contains `மொத்த பாக்கி`
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Phone check:** the reminder queue sends the text bill to your own number, and the voice note shares to WhatsApp and plays.
- [ ] **Step 6: Commit** with `git commit -m "feat(reminders): one-tap text bill queue and optional TTS voice note"`.

### Task 13: Onboarding (contacts, starter items, opening balances by voice)

**Files:**
- Create: `public/js/onboarding.js`, `public/js/dates.js`, `public/data/starter-items.json`
- Modify: `public/js/parser.js` (`opening` intent), `public/js/engine.js` (`opening` flow), `public/js/replies.js`, `public/js/app.js` (first-run onboarding screen in pilot mode), `server/gemini.js` (add `'opening'` to `INTENTS`)
- Test: `tests/onboarding.test.js`, `tests/dates.test.js`, `tests/engine.test.js` (append)

**Interfaces:**
- `importContacts(store, contacts)`: `contacts` is the Contact Picker output `[{ name: [str], tel: [str] }]`. It keeps the last 10 digits, dedupes by phone against existing customers, defaults `lang` to `'ta'`, and splits off a trailing honorific when it is in `HONORIFICS`. Returns `{ added, skipped }`.
- `loadStarterItems(store, list)` adds each `{name, aliases, unit}` with `price: null, priceStatus: 'unconfirmed'`, skipping names that already exist. `starter-items.json` has about 150 common Tamil Nadu kirana items with Tamil, Hindi and brand aliases, and **no prices**. Reuse the 15 seed items' aliases.
- `parseSpokenDate(text, now)` → ms timestamp or `null`. It supports:
  - `12 November`, `November 12`, `12/11`
  - `<n> days|weeks|months ago|back`
  - Tamil `<n> naal|vaaram|maasam munnaadi|munnadi`
  - Hindi `<n> din|hafte|mahine pehle`
  - Future dates resolve to the previous year.
- Parser: "`<customer>` old balance|pazhaya baaki|purana baki `<amount>`" → `{ intent: 'opening', customer, amount }`.
- Engine `opening` flow:
  - resolve the customer (or `askCustomer`) → reply `askOpeningDate` → `parseSpokenDate` (re-ask once, then default to today with a warning in the reply) → readback `openingReadback` → confirm
  - writes `type: 'opening'`, `ts` = the parsed date, `outcome` as usual
  - large-amount double confirm applies

- [ ] **Step 1: Write the failing tests:**
  - `parseSpokenDate('12 November', Dec 7 2026)` → 2026-11-12. `'3 maasam munnaadi'` → about 2026-09-07. `'20 din pehle'` → 2026-11-17. `'25 December'` → 2025-12-25.
  - `importContacts` dedupes and splits "Selvi Akka".
  - Starter items all have `price === null`.
  - Engine: `'Lakshmi akka old balance 1700'` → asks the date → `'12 November'` → readback → `'sari'` → an opening entry with that ts, and the balance increases by 1700.
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(onboarding): contacts import, unpriced starter list, spoken opening balances"`.

### Task 14: Pilot metrics module

**Files:**
- Create: `public/js/metrics.js`
- Test: `tests/metrics.test.js`

**Interfaces:**
- `computeMetrics({ entries, events, checkins = [], now })` → an object with:
  - `entries`: non-voided commands, excluding `opening`
  - `firstTimeRate`: `first_time` ÷ (`first_time` + `corrected` + `undone`)
  - `bySource`: `{ earpiece|wispr|typed|chip: { count, firstTimeRate } }`
  - `activeDays`: the set of IST dates with a `command` event or an entry
  - `dailyActiveLast7`
  - `overdue30`: `{ amount, customers }`. Computed by **FIFO**: each customer's payments pay off their oldest debits (opening and credit) first, and any debit still unpaid with `ts` older than `now - 30 days` counts.
  - `recordedRate`: from the latest weekly check-in, `bolkhata_count ÷ notebook_count`
  - `disputes`: `{ baseline, latestWeek }`

  Voided entries are ignored everywhere.

- [ ] **Step 1: Write the failing tests:**
  - The FIFO case: an opening of 1000 at day −40, a credit of 500 at day −10, and a payment of 600 gives `overdue30.amount === 400`.
  - `firstTimeRate` with 3 first_time, 1 corrected and 1 voided is `0.75`.
  - `bySource` splits correctly.
  - The IST date boundary: an entry at 23:30 IST counts on that IST day.
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(metrics): pilot metrics incl. per-source accuracy and FIFO overdue"`.

### Task 15: Admin server endpoint and route

**Files:**
- Create: `server/admin.js`
- Modify: `server.js` (`POST /api/admin/shops`; `/admin` serves `public/admin.html`)
- Test: `tests/admin.test.js`

**Interfaces:**
- `createAdminHandler({ supabase, pepper })` → `async (token, body) => ({ status, json })`.
  - It checks `getUser(token).app_metadata.role === 'staff'`, else returns 403.
  - It validates `{ code, pin, name, ownerName, lang }`.
  - It inserts a `shops` row through `rest` with the service key, then calls `adminCreateUser({ email: shopEmail(code), password: shopPassword(code, pin, pepper), app_metadata: { shop_id, role: 'shop' } })`.
  - It returns 201 `{ shop_id, code }` and 409 if the code exists.
- Staff accounts are created once by hand (Supabase dashboard → user with `app_metadata.role = 'staff'`). Document this in `supabase/README.md`.

- [ ] **Step 1: Write the failing tests:** a non-staff token → 403, a duplicate code → 409, success → 201 with the auth user created using the hashed password, and a bad PIN → 400.
- [ ] **Step 2: Run the tests.** Expected: FAIL. **Step 3: Implement. Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit** with `git commit -m "feat(admin): staff-only shop creation endpoint"`.

### Task 16: Admin page

**Files:**
- Create: `public/admin.html`, `public/js/admin.js` (plain JS, reuses `styles.css`, `metrics.js`, `sync.js`'s `supabaseRemote`)

**Interfaces:**
- Consumes: Task 14 `computeMetrics`, Task 15 `/api/admin/shops`, Task 6 `supabaseRemote`, and Supabase password sign-in for staff.
- Screens:
  1. **Staff sign-in:** email and password against Supabase `/auth/v1/token?grant_type=password` with the anon key.
  2. **Shops list:** each shop's code, name, entries in the last 7 days, first-time rate and overdue over 30 days.
  3. **Create shop.**
  4. **Shop detail**, with five tabs:
     - (a) Customers: CSV paste `name,honorific,phone,lang,opening,oldest_date (DD/MM/YYYY)`, which creates customers plus opening entries with `source: 'typed'` and `outcome: 'first_time'`
     - (b) Prices: unconfirmed items with an inline price field that sets the price and `priceStatus: 'confirmed'`
     - (c) Check-ins: the baseline form and the weekly form
     - (d) Metrics: the `computeMetrics` output, including the `bySource` table
     - (e) Wispr dictionary list: customer display names, then item names and brand aliases, one per line, with a copy button
  5. **CSV export** of metrics for all shops.

- [ ] **Step 1: Implement.**
- [ ] **Step 2: Manual check** against the Supabase project:
  1. Create shop `TEST1` with PIN `4321`.
  2. Paste 3 customer rows, one with opening 1700 dated `12/11/2026`.
  3. Confirm a starter price.
  4. Sign in on the phone as `TEST1` and record an entry. It should appear in the admin metrics after a refresh.
  5. Copy the dictionary list.
- [ ] **Step 3: Commit** with `git commit -m "feat(admin): staff admin page for onboarding, check-ins and metrics"`.

## Day 4

### Task 17: Field test and fixes

**Files:** whatever the field test turns up. Each fix gets a test where it can be expressed as one.

- [ ] **Step 1: Write `docs/superpowers/spikes/2026-12-10-field-test.md`** with this checklist, which the user runs on the phone with the earpiece in a noisy setting (TV or market audio playing):
  - the 7 README demo commands with the earpiece
  - the same 7 with Wispr Flow
  - 10 offline entries, then reconnect
  - the reminder queue for 3 customers
  - a fresh shop onboarding, timed against the 30-minute target
  - Tamil readback on every reply, with any awkward phrasing noted
- [ ] **Step 2: For each failure:** write a failing test, fix it, run `npm test`, and commit as `fix: <issue>`.
- [ ] **Step 3: Tamil polish.** Update `replies.js` `ta` strings the user flags, and keep the tests that assert English text unchanged.

### Task 18: Deploy, docs and handbook

**Files:**
- Modify: `README.md`, `CLAUDE.md` (the Architecture section now describes the pilot), `.env.example`, `docker-compose.yml` (new env vars)
- Create: `docs/pilot-handbook.md`

- [ ] **Step 1: Write `docs/pilot-handbook.md`:**
  - shop setup checklist (Android 13+ / Chrome, install to the home screen, pair the earpiece, sign in, contacts, starter prices, opening balances, optional Wispr Flow: install, choose Tamil, add the dictionary list)
  - daily use (tap "Start shop day")
  - the definition of each of the 5 pilot targets, mapped to the `computeMetrics` fields and the check-in forms
  - known limits (Wispr Flow is single-language, voice notes arrive as audio files, the first request of the morning can be slow)
  - the "ask pilot shops who records udhaar" question
- [ ] **Step 2: Update README, CLAUDE.md, `.env.example` and docker-compose.**
- [ ] **Step 3: Ask the user to confirm**, then set the Render env vars (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `PIN_PEPPER`, `GEMINI_API_KEY`) through the Render MCP `update_environment_variables`, and trigger a deploy. Verify that `curl https://<render-url>/api/health` returns `ok` and `/api/config` returns the Supabase URL.
- [ ] **Step 4: Run `npm test`** (all pass), then commit with `git commit -m "docs: pilot handbook, README and CLAUDE.md for pilot architecture"`.
