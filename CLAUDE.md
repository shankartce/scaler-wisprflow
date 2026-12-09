# CLAUDE.md

BolKhata: a voice-first udhaar (credit) ledger PWA for kirana shops. The owner speaks mixed
Tamil / Hindi / English, the app reads the entry back, and saves only after a spoken confirmation.
See README.md for the demo script and the edge cases it handles, and docs/pilot-handbook.md for the pilot.

**Current direction:** turning the demo into a pilot-ready product for 50 Tamil Nadu shops (an installable web app plus
Supabase sync, shop code + PIN sign-in, earpiece and Wispr Flow voice modes, an admin page, pilot metrics). The approved design is
`docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md`. Read it before changing architecture.
**Next:** the architecture evolution (a modular monolith with ports and adapters, IndexedDB storage, an AI gateway with
command traces and a Python evaluation pipeline, then AI features), in phases alongside the pilot:
`docs/superpowers/specs/2026-12-08-architecture-evolution-design.md`. Phases 0-2 must not change any reply or balance.
Two modes: **demo** (no sign-in: seeded data in localStorage) and **pilot** (shop session: empty per-shop store synced to Supabase).

## Commands
- Run: `node server.js` (Node 18+) → http://localhost:3000, or `docker compose up --build`
- Test all: `npm test` (`node --test tests/*.test.js`). Type check: `npm run typecheck` (`tsc --noEmit` over the
  JSDoc-typed modules listed in `tsconfig.json`; add every new module there). CI (`.github/workflows/ci.yml`) runs both.
- Browser smoke (dev only, needs local Chrome; `CHROME_PATH` to override): `npm run smoke -- [dir] [port] [out.json]
  [shot.png] [--width 412 --height 915]` drives the README script and every screen in headless Chrome. Run it on two
  checkouts and diff the JSON to prove a UI change kept every reply and balance.
- Run one test: `node --test --test-name-pattern="correction" tests/engine.test.js`
- No build step, bundler or runtime npm dependencies. Keep it that way: the server uses only
  Node's standard library so `docker compose up` cannot fail on npm. Dev-only tools are allowed (from the
  architecture evolution's Phase 0: `typescript` for `tsc --noEmit --checkJs` over JSDoc types). Python is allowed
  only in `eval/` (offline evaluation), never in the request path.

## Architecture
- `server.js`: routing only (zero npm deps). Static files plus:
  - `/api/health`, `/api/parse` (Gemini text parse), `/api/transcribe-parse` (Gemini audio → transcript + parse, 1.5 MB cap)
  - `/api/tts` (voice-note WAV, rate-limited per IP), `/api/config` (Supabase URL + anon key, or `{}`)
  - `/api/login` (shop code + PIN → Supabase session), `/api/admin/shops` (staff only), and `/admin` → `public/admin.html`

  Every response gets an `x-request-id` header and one JSON access-log line; an oversized body gets 413 on every
  route; `/api/health` also reports `version`, `uptimeS`, `supabase` and `signIn`.
  Each returns 503 when its env vars are unset. LLM calls time out after 6 s. `/api/parse` and `/api/transcribe-parse`
  share a per-IP limit (`LLM_RATE_LIMIT` per 15 min, default 600); a 429 makes the phone fall back to the rules.
- `server/`: `http.js` (send, readBody, serveStatic, withRequestLog), `limiter.js` (fixed-window rate limiter that
  prunes expired keys), `gemini.js` (prompt, sanitize, text and audio calls), `tts.js`
  (Gemini TTS, `pcmToWav`), `supabase.js` (GoTrue + PostgREST over fetch), `auth.js` (PIN → HMAC password with
  `PIN_PEPPER`, login rate limit), `admin.js` (create shop + auth user, with a compensating delete).
- `supabase/migrations/001_pilot.sql`: tables (shops, customers, items, entries, events, settings, checkins) with RLS by
  `shop_id` from the JWT `app_metadata`; staff (`app_metadata.role = 'staff'`) see all shops; no delete policies.
