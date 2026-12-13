# CLAUDE.md

Munshi (formerly BolKhata; renamed 2026-12-10 because another product uses that name): a voice-first udhaar (credit)
ledger PWA for kirana shops, positioned as the voice accountant at the counter. The owner speaks mixed
Tamil / Hindi / English, the app reads the entry back, and saves only after a spoken confirmation.
See README.md for the demo script and the edge cases it handles, and docs/pilot-handbook.md for the pilot.

**Current direction:** turning the demo into a pilot-ready product for 50 Tamil Nadu shops (an installable web app plus
Supabase sync, shop code + PIN sign-in, earpiece and Wispr Flow voice modes, an admin page, pilot metrics). The approved design is
`docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md`. Read it before changing architecture.
**Next:** the architecture evolution (a modular monolith with ports and adapters, IndexedDB storage, an AI gateway with
command traces and a Python evaluation pipeline, then AI features), in phases alongside the pilot:
`docs/superpowers/specs/2026-12-08-architecture-evolution-design.md`. Phases 0-2 must not change any reply or balance.
Two modes: **demo** (no sign-in: seeded data in localStorage) and **pilot** (shop session: empty per-shop store synced to Supabase).
**URLs:** the landing page (story, install button, pilot sign-up, en/ta/hi) is at `/`; the ledger app is at `/app`
(`docs/superpowers/specs/2026-12-09-premium-install-design.md`; hosting stays on Render free, ADR 009).

## Commands
- Run: `node server.js` (Node 18+) → http://localhost:3000, or `docker compose up --build`
- Test all: `npm test` (`node --test tests/*.test.js`). Type check: `npm run typecheck` (`tsc --noEmit` over the
  JSDoc-typed modules listed in `tsconfig.json`; add every new module there). CI (`.github/workflows/ci.yml`) runs both,
  plus `npm run eval -- --check`.
- Parser eval: `npm run eval` (`node eval/run.mjs`; `--failures` lists misses, `--write-baseline` after an intended
  improvement, `--llm http://localhost:3000` also scores Gemini). Golden rows are `eval/golden/<slice>.jsonl`
  (`{utterance, lang, mode?, expected:{intent, customer: seed id | "ambiguous" | "new:<name>", items:[[itemId, qty in the
  item's unit]], amount}}`); only fields in `expected` are scored. Never tune the parser on `holdout.jsonl`: it is the
  honest number. Add a row for every phrasing fixed (Settings → Not understood → Copy gives drafts).
- Browser smoke (dev only, needs local Chrome; `CHROME_PATH` to override): `npm run smoke -- [dir] [port] [out.json]
  [shot.png] [--width 412 --height 915]` drives the README script and every screen in headless Chrome. Run it on two
  checkouts and diff the JSON to prove a UI change kept every reply and balance. It also drives the landing page
  (en/ta at 360 px, the sign-up form, the first-visit budget of 250 KB per language, the installed-copy redirect),
  offline reloads of `/app` and `/`, Chrome's installability check, the laptop layout at 1440×900 and 1280×720, and
  "Yes / Sari" on one line at 360 px. Running as root (Linux containers) needs a `CHROME_PATH` wrapper that adds
  `--no-sandbox`. `--manifest-shots public/screenshots`
  regenerates the manifest screenshots; `node scripts/make-icons.mjs` regenerates the PNG icons and iOS splash
  images from `public/icon.svg`.
- Run one test: `node --test --test-name-pattern="correction" tests/engine.test.js`
- No build step, bundler or runtime npm dependencies. Keep it that way: the server uses only
  Node's standard library so `docker compose up` cannot fail on npm. Dev-only tools are allowed (from the
  architecture evolution's Phase 0: `typescript` for `tsc --noEmit --checkJs` over JSDoc types). Python is allowed
  only in `eval/` (offline evaluation), never in the request path.

