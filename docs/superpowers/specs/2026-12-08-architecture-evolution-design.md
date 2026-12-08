# BolKhata architecture evolution design

- **Date:** 2026-12-08
- **Status:** approved in brainstorming (approach and scope); details marked *builder's call* are open
- **Builds on:** the pilot build (`2026-12-07-bolkhata-pilot-design.md`), branch `bolkhata-pilot`, 171 passing tests
- **Shape:** six phases (sprints), each with its own implementation plan, done alongside the 50-shop pilot

## 1. Intent

BolKhata works: an owner speaks a credit entry, the app reads it back, and saves only after "sari". The pilot build
added sync, sign-in, an admin page and metrics in four days. That speed left the code with three problems:
- **Not safe at pilot scale.** The storage layer can lose a shop's ledger silently and slows down as data grows.
- **Hard to change.** One 915-line UI file holds most of the app's wiring.
- **AI it cannot measure.** Accuracy is the pilot's top risk, yet no prompt, model output or failed command is
  recorded, so accuracy can't be measured or improved.

This design changes the product, step by step, into a **modular, scalable and AI-first** system:
- AI gets measured, improved and put to work for the shop and field staff.
- **The whole product is not rewritten.**

**Audience** (the product owner's answer):
- **A course or demo panel.** It judges whether the architecture is visible, justified and tested.
- **Investors and partners.** They judge whether there is a credible path from 50 shops to thousands, and whether
  the AI sets the product apart.

The pilot shops are not the audience for this work, but they must never be hurt by it.

## 2. Goals, non-goals, anti-goals

**Goals**
- No silent data loss on the phone, and a ledger that stays fast for a year of entries.
- Clear layers: a pure domain core, ports and adapters for I/O, use cases, and UI screens. Each layer can be tested
  without a browser.
- One AI gateway on the server: versioned prompts, schema-checked output, and logs of tokens and latency.
- Every voice command traced (rules vs LLM vs final outcome), and an offline evaluation pipeline that reports
  accuracy by language and source.
- AI features that show value to partners:
  - catalogue retrieval
  - learning from corrections
  - a staff copilot over metrics
  - notebook-photo import
- Each architectural decision written down as an ADR (Architecture Decision Record).

**Non-goals**
- A framework migration (React, Vite, Fastify, Hono) or a TypeScript build step.
- Python in the request path, or a separate AI microservice.
- Multi-step autonomous agents, or a vector database.
- A Play Store app, multiple users per shop, or UPI (still the pilot's non-goals).

**Anti-goals (failure even if it "works")**
- The pilot's anti-goals still hold:
  - Anything saved without a spoken or tapped confirmation.
  - The LLM doing price maths.
  - An always-listening mic.
  - Reminders sent without a tap.
  - An entry blocked by the network.
- A refactor phase that changes behaviour. Phases 0–2 must leave every reply and balance unchanged.
- An AI feature that writes to the ledger or the price list without the owner's or staff's confirmation.
- A new runtime dependency or build step. `docker compose up` must still be unable to fail on npm.
- Demo mode breaking, or pilot shops needing to do anything to get an update.

## 3. Constraints
- **Runtime:** the browser runs native ES modules with no build. The server uses only the Node standard library, Node 20+.
  - Dev-only tools are allowed: `typescript` for `tsc --noEmit --checkJs` over JSDoc types (product owner's decision).
- **Python:** allowed only in `eval/`, run offline or in CI, never by `server.js` (product owner's decision).
- **Timing:** work happens alongside the pilot. Nothing may risk the live ledger.
  - Supabase migrations are applied only with the product owner's go-ahead.
  - Merging to main redeploys Render, so it always needs the product owner's go-ahead.
- **Hosting:** Render free tier, one instance, plus Supabase free tier. Nothing in phases 0–5 may require paid
  infrastructure. Multi-instance readiness is designed for but not deployed.
- **No staging database** (product owner's decision). Database work is tested on the live pilot Supabase project,
  with the product owner's go-ahead each time. So:
  - Migrations are **additive only**: new tables, columns with defaults, and functions. Nothing is renamed or dropped.
  - Each migration has a written down-script.
  - SQL checks run inside `begin; … rollback;` so they leave nothing behind.
  - Feature checks use test shops (codes starting `test-`), never a pilot shop's data.
  - CI stays database-free: unit tests use the in-memory backend and fake `fetch`, as today.
- **Gemini tier unknown** (product owner's decision: design for the free tier until a paid key is confirmed). So:
  - The LLM eval runs on a sample of at most 200 utterances and is paced to stay under the free-tier limits.
  - Notebook-photo import works only on sample photos with made-up names until `GEMINI_PAID=1` is set.
  - Today's `/api/parse` already sends customer names to Gemini. That existing exposure is noted in the handbook,
    not changed here.
- **Invariants:** every invariant in CLAUDE.md and §6 of the pilot design still holds. For example: en/ta/hi for every
  reply, append-only entries, UUIDs, source/outcome on every entry, and price-less starter items.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | **Evolve in place: a modular monolith with ports and adapters.** Keep vanilla ESM and the std-lib server, add JSDoc types checked by `tsc`, split `app.js` into use cases and screens, IndexedDB behind a repository, a server router with middleware, an AI gateway with traces. | No rewrite: every step lands behind the existing 171 tests and is safe during the pilot. The stack looks less "mainstream" to a reviewer, so ADRs must justify it. | **Chosen** by the product owner |
| B | Framework migration: TypeScript + Vite + Preact on the client, Hono or Fastify on the server, a build step in deploy. | A stack reviewers recognise, but a near-rewrite of the UI and a new failure surface (build, npm) during the pilot, with no user-visible gain. | Rejected |
| C | A hybrid with a Python AI service (FastAPI + LangGraph) that the Node server calls for orchestration, agents and RAG. | Python's AI ecosystem in the request path, but two runtimes to deploy, monitor and keep warm on a free tier, plus a network hop that adds latency to every command. The AI work here is a single structured call or one tool loop, which doesn't need an agent framework. | Rejected for the runtime; **Python kept for offline evaluation**, where its data tooling pays off |

**Why Python only for evaluation.** The request path is a single HTTPS call to Gemini with a JSON schema. JavaScript
does that in 100 lines with no dependencies, and the phone must work offline with the rules anyway. Evaluation is a
different job: replaying thousands of utterances, comparing models, slicing accuracy by language and keeping reports.
That is batch data work, where pandas and notebooks beat hand-written Node scripts, and it never touches production.

## 5. Audit (what drives each phase)

These findings come from two read-only audits on 2026-12-08, with refs as `file:line` at commit 3f123b3.

**5.1 Data safety (P0)**
- `public/js/data.js:107`: `save` swallows every error, `QuotaExceededError` included. The app keeps running from
  memory and the ledger is lost on reload, with no message shown.
- `public/js/data.js:122-127`: stored JSON that fails to parse becomes `emptyData()`, and the next save overwrites it.
  The pull cursor is kept, so older server rows are never pulled back.
- `public/js/sync.js:179-181`: a remote settings row skipped while local settings wait in the outbox still moves the
  cursor, so that change is never applied.
- The whole store is one localStorage string. 8 weeks × ~50 entries a day at ~500 B each, plus events and outbox
  copies, nears the ~5 MB quota.

**5.2 Scale**
- Each write stringifies the whole state (`data.js:131`).
- A first pull is O(n²): a `find` per row (`sync.js:184`) plus `applyRemote`'s index search and a full save per row.
- `balance()` and `customersByDue()` scan all entries per customer on every render (`data.js:158-176`).
- `state.events` only grows.
- The admin page loads every row of every shop into the browser and computes metrics there (`public/js/admin.js:45-64`).
- The rate limiters are in-memory maps that are never pruned (`server/auth.js:22-33`). They are per instance, so they
  break with more than one instance.
- Logins all come from the server's single IP to GoTrue's password grant (`server/auth.js:94`). Supabase's per-IP
  auth limits need checking before scaling.

**5.3 Modularity**
- `public/js/app.js` is 915 lines: boot, store and sync wiring, three fetch call sites, voice control, the command
  pipeline, five screens, routing, and about 17 module-level variables.
- `store.state.settings` is written directly in two places (35-36, 809-810), bypassing `setSetting`.
- `engine.handle()` is a 142-line `switch` (`engine.js:364-505`). `proceed()` is 80 lines.
- Some logic is repeated:
  - the kg→kilo display rule appears 5 times
  - `amount ?? items[0].qty` appears 3 times
  - the 0.7 confidence threshold is written out in `app.js` (120, 171, 326, 327) instead of importing `MIN_CONFIDENCE`
- `admin.js` re-implements `esc`, rupee formatting, balances and a PostgREST client (`admin.js:13-64`).
- `speech.js` changes globals when it loads. `data.js` calls `localStorage`, `Date.now()` and `crypto.randomUUID()`
  directly.
- Untested: `app.js`, `admin.js`, `speech.js`, `sw.js`. `replies.js` is tested only through the engine.

**5.4 Server**
- Routing is one `if` chain (`server.js:56-126`). There are no request IDs, access logs or structured logs.
- `/api/health` returns only `{ok, llm, model}`.
- On `/api/parse`, `/api/tts` and `/api/login`, an oversized body throws outside a local catch and returns **500**
  instead of 413 (`server.js:66, 96, 113`).
- Gemini is called without `responseSchema`: code fences are stripped by regex before `JSON.parse`
  (`server/gemini.js:84`).
- The client sends the whole catalogue (up to 200 customers and 300 items) on every call (`app.js:111-112, 250-251`).

**5.5 AI evaluation**
- No prompt, LLM output, or losing parse is stored.
- Failed, "say again", cancelled and `unknown` commands leave no transcript anywhere.
- `entries.transcript/confidence/parser` hold only the draft's first utterance.
- There is no golden utterance set beyond the unit tests and nine field-test commands.

**5.6 Already sound (keep)**
- A pure, tested domain core: engine, parser, match, numbers, dates, the sync merge.
- No import cycles.
- Dependency injection in `clip`, `earpiece`, `dictation`, `session` and `supabaseRemote`.
- RLS by `shop_id`, an append-only trigger, `synced_at` cursors with `(shop_id, synced_at, id)` indexes.
- The outbox with refused rows set aside.
- No XSS found: every user value in `innerHTML` goes through `esc`.

## 6. Target architecture

### 6.1 Shape: a modular monolith with hexagonal edges
```
public/js/
  core/       pure domain, no I/O, no globals
              engine/ (index.js + one handler per mode), parser, match, numbers, dates, money, replies, whatsapp, policy
  ports/      JSDoc @typedef interfaces only: LedgerRepo, Clock, Ids, Parser, Speech, Transport, TraceSink
  adapters/   idb-repo, local-repo (legacy read + one-time migrate), memory-repo (tests),
              http-parser (/api/parse, /api/transcribe-parse), supabase-remote, web-speech, postgrest
  app/        use cases that orchestrate ports, no DOM:
              record-command, sync, onboarding, reminders, settings
  ui/         screens/{home,customers,detail,prices,reminders,settings,signin}.js
              each exports render(viewModel) → html and bind(root, actions); dom.js (esc, money, $)
  app.js      composition root: build adapters, wire use cases to screens, route tabs (~150 lines max)
server.js     builds the router and listens
server/
  router.js   route table + middleware chain:
              requestId → jsonLog → bodyLimit(413) → rateLimit → handler → errorMapper
  routes/     health, parse, transcribe, tts, config, login, admin, copilot, ocr
  ai/         gateway.js (provider port, timeout, 1 retry on 5xx, token/latency log)
              providers/gemini.js, prompts/{parse,audio,copilot,ocr}.v<N>.js, schema.js, retrieval.js
  (http, supabase, auth, admin, tts stay; auth's limiter moves to a shared limiter.js)
eval/         Python, offline: pyproject.toml (uv), golden/*.jsonl, bolkhata_eval/{replay,score,report}.py,
              tests/, reports/
docs/adr/     NNN-title.md, one per decision
```

The browser imports stay relative native-module paths; moving files changes import strings only. The service
worker's `SHELL` list and `CACHE` version are updated in the same commit as any move.

### 6.2 Design patterns and principles, each with its reason
- **Ports and adapters (hexagonal).** The core is already pure. Putting storage, network, speech and time behind
  named ports lets each be swapped (localStorage → IndexedDB, Gemini → another model) and tested with in-memory fakes.
  This is the pattern the code already uses for `clip` and `earpiece`, applied everywhere.
- **The engine as a state pattern.** Each dialogue mode (`confirm`, `large`, `choose`, `askPrice`, …) gets a handler
  module with `handle(ctx, text) → reply`. New dialogue states are added without editing a 142-line switch (open/closed).
  The draft shape and `freshState` become typed (`s.priceLine` gets declared).
- **Repository plus a derived index.** `LedgerRepo` writes per record. The store keeps an in-memory index:
  `balanceByCustomer`, `lastEntryByCustomer`, and entries by customer. The index is updated on each write, so balances
  are O(1) and renders stop scanning every entry.
- **A strategy for parsers, plus one policy.** Rules, Gemini text and Gemini audio share a `Parser` port.
  `core/policy.js` holds `MIN_CONFIDENCE`, `LARGE_AMOUNT` and the "keep the more confident parse, rules win ties" rule
  in one place.
- **Use cases (application services).** `recordCommand` owns the pipeline that is spread through `app.js` today:
  serial queue → parse → engine → event → trace. The UI calls use cases and never the store directly.
- **A middleware chain on the server.** Request IDs, logs, body limits, rate limits and error mapping each live in one
  place, which fixes the 500-instead-of-413 bug for every route at once.
- **A gateway plus a prompt registry.** Every LLM call goes through one module with one timeout, retry and log policy.
  Prompts are versioned files, and the version id is recorded in each trace, so the eval can compare prompt versions.
- **Kept as they are:** the outbox, LWW merge, append-only entries and the serial command queue.
- **SOLID, applied where it pays:**
  - single responsibility: split `app.js` and `handle()`
  - open/closed: engine handlers and providers
  - dependency inversion: ports
  - No abstract class hierarchies: plain functions and objects, as the code uses today.

### 6.3 Technology stack, each choice justified

| Layer | Choice | Why | Rejected |
|---|---|---|---|
| Browser runtime | Vanilla ES modules, no build | Instant PWA updates, nothing to break in deploy, fast on cheap Android phones | React, Preact, Lit, Vite: a UI rewrite, a build step, no user-visible gain |
| Types | JSDoc + `tsc --noEmit --checkJs` (`typescript` devDependency, `jsconfig`/`tsconfig.json`) | Type safety and editor help with no build. Adopted module by module, starting with the core | A `.ts` conversion: needs a build |
| Server | Node 20 std-lib `http` + own ~80-line router | Zero runtime deps. The route count is small (≈10) | Express, Fastify, Hono: a dependency for a few lines of routing |
| Phone storage | IndexedDB behind `LedgerRepo` (own small promise wrapper, one object store per table) | Quota in the hundreds of MB, per-record writes, transactions | SQLite-WASM: about 1 MB of download. PouchDB, Dexie: runtime deps |
| Backend data | Supabase Postgres + RLS + auth (kept) | Already live, RLS by shop is tested, free tier fits the pilot | A custom backend |
| LLM | Gemini 2.5 Flash through the gateway with `responseSchema` | Cheap, handles audio and Tamil/Hindi, structured output. The provider port keeps a second model one adapter away | Fine-tuning: no labelled data yet (traces will produce it) |
| Retrieval | `match.js` scoring as the retriever (top-k) | The catalogue is under 500 rows per shop, and phonetic + Levenshtein matching beats embeddings on transliterated names | A vector DB or embeddings |
| Agents | One tool-calling loop in the gateway (copilot) | The only multi-step AI need is "pick an aggregate, call it, answer" | LangChain, LangGraph: a framework for a 40-line loop |
| Evaluation | Python 3.12, `uv`, `pydantic`, `pandas`, `google-genai`, `pytest` | Batch replays, slicing and model comparison; offline only | Node scripts for analysis, or notebooks as the only artefact |
| CI | GitHub Actions: `npm test`, `npx tsc --noEmit`, `uv run pytest`, rules-only eval | Free, already used for keep-alive | — |

### 6.4 AI-first capabilities
All of these keep the invariants: the LLM returns structured intent only and never does price maths, nothing is
saved without a yes, and the rules work offline.

1. **AI gateway** (`server/ai/gateway.js`)
   - `callModel({ prompt, schema, input, timeoutMs })` → `{ output, usage, latencyMs, promptVersion }`.
   - `/api/parse` and `/api/transcribe-parse` go through it. The response keeps today's shape, plus
     `promptVersion`.
   - The Gemini provider sets `responseMimeType: application/json` and `responseSchema`.
   - `sanitize()` stays as the last guard.
   - One retry only on a 5xx or a network error, and only within the 6 s budget.
2. **Command traces** (migration `002_ai_traces.sql`)
   - Table `ai_traces`, with RLS by `shop_id` like the other tables, insert and read only:
     - `id` (uuid), `shop_id`, `command_id`, `turn`, `ts`, `source`, `lang`
     - `transcript`, `rules_parse` (jsonb), `llm_parse` (jsonb), `chosen` ('rules'|'gemini-text'|'gemini-audio')
     - `prompt_version`, `latency_ms`
     - `final_outcome` ('saved_first_time'|'saved_corrected'|'cancelled'|'say_again'|'unknown'|'info')
     - `entry_id` (nullable), `device_id`, `synced_at`
   - Written on the phone by the `recordCommand` use case through a `TraceSink` port into the existing outbox, so it
     works offline and records the failures that entries never do.
   - **One row per utterance** (*architect's call*):
     - All utterances of one dialogue share `command_id`.
     - `final_outcome` is set only on the row of the utterance that ended the dialogue (the "sari", the cancel, the
       final "say again"). Earlier rows have `final_outcome = null` and `turn` (1, 2, …).
     - Rows are never updated, so insert-only RLS works with the outbox's upsert. A retried insert of the same id is
       a no-op through `on_conflict=id` with `resolution=ignore-duplicates` for this table.
     - A dialogue abandoned mid-way (app closed) keeps its earlier rows with no outcome. The eval treats those as
       "abandoned".
   - **Switched on per shop, after consent** (product owner's decision):
     - Migration 002 adds `shops.traces_on boolean not null default false`.
     - Staff set it on the admin shop page after telling the owner. The existing `shops_staff_update` policy covers
       this.
     - The phone reads its own shop row (`shops_read` policy) on each sync. It records traces only while the flag is
       true.
     - Demo mode keeps traces in memory only.
   - Retention: 90 days. *Builder's call:* how it is enforced (a scheduled SQL function or a documented manual
     purge).
3. **Evaluation pipeline** (`eval/`)
   - `golden/*.jsonl` rows look like `{utterance, lang, catalogue_ref, expected: {intent, customer, items, amount}}`.
   - The golden set is seeded from:
     - the engine and parser tests
     - the README demo script
     - the field-test commands
     - and later, traces whose `final_outcome` is `saved_first_time`, with `saved_corrected` traces labelled by
       their confirmed entry
   - `replay.py` runs the rules parser through a small Node CLI (`node eval/rules-cli.js`, reading JSONL from stdin)
     and the LLM through the same prompt files.
   - `score.py` reports exact-match and per-field accuracy by language, source and prompt version, plus tokens and
     latency.
   - CI runs the rules-only eval and fails if accuracy drops below the committed baseline.
   - The LLM eval is a manual or nightly workflow using a `GEMINI_API_KEY` secret.
4. **Catalogue retrieval** (`server/ai/retrieval.js`, also usable on the client)
   - Sends the LLM the top-k customers and items by `match.js` score against the transcript's tokens, plus anything
     the rules already matched, instead of the whole catalogue.
   - Default k = 15 each. *Builder's call:* tune k from the eval.
   - Target: tokens per call down ≥ 70% with accuracy no lower than the baseline.
5. **Learning from corrections** (client, in the `recordCommand` use case)
   - Trigger: the owner confirms an entry whose customer or item was changed by a correction or a chip.
   - The phrase first heard is then added as an alias of the confirmed customer or item:
     - `items.aliases` already exists and syncs.
     - Customers need an `aliases` column in migration 002, plus a matching `toRow`/`fromRow`.
   - Rules:
     - At most 10 learned aliases per record.
     - Never an alias that already matches another record at or above `ITEM_THRESHOLD`/`CUSTOMER_THRESHOLD`.
     - Shown with a remove button on the prices and customer screens.
   - The rule parser uses them offline at once.
6. **Staff copilot** (`/api/copilot`, staff only, behind `COPILOT_ON`)
   - **Server-side metrics, reusing `metrics.js`** (*architect's call*, instead of rewriting the metrics in SQL):
     - `public/js/metrics.js` is pure ESM, so the server imports it as is.
     - A new `/api/admin/metrics?from&to` (staff only) pages **one shop at a time** with the staff token, runs
       `computeMetrics`, and returns one small row per shop, cached for 5 minutes.
     - The numbers match the admin page by construction, because it is the same function (FIFO overdue and the
       strict first-time rate included). There is no migration 003 and no logic duplicated in SQL.
   - Copilot tools: `shop_metrics(from, to)` and `shop_trend(shop_id, weeks)`, both built on that endpoint's function.
   - The admin page switches to `/api/admin/metrics` instead of pulling every row, which also fixes §5.2.
   - SQL aggregates come later, if shop counts outgrow per-shop paging (ADR note).
   - The copilot is one tool-calling loop. Gemini is given these functions as tools, calls at most 3, and answers
     with the numbers it used. It never writes SQL.
   - Questions about one shop's customers are out of scope: aggregates only, no personal data.
7. **Notebook-photo import** (`/api/ocr-notebook`, staff only, behind `OCR_ON`)
   - Staff photograph the paper khata. Gemini vision returns rows of `{name, amount, oldest_date?, phone?}` through
     the gateway with a schema.
   - The admin page shows an editable review table, prefilled and with low-confidence cells highlighted.
   - "Import" turns the reviewed rows into the existing CSV format and reuses `parseCustomerCsv`, `importBatch` and
     `importGate` (`public/js/admin-data.js`). Nothing is saved before staff confirm.
   - Photos are not stored.
   - Until `GEMINI_PAID=1` is set, the endpoint accepts only the bundled sample photos (§3).

### 6.5 Feature flags and modes
- Staff AI features stay off unless their server env var is set: `COPILOT_ON`, `OCR_ON` (and `GEMINI_PAID` for real
  photos).
- Traces are per shop (`shops.traces_on`, §6.4.2), not an env var.
- New phone storage is behind `STORAGE=idb` (§6.6).
- With none set, demo mode and the pilot behave exactly as today.
- `/api/config` adds a `features` object. The client treats a missing object as all off.

### 6.6 Phone storage move (Phase 1) (*architect's calls*)
- **Write-behind, like today.**
  - The store keeps the whole ledger in memory and stays synchronous: `addEntry` still returns the entry, so the
    engine and its tests don't change.
  - Each write is queued to IndexedDB in the same tick. That's the same durability as today, because localStorage
    writes also happen after the state change.
  - A failed IndexedDB commit is never swallowed. It shows a persistent "Not saved on this phone" banner, keeps the
    write queued and retries, and the outbox still holds the row for the server.
- **Rollout and rollback.**
  - IndexedDB is used only when `/api/config` says `features.storage = 'idb'` (env `STORAGE=idb`). Until the flag is
    set, merged code changes nothing on phones.
  - Migration runs once per shop key. In pilot mode it waits until the outbox is empty, so everything is already on
    the server, then copies the localStorage state into IndexedDB.
  - The localStorage copy is left in place and stops being written.
  - **Rollback = unset `STORAGE`.** The phone then reads localStorage again, and its sync pulls everything written
    since from Supabase (pull cursor reset to the migration time).
  - A phone that was offline during a rollback can lose only rows written after migration that never reached the
    server. The 30 s sync loop keeps that window small. This is accepted.
  - No dual writing: it would bring back the quota problem it is meant to fix.
  - Demo mode moves to IndexedDB the same way. The demo has no server, so its localStorage copy is the rollback.

## 7. Roadmap

Each phase gets its own plan in `docs/superpowers/plans/`, carried out with TDD and one fresh whole-branch review at
the end. Phases 0–2 change no behaviour. Phases 3–5 add features behind flags.

| Phase | Goal | Work | Exit check |
|---|---|---|---|
| **0: Safety net** (~2 d) | Make change safe | CI workflow (tests + type check); `typescript` devDep + `tsconfig.json` (checkJs on the core first); `docs/adr/` 001–007; P0 data fixes (quota error shown to the owner and the write kept for retry; corrupt JSON kept as a backup key, not overwritten; settings cursor); 413 for all routes; request id + one JSON log line per request; `/api/health` with version, uptime, supabase on/off | CI green; a failing-first test for each P0; demo smoke |
| **1: Storage and scale** (~3 d) | Pilot-scale data | `LedgerRepo` port; `memory-repo`, `idb-repo` (write-behind, §6.6); one-time migration from localStorage behind `STORAGE=idb` (old key kept, rollback by unsetting the flag); derived balance index; batched `applyRemote` (one write per pull page); events capped (keep the last 500 locally; the server keeps all); limiter pruning + `limiter.js` shared | Node test with 10k entries: pull + index under 2 s and no whole-state writes; existing tests unchanged |
| **2: Modular UI and engine** (~3 d) | Maintainability | `core/` `ports/` `adapters/` `app/` `ui/` layout; engine handlers; `core/policy.js`; use cases with tests (record-command, sync, onboarding, reminders); shared `ui/dom.js` and `adapters/postgrest.js` used by admin; speech and data take deps as parameters; server router + `routes/` | `app.js` ≤ 150 lines; every existing test green with only import paths changed; README demo script replies identical |
| **3: AI foundation** (~3 d) | Measure accuracy | AI gateway + prompt registry + `responseSchema`; migration 002 (traces, `shops.traces_on`, customer aliases; additive, applied to the live project on the product owner's go-ahead, checked in a rolled-back transaction); per-shop trace switch in admin; `TraceSink` through the outbox; `eval/` with golden set, rules CLI, scorer, baseline report; eval in CI | Baseline report committed (accuracy by language and source); traces visible for a test shop |
| **4: Smarter parsing** (~2 d) | Better accuracy, lower cost | Catalogue retrieval; learning from corrections | Eval: accuracy ≥ baseline; prompt tokens per call down ≥ 70%; a learned alias parsed offline in a test |
| **5: Staff AI** (~3 d) | Show AI value to partners | `/api/admin/metrics` (server reuses `metrics.js`, per-shop paging); admin uses it; staff copilot; notebook-photo import with review (sample photos until `GEMINI_PAID`) | Admin metrics equal `computeMetrics` on a fixture (same function, fake fetch); copilot answers 10 scripted questions correctly; photo → review → import works end to end with a sample photo |

Rough total: about 16 working days. The order is fixed by dependencies:
- Phase 0 makes change safe.
- Phase 1 must come before any feature that writes more data (traces).
- Phase 2's use cases are where traces and learning plug in.
- Phase 3's eval is what proves Phases 4 and 5 helped.

## 8. ADRs to write in Phase 0
1. Modular monolith with ports and adapters over a framework migration.
2. No runtime dependencies or build step; dev-only `tsc --checkJs`.
3. Python only for offline evaluation.
4. IndexedDB behind a repository: write-behind, rollout by flag, rollback by unsetting it (§6.6).
5. AI gateway with versioned prompts and schema-checked output; the LLM never does price maths.
6. Command traces as the data flywheel, plus privacy and retention.
7. Retrieval by the existing fuzzy matcher instead of embeddings.

## 9. Risks
- **The IndexedDB migration loses data.**
  - The old localStorage key is kept until the first successful pull after migration.
  - Migration is tested with real-shaped fixtures.
  - A failed migration falls back to localStorage, and the failure is shown.
- **A refactor changes behaviour.** The engine tests assert exact replies and balances on seed data. Phase 2 may only
  change import paths in tests, not assertions.
- **Traces hold personal data** (customer names in transcripts).
  - RLS by shop, 90-day retention, no export outside staff, and the handbook updated before traces are turned on for
    a pilot shop.
- **The free tier runs out.** Traces add one row per command, about 2.8k per shop over 8 weeks. 50 shops is about
  140k rows, which fits Supabase's free 500 MB.
- **The copilot hallucinates numbers.** It answers only from tool results, the numbers it cites are shown next to the
  answer, and it is staff-only.

## 10. Left to the builder
- The exact JSDoc type layout, and the order in which modules join `checkJs`.
- The IndexedDB wrapper's API details and object-store keys.
- Router details: matching, and how middleware is composed.
- The golden-set file split and scorer internals.
- The value of k, and the alias cap tuning, from the eval.
- How traces are retained (§6.4.2).
- The admin review table's layout.
