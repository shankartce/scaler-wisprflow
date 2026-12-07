# CLAUDE.md

BolKhata: a voice-first udhaar (credit) ledger PWA for kirana shops. The owner speaks mixed
Tamil / Hindi / English, the app reads the entry back, and saves only after a spoken confirmation.
See README.md for the demo script and the edge cases it handles.

**Current direction:** turning the demo into a pilot-ready product for 50 Tamil Nadu shops (an installable web app plus
Supabase sync, shop code + PIN sign-in, earpiece and Wispr Flow voice modes, an admin page, pilot metrics). The approved design is
`docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md`. Read it before changing architecture. Parts of the
"Architecture" section below describe the demo as it is today and will change as the pilot work lands. Update this file when they do.

## Commands
- Run: `node server.js` (Node 18+) → http://localhost:3000, or `docker compose up --build`
- Test all: `npm test` (`node --test tests/*.test.js`)
- Run one test: `node --test --test-name-pattern="correction" tests/engine.test.js`
- No build step, bundler, linter or npm dependencies. Keep it that way: the server uses only
  Node's standard library so `docker compose up` cannot fail on npm.

## Architecture
- `server.js`: static file server plus `/api/health` and `/api/parse` (a Gemini proxy that keeps the
  key server-side). It returns 503 when `GEMINI_API_KEY` is unset, and the LLM call times out after 6 s.
- `public/js/`: native ES modules loaded directly by the browser (`"type": "module"`), with no transpiling.
  - `app.js`: UI screens and wiring. `parse()` runs the rule parser, tries `/api/parse`, and keeps
    whichever result is more confident (rules win ties).
  - `engine.js`: the dialogue state machine (`createEngine({ store, parse })` → `engine.handle(text)`
    returns `{ status: 'saved'|'pending'|'info'|'error', text, en, lang, mode, ... }`). **All money
    maths lives here.**
  - `parser.js` (rule parser), `numbers.js` (spoken numbers and units in 3 languages), `match.js`
    (phonetic and Levenshtein fuzzy matching, with thresholds `CUSTOMER_THRESHOLD`/`ITEM_THRESHOLD`),
    `translit.js` (Tamil/Devanagari → Latin), `replies.js` (reply strings in en/ta/hi),
    `whatsapp.js` (bill text plus a wa.me link), `speech.js` (Web Speech API push-to-talk and TTS).
  - `data.js`: `createStore({ backend })`. It uses localStorage in the browser and falls back to memory,
    and seeds 5 demo customers and 15 items when it starts empty.
- `docs/`: pitch deck (`deck.html` and its PDF). Not part of the app.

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

## Env
Optional: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`), `PORT` (default 3000).
Pilot work adds `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only, never sent to
the browser), `PIN_PEPPER` and a TTS key. The app must still start with none of them set (demo mode).
See `.env.example`. Never commit `.env`.

## Docs
- Designs: `docs/superpowers/specs/`. Implementation plans: `docs/superpowers/plans/`.