## Architecture
- `server.js`: routing only (zero npm deps). `GET /` → `public/landing.html`, `/app` and `/app/` →
  `public/index.html` (asset paths are absolute), any other extensionless path → the app. Static files plus:
  - `/api/health`, `/api/parse` (Gemini text parse), `/api/transcribe-parse` (cloud voice: Gemini audio → transcript +
    parse, or with `STT_PROVIDER=groq` Groq Whisper → transcript, then Gemini's text parse; `intent: null` without a
    Gemini key; 1.5 MB cap)
  - `/api/tts` (voice-note WAV, rate-limited per IP), `/api/config` (Supabase URL + anon key, or `{}`)
  - `/api/login` (shop code + PIN → Supabase session), `/api/admin/shops` (staff only), and `/admin` → `public/admin.html`
  - `/api/interest` (pilot sign-up: 201, 204 for a filled honeypot, 400 `{field}`, 429 after 5 per IP per 15 min,
    503 without Supabase). Bodies are never logged.

  Every response gets an `x-request-id` header and one JSON access-log line; an oversized body gets 413 on every
  route; `/api/health` also reports `stt` (`gemini` | `groq` | `off`), `version`, `uptimeS`, `supabase` and `signIn`.
  Each returns 503 when its env vars are unset. LLM calls time out after 6 s. `/api/parse` and `/api/transcribe-parse`
  share a per-IP limit (`LLM_RATE_LIMIT` per 15 min, default 600); a 429 makes the phone fall back to the rules.