- `public/js/`: native ES modules loaded directly by the browser (`"type": "module"`), with no transpiling.
  - `app.js`: the composition root. It builds the store, sync, API adapter, parser, engine and command runner, owns
    the voice controls (mic, earpiece, Wispr Flow, read-back) and routes between screens. The layers (ADR 008):
    - `core/policy.js`: `MIN_CONFIDENCE`, `LARGE_AMOUNT` (re-exported by `engine.js`) and `pickParse`, which keeps
      the more confident of the rules and Gemini parses. Note: an exact tie at or above 0.7 currently goes to
      Gemini, although this file used to say "rules win ties".
    - `core/insights.js`: read-only numbers for the screens: `todayTotals` (credit, collected, due since local
      midnight), `chaseList` (balance > 0 and no payment for `CHASE_DAYS` = 14 days, or never paid and the first
      entry that old; highest first, top 3), `lastPaymentTs`, `daysSince`, `withRunningBalance`, `recentCustomers`.
    - `core/search.js`: `searchCustomers` by name, phone digits or a misheard spelling (the voice matcher);
      never builds a RegExp from what was typed.
    - `adapters/api.js`: every call to the server (`config`, `health`, `parse`, `transcribe`, `tts`) behind an
      injected `fetch`. Voice-pipeline calls resolve to null on any failure. `catalogueFor(state)` is what the LLM sees.
    - `app/parse.js` (`createHybridParser`) and `app/record-command.js` (`createCommandRunner`: the serial queue,
      recogniser alternatives and pilot command events): use cases with no DOM.
    - `ui/dom.js` (`$`, `esc`, `fmtTime`, `langLabel`), `ui/views/{reply,home}.js` (pure views) and
      `ui/screens/{customers,prices,settings}.js`.
    - **To add a screen:** create `ui/screens/<name>.js` exporting `<name>View(vm) → html` (pure, every user value
      through `esc`) and `bind<Name>(root, deps)` (listeners only; state and navigation arrive as `deps`). Add a view
      test, and add the module to `SHELL` in `sw.js` and to `tsconfig.json`.
  - `engine.js`: the dialogue state machine (`createEngine({ store, parse })` → `engine.handle(text)`
    returns `{ status: 'saved'|'pending'|'info'|'error', text, en, lang, mode, ... }`). **All money
    maths lives here.**
  - `parser.js` (rule parser), `numbers.js` (spoken numbers and units in 3 languages), `match.js`
    (phonetic and Levenshtein fuzzy matching, with thresholds `CUSTOMER_THRESHOLD`/`ITEM_THRESHOLD`),
    `translit.js` (Tamil/Devanagari → Latin), `replies.js` (reply strings in en/ta/hi),
    `whatsapp.js` (bill text plus a wa.me link), `speech.js` (Web Speech API push-to-talk and TTS).
  - `data.js`: `createStore({ backend, mode, shopId, deviceId })`. Demo mode seeds 5 customers and 15 items; pilot mode
    starts empty. Entries are append-only (`voidEntry`), and every write fires `onChange` for the sync outbox.
    Lookups (`get`, `customer`, `item`) and balances are indexed, so change state only through the store's methods.
    A failed save is never swallowed (`persist`, `onPersist`, `retrySave`; the app shows a banner). Unreadable stored
    data is backed up and marked `recovered`, and sync then does a full pull. Only the newest `EVENTS_KEPT` (500)
    events stay on the phone; the outbox still pushes every one.
    Phone-only settings (`DEVICE_SETTINGS`: language, voice, mic, clip mode) are saved locally and never synced.
  - `sync.js`: outbox (sequence-numbered; refused rows set aside), `mergeRecord` (LWW; entries keep the earliest void),
    `createSync`, `supabaseRemote` (pulls by the server-set `synced_at`, never the device clock).
  - `serial.js`: one-at-a-time command queue (every voice/typed command goes through it).
  - `session.js` (shop session + refresh), `earpiece.js` (Media Session trigger), `dictation.js` (Wispr Flow
    auto-submit; the app puts text in the box only through `setText`, or its poller submits it as dictation), `clip.js` (audio clip for the Gemini fallback), `dates.js` (spoken dates, IST), `onboarding.js`
    (contacts import, starter items from `public/data/starter-items.json`), `metrics.js` (pilot metrics),
    `admin.js` + `admin-data.js` (staff admin page).
  - `public/sw.js`: offline app shell (cache-first). Bump `CACHE` and add new modules to `SHELL` when adding files.
- `docs/`: pitch deck (`deck.html` and its PDF), `pilot-handbook.md` (field staff guide and metric definitions),
  `superpowers/` (design, plan, spike and field-test notes). Not part of the app.

## Invariants (don't break)
- Nothing is written to the ledger until the owner confirms ("sari" / "haan" / "ok").
- The LLM never does price maths. It only returns `{intent, customer, items:[{name,qty,unit}], amount,
  confidence}`. Totals come from the shop's price list in `engine.js`.
- The rule parser must keep working with no key and no network. Gemini is optional and every failure
  falls back to the rules silently.
- Entries above `LARGE_AMOUNT` (₹3000) need a second confirmation. Confidence below `MIN_CONFIDENCE`
  (0.7) gets "say again".
- The mic is never always-listening: it is push-to-talk plus one optional 6 s reply window.
- Any user-facing reply needs en, ta and hi variants in `replies.js`.

Pilot invariants (from the design; apply to all new code):
- Entries are append-only: cancel or undo sets `voidedAt`, never deletes. Balances ignore voided entries.
- IDs are UUIDs, not sequential (several devices and the admin page write to one shop).
- Offline never blocks an entry: write locally first, then sync through the outbox.
- Reminders are never sent without the owner's tap: wa.me and Web Share only, no automatic WhatsApp API sending.
- The command box stays a plain `type="text"` field (Wispr Flow won't appear in numeric or phone fields).
- Every entry records `source` (`earpiece` | `wispr` | `typed` | `chip`) and `outcome`
  (`first_time` | `corrected` | `undone` | `voided`). Any change before confirmation counts as `corrected`.
- Starter items carry no price (`priceStatus: 'unconfirmed'`) until the owner or staff confirms one.
- The public demo (demo mode, seeded data) must keep working. Pilot shops start empty.

## Testing
- Tests import the browser modules straight from `public/js/` and use an in-memory backend:
  `createStore({ backend: { load: () => null, save: () => {} } })`. They assert exact reply text
  and final balances against the seed data (for example, Lakshmi akka `c1` starts at ₹1718), so
  changing the seed prices or customers breaks the tests.
- Add a test in `tests/engine.test.js` for any new voice flow, and check the final balance.
- Browser-only modules take their dependencies as parameters (fake `fetch`, `mediaSession`, input, timers) so they
  run under `node --test`; follow that pattern for new ones.
- Windows checkout uses CRLF: scripted edits must normalise `\r\n` before matching.

## Env
Optional: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`), `GEMINI_TTS_MODEL` (default
`gemini-3.8-flash-lite-tts`), `GEMINI_TTS_VOICE` (default `Kore`), `LLM_RATE_LIMIT` (default 600), `PORT` (default 3000).
Pilot: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only, never sent to the browser) and
`PIN_PEPPER` (never change it mid-pilot: every shop's password depends on it). The app must still start with none of
them set (demo mode).
See `.env.example`. Never commit `.env`.

## Docs
- Designs: `docs/superpowers/specs/`. Implementation plans: `docs/superpowers/plans/`.