- `server/`: `http.js` (send, readBody, serveStatic, withRequestLog), `limiter.js` (fixed-window rate limiter that
  prunes expired keys), `gemini.js` (prompt, sanitize, text and audio calls; `thinkingBudget: 0` on Flash models),
  `groq.js` (Groq Whisper over multipart fetch, prompted with the shop's Latin-script names and items), `stt.js`
  (`resolveStt` picks the cloud ear from `STT_PROVIDER` and the keys; `transcribeClip` runs one clip), `tts.js`
  (Gemini TTS, `pcmToWav`), `supabase.js` (GoTrue + PostgREST over fetch), `auth.js` (PIN → HMAC password with
  `PIN_PEPPER`, login rate limit), `admin.js` (create shop + auth user, with a compensating delete), `interest.js`
  (sign-ups, validated with the landing form's own `validateSignup`, written with the service role).
- `supabase/migrations/001_pilot.sql`: tables (shops, customers, items, entries, events, settings, checkins) with RLS by
  `shop_id` from the JWT `app_metadata`; staff (`app_metadata.role = 'staff'`) see all shops; no delete policies.
  `002_interest.sql`: the `interest` table (sign-ups), staff read only, no write policies (applied 2026-12-09).
  Ask before applying any new migration to the live project.
- `public/js/`: native ES modules loaded directly by the browser (`"type": "module"`), with no transpiling.
  - `app.js`: the composition root. It builds the store, sync, API adapter, parser, engine and command runner, owns
    the voice controls (mic, earpiece, Wispr Flow, read-back) and routes between screens. The layers (ADR 008):
    - `core/policy.js`: `MIN_CONFIDENCE`, `LARGE_AMOUNT` (re-exported by `engine.js`), `YES_NO_MODES` (the one list of
      yes/no steps, used by the engine, the reply view, the command runner and the eval), `DUPLICATE_WINDOW_MS` and `pickParse`, which keeps
      the more confident of the rules and Gemini parses. Note: an exact tie at or above 0.7 currently goes to
      Gemini, although this file used to say "rules win ties".
    - `core/insights.js`: read-only numbers for the screens: `todayTotals` (credit, collected, due since local
      midnight), `chaseList` (balance > 0 and no payment for `CHASE_DAYS` = 14 days, or never paid and the first
      entry that old; highest first, top 3), `lastPaymentTs`, `daysSince`, `withRunningBalance`, `recentCustomers`.
    - `core/collections.js` (Collections Copilot): `copilotBrief` (balance > 0, no payment for `BRIEF_DAYS` = 7,
      not reminded in `SNOOZE_DAYS` = 3; ranked by balance × lateness; top 3), `payerProfile` (new/reliable/slow from
      the median payment gap), `pickTone` (gentle/normal/firm), `reminderEffect` (₹ paid within 7 days of a
      reminder). Deterministic, read-only; the home card "Munshi's brief" and the `chase` voice intent use it. Tones
      change only the bill's closing line (`whatsapp.js` `closingLine`); reminders still go only on the owner's tap.
      Reminder events keep `customerId`/`tone` on the phone only (the events table has no such columns).
    - `core/slips.js` (end-of-day slips): `slipCustomers` (live credit/payment entries since local midnight, no
      `slip_text` event today, first served first), `todaysEntries`, `SLIP_HOUR` (18). `whatsapp.js` `buildSlip` writes
      the slip (today's lines, payments, balance, "tell us today if anything is wrong") in the customer's language.
      The reminder queue runs it as `kind: 'slips'`; the day card offers it from 6 PM, ending the shop day nudges, and
      the `slips` voice intent opens it (`navigate: { screen: 'slips' }`). Sent only on a tap.
    - `core/insights.js` also has `movingRates` (items with ≥ 2 `price_set` events in 30 days, "Today's rates" on the
      day card before the first sale; `itemId` on the event is phone-only) and `soldToday`.
    - `app/barge-in.js`: `isEcho`, `dropEcho`, `acceptBargeIn` (pure). `app.js` opens the barge-in window, stops the
      speech on an accepted answer and logs a `barge_in` event (`voiceStats().bargeIns`).
    - `core/search.js`: `searchCustomers` by name, phone digits or a misheard spelling (the voice matcher);
      never builds a RegExp from what was typed.
    - `core/learn.js` (`learnAliases`): a word fixed with a tap-to-fix chip becomes an alias of the confirmed customer or
      item on commit (max 10, never one matching another record, never before a yes). Customer aliases are phone-only
      (`toRow` drops them; merges keep them); item aliases sync.
    - `app/cloud-voice.js` (cloud voice, the primary ear when the server has `stt` and Settings → Hearing is
      "Accurate"): `wantsCloud` keeps a clear yes / no / cancel in a yes/no step on Chrome, everything else goes to
      the cloud. `createCloudVoice().resolve` races `/api/transcribe-parse` against a 3 s budget: late plus a confident
      Chrome transcript → Chrome; late plus an unsure one → `onSlow`, then wait. Any failure → Chrome. It shares
      `createSkipPolicy` (2 failures or 2G → skip 5 min) with `app/parse.js`. A cloud parse is used only for a new
      command (`pickParse` against the rules on the cloud transcript, labelled with the ear: `gemini-audio` /
      `groq-whisper`). Mid-dialogue answers run as text. Phones that cannot share the mic (`clipMode: 'retry'`)
      record the clip only. Spoken command events keep `engine` / `latencyMs` / `fellBack` on the phone only.
    - `app/queue-voice.js` (`queueIntent`): next / back / send in the reminder queue, handled by the runner's
      `intercept` hook in `app.js` (only when no dialogue is open). "send" lights up the button; it never opens WhatsApp.
    - `adapters/api.js`: every call to the server (`config`, `health`, `parse`, `transcribe`, `tts`) behind an
      injected `fetch`. Voice-pipeline calls resolve to null on any failure. `catalogueFor(state)` is what the LLM sees.
    - `app/parse.js` (`createHybridParser`: when the rules understood a command, Gemini gets `budgetMs` = 2.5 s to
      beat them, then the rules answer; unsure rules (unknown or a bare name) wait for Gemini and fire `onSlow`, which
      sets the mic to "Still checking… slow internet"; after 2 Gemini failures in a row or on 2G it skips Gemini for 5 min,
      `parse.skipping()` tells Settings) and `app/record-command.js` (`createCommandRunner`: the serial queue,
      recogniser alternatives and pilot command events): use cases with no DOM.
    - `ui/dom.js` (`$`, `esc`, `fmtTime`, `langLabel`), `ui/views/{reply,home,chat,voice}.js` (pure views) and
      `ui/screens/{customers,prices,settings}.js`.
    - **Home is a chat** (`docs/superpowers/specs/2026-12-13-chat-ux-design.md`): `app/chat-log.js`
      (`createChatLog`) keeps today's thread on the phone only (`bolkhata.chat`, 200 messages, a new local day starts
      fresh; never synced). The runner's `before` adds the owner's words and `showReply` adds Munshi's reply.
      `ui/views/chat.js` `threadView` renders the day card (greeting `greet_*`, the tiles, `chaseCard`; `setupCard` in an
      unfinished pilot shop), the bubbles, the heard bubble (`#transcript`) and the typing dots. Only the newest Munshi
      reply is live: it alone has `#reply`, `#reply-text`, Undo, Yes / No and the edit box (`replyCard(r, { live,
      stale })`); a question whose dialogue is gone after a reload shows "Expired". `app.js` re-renders only `#thread`
      and `#chiprow` on a turn (`renderThread`), so the composer, its focus and the Wispr watcher stay put. "Last 5
      entries" lives on Customers. `ui/views/voice.js` is voice mode (`#voice` dialog, `#orb`, `orbState`): opening it is
      one press of the mic, the orb is push-to-talk, and its Yes / No run as taps.
    - **Laptop layout** (`docs/superpowers/specs/2026-12-13-responsive-layout-design.md`): `app/layout.js`
      (`createLayout({ matchMedia })` → `wide()`, `onChange`; `WIDE_QUERY` = 1024 px, the same width as the
      `@media` rules in `styles.css`, a test checks). From 1024 px `body.app` is a grid: tabs as a sticky sidebar, Home
      as chat + `todayPanel` (`homeView`/`threadView` take `wide`; the day card is then not in the thread, so ids stay
      unique), Customers as list + `#detail-pane` (`customersSplitView`; a row click redraws only the pane), Prices
      beside a sticky Add item (`pricesView({ wide })`). `#view[data-screen]` names the screen for CSS. Below 1024 px
      every view renders exactly the HTML it did before; keep it that way (the smoke diff proves it).
    - **To add a screen:** create `ui/screens/<name>.js` exporting `<name>View(vm) → html` (pure, every user value
      through `esc`) and `bind<Name>(root, deps)` (listeners only; state and navigation arrive as `deps`). Add a view
      test, and add the module to `SHELL` in `sw.js` and to `tsconfig.json`. On a laptop a screen can put a side
      column beside its list with `<div class="screen-grid"><div class="col-main">…</div><aside class="col-side">…`.
  - `engine.js`: a first miss that opens with exactly one known customer's full name (or an unshared first name)
    asks only for the rest (`heardName`, mode `heardCustomer`; logged as a miss, saves count as `corrected`).
    `ui/views/reply.js` shows Yes / No only in yes/no modes (`YES_NO_MODES`); any other pending reply is a
    "Question" with Cancel only. `ui/views/home.js` `micLabel` names the mic state, including the 6 s reply window.
  - `engine.js`: **amount lines**: an item with a spoken `amount` and no qty ("20 rupees tomato") is saved at that
    amount (`qty: null, price: null`), never goes to `askPrice`/`askQty`, and an unknown name joins the price list
    unconfirmed only in `commit`. `numbers.js` `lineLabel` renders every line ("2 kilo Ponni rice", "Jeera"). Several
    rates in one command ("today rate tomato 40, onion 35") are one `priceChange` draft with `rates` (`ratesAsk`).
  - `engine.js`: the duplicate guard (same customer, kind, items and amount as a live entry from the last 2 min →
    mode `duplicate`, a yes/no step, before the large check) and `askQty` (grams/ml said for an item sold per packet or
    piece: "How many packets?"; items carry no pack size). The parser counts "yes do it" / "haan kar do" as a yes only
    while `expectYesNo` (`YES_ACTIONS`).
  - `engine.js`: the dialogue state machine (`createEngine({ store, parse })` → `engine.handle(text)`
    returns `{ status: 'saved'|'pending'|'info'|'error', text, en, lang, mode, ... }`). **All money
    maths lives here.**
  - `parser.js` (rule parser; native-script tokens go through `canonicalNative`, a sound-key matcher onto the
    parser's own vocabulary, Latin input never does; short yes/no replies allow particles, polite endings and repeats,
    plus a one-slip fuzzy yes only while `ctx.expectYesNo`), `numbers.js` (spoken numbers and units in 3 languages), `match.js`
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
  - `metrics.js`: pilot metrics; `byParser` (first-time / corrected / undone per `entries.parser`, the "By ear" table
    on the admin page) and `voiceStats(events)` (cloud share, median latency, fallback rate, for Settings).
  - `sync.js`: outbox (sequence-numbered; refused rows set aside), `mergeRecord` (LWW; entries keep the earliest void),
    `createSync`, `supabaseRemote` (pulls by the server-set `synced_at`, never the device clock).
  - `missed.js`: the phone-only "Not understood" log (last 50 say-agains, `bolkhata.missed`), Settings shows and copies it.
  - `serial.js`: one-at-a-time command queue (every voice/typed command goes through it).
  - `session.js` (shop session + refresh), `earpiece.js` (Media Session trigger), `dictation.js` (Wispr Flow
    auto-submit; the app puts text in the box only through `setText`, or its poller submits it as dictation), `clip.js` (audio clip for the Gemini fallback), `dates.js` (spoken dates, IST), `onboarding.js`
    (contacts import, starter items from `public/data/starter-items.json`), `metrics.js` (pilot metrics),
    `admin.js` + `admin-data.js` (staff admin page).
  - `install.js`: `createInstall({ win })` → `state()` (`prompt`|`ios`|`installed`|`unsupported`), `prompt()`,
    `onChange`; `isStandalone`, `isIOS`. Used by Settings → App and the landing page.
  - `ui/icons.js` (stroke SVG icons) and `ui/illustrations.js` (`ART` empty-state scenes, `emptyNote`): inline SVG,
    `aria-hidden`, 25 KB together at most (a test checks).
  - `landing/`: the landing page's own modules, never loaded by the app. `copy.js` (`COPY` en/ta/hi, `copyFor`,
    `pickLang`, `applyCopy`: text only through `textContent`), `landing.js` (language switch, install button,
    session banner, sign-up form), `route.js` (`shouldOpenApp`), `tilt.js` (desktop pointer tilt), `signup.js`
    (`validateSignup`, `sendSignup`, `messageKey`). `landing.html` ships the English text; every `data-i18n` key
    must exist in all three languages (a test checks). `landing.css` holds the static page and, at the end, all motion.
    Self-hosted fonts in `public/fonts/` (Baloo 2 Latin, Baloo Thambi 2 Tamil; OFL).
  - `public/sw.js`: offline app shell (cache-first, and every same-origin GET is cached as it is fetched). Bump `CACHE`
    and add new app modules to `SHELL` when adding files; `tests/sw.test.js` fails if an app import is missing.
- `docs/`: pitch deck (`deck.html` and its PDF), `pilot-handbook.md` (field staff guide and metric definitions),
  `superpowers/` (design, plan, spike and field-test notes). Not part of the app.

## Invariants (don't break)
- Nothing is written to the ledger until the owner confirms ("sari" / "haan" / "ok").
- The LLM never does price maths. It only returns `{intent, customer, items:[{name,qty,unit,amount?}], amount,
  confidence}`. Totals come from the shop's price list in `engine.js`. An item's `amount` is only the rupees the owner
  *said* for an item bought by value ("₹20 jeera"), never computed; `sanitize` drops it when a quantity is present.
- The rule parser must keep working with no key and no network. Gemini is optional and every failure
  falls back to the rules silently.
- Entries above `LARGE_AMOUNT` (₹3000) need a second confirmation. Confidence below `MIN_CONFIDENCE`
  (0.7) gets "say again".
- In a yes/no step (confirm, large, undo, new customer, price change, duplicate) an unclear reply re-asks (`yesOrNo`); only an
  explicit no / cancel cancels. A price change by voice is saved only on a yes, like an entry.
- The mic is never always-listening: it is push-to-talk plus one optional reply window, which closes 6 s after a
  question's read-back ends. With barge-in (earpiece armed, or the phone-only `bargeIn` setting) a yes/no read-back's
  window opens as the speech starts, and while Munshi speaks only a clear yes / no / cancel that is not an echo of its
  own words counts (`app/barge-in.js`). Voice mode follows the same rule: opening it is one press, and the orb is a
  push-to-talk button.
- The speaker never says a customer's running balance on a read-back or a save: replies with a `<key>Say` variant
  carry `say` (no balance), which `speak` uses unless the earpiece is armed. Screen text keeps the balance.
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

Landing and install rules:
- Landing-only assets (`landing.css`, `js/landing/`, `fonts/`) stay out of `SHELL`: the app's install never waits
  for them, and the runtime cache keeps them after the first visit. The landing page stays under 250 KB per language.
- All landing motion is CSS (scroll-driven animations) inside `prefers-reduced-motion: no-preference` and
  `@supports (animation-timeline: view())`; without them the page is the finished still layout. No scroll handlers.
  Don't put `overflow: hidden` on an ancestor of a `view()` animation (use `clip`): it freezes the timeline.
- The app gets no 3D. New app modules are fine as plain ES modules with no dependency (the chat UX round,
  2026-12-13, lifted the earlier "no new runtime JavaScript" rule). App motion is CSS inside
  `prefers-reduced-motion: no-preference`.
- An installed copy (`display-mode: standalone` or `navigator.standalone`) that opens `/` goes straight to `/app`.
- Landing copy states plan facts only (50 shops, Tamil Nadu, 8 weeks, ₹3,000) and quotes the app's real replies.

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
Optional: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`), `GEMINI_AUDIO_MODEL` (default `GEMINI_MODEL`),
`STT_PROVIDER` (`gemini` default | `groq`), `GROQ_API_KEY`, `GROQ_STT_MODEL` (default `whisper-large-v3-turbo`),
`GROQ_STT_LANGUAGE` (unset = auto), `GEMINI_TTS_MODEL` (default
`gemini-3.8-flash-lite-tts`), `GEMINI_TTS_VOICE` (default `Kore`), `LLM_RATE_LIMIT` (default 600), `PORT` (default 3000).
Pilot: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only, never sent to the browser) and
`PIN_PEPPER` (never change it mid-pilot: every shop's password depends on it). The app must still start with none of
them set (demo mode).
See `.env.example`. Never commit `.env`.

## Docs
- Designs: `docs/superpowers/specs/`. Implementation plans: `docs/superpowers/plans/`.

## Naming
The product is **Munshi** (Tamil முன்ஷி, Hindi मुंशी). Change only display text: the `bolkhata.*` localStorage keys,
the `bolkhata-shell-` cache prefix, the `@shops.bolkhata.app` sign-in emails, the `bolkhata_count` column,
`window.bolkhata`, the Docker service and the `BOLKHATA_URL` keepalive variable keep the old name on purpose, because renaming them
breaks live sign-ins and stored data.
