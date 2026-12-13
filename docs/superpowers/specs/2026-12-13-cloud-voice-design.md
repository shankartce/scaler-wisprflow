# Cloud voice design (2026-12-13)

Status: approved and implemented on 2026-12-13. Questions settled with the product owner are listed under "Decisions".


## Context
Chrome's Web Speech recogniser mishears mixed Tamil / Hindi / English at the counter (names, item brands, numbers).
Today Munshi already records a short audio clip alongside Chrome (`public/js/clip.js`). That clip goes to Gemini only
when Chrome's text parses with low confidence (`isLowConfidence` in `public/js/app/record-command.js`, route
`/api/transcribe-parse` → `callGeminiAudio` in `server/gemini.js`). So any confident-but-wrong Chrome transcript is
saved as heard. Goal: make the cloud model the primary ear for spoken commands. Chrome stays for live on-screen
words, quick yes/no replies, and every fallback (offline, slow, rate-limited, no key). The invariants hold: confirm
before save, the LLM never does price maths, the rules work with no key, and the mic stays push-to-talk.

Decisions (from the Q&A):
- **Gemini first** for every push-to-talk command; Chrome is the fallback.
- **Yes/no window:** Chrome answers; the clip goes to the cloud only if Chrome's reply is not a clear yes / no / cancel.
- **Latency budget ~3 s** after the owner stops speaking. If the cloud is late and Chrome's text is confident, use
  Chrome. If Chrome is unsure, keep waiting (the existing "Still checking… slow internet" state) up to the audio timeout.
- **Provider switch on the server:** `STT_PROVIDER=gemini` (default) | `groq`. With `groq`, Groq Whisper
  transcribes (prompted with the shop's names and items) and the existing Gemini text parse (`callGemini`) parses.
  This lets you A/B the two on Render with env vars only.
- **Phones that can't share the mic** (today's `clipMode: 'retry'`): when cloud voice is available, record a clip
  only (no live words) and send it. Chrome is used only when the cloud isn't available.
- **Model:** `GEMINI_AUDIO_MODEL`, defaulting to `GEMINI_MODEL` (`gemini-2.5-flash`), with `thinkingBudget: 0` to cut latency.
- **Proof:** pilot metrics (engine and latency per command, corrected/undone rate by engine) plus a phone-only
  Settings toggle.

## Design

### Server
1. `server/gemini.js`
   - Add `GEMINI_AUDIO_MODEL` (default `GEMINI_MODEL`).
   - In `callGeminiAudio`, add `generationConfig.thinkingConfig = { thinkingBudget: 0 }` and use the audio model.
     Apply the same thinking setting to `callGemini`: it is a pure latency win for the parse and gives the same JSON.
2. New `server/groq.js` (stdlib fetch, `FormData` and `Blob`, all global in Node 18; no npm deps):
   - `GROQ_API_KEY`, `GROQ_STT_MODEL` (default `whisper-large-v3-turbo`), optional `GROQ_STT_LANGUAGE`.
   - `whisperPrompt(customers, items)` returns a short Latin-script vocabulary line ("Lakshmi akka, Ponni arisi, …,
     rendu kilo, udhaar"), clipped to Whisper's 224-token prompt limit (about 800 characters).
   - `callGroqWhisper({ audioBase64, mimeType, customers, items, fetch, timeoutMs })` POSTs multipart to
     `https://api.groq.com/openai/v1/audio/transcriptions` (`model`, `prompt`, `response_format=json`,
     `temperature=0`, file `clip.webm|ogg|m4a` by mime type) and returns `transcript`. It throws on a non-2xx or a timeout.
3. `server.js` `/api/transcribe-parse` (same request and response shape, so old phones keep working):
   - `STT_PROVIDER` resolves to `gemini` if `GEMINI_API_KEY` is set, or to `groq` if that is chosen and `GROQ_API_KEY` is set.
     Otherwise the route returns 503.
   - groq path: Whisper gives the transcript. If Gemini is on, `callGemini(transcript)` parses it and the response is
     `{ ...parse, transcript, source: 'groq-whisper' }`. With no Gemini key, the response is `{ transcript, source:
     'groq-whisper', intent: null }` and the phone parses the text itself.
   - It keeps the shared `llmLimiter`, the 1.5 MB cap and "bodies are never logged".
   - `/api/health` adds `stt: 'gemini' | 'groq' | 'off'`.

### Phone
4. New `public/js/app/cloud-voice.js` (no DOM; dependencies injected, so it is testable under `node --test`):
   - `wantsCloud({ engineMode, wasAuto, chromeText, alts, state })` is the routing rule. In a yes/no mode
     (`YES_NO_MODES`), or in the auto reply window, it returns false when `chooseInput` + `parseRules` (with
     `expectYesNo`) gives confirm / deny / cancel, and true otherwise. Everything else returns true.
   - `createCloudVoice({ api, getState, available, budgetMs = 3000, now, connection, onSlow })` →
     `resolve({ blob, chromeText, alts })` → `{ text, parsed|null, engine: 'gemini-audio'|'groq-whisper'|'chrome',
     latencyMs, fellBack }`.
     - It races `api.transcribe` against `budgetMs`. On a late cloud reply: if Chrome's text is confident
       (`isConfident(parseRules(...))`, and not a bare `name`), it uses Chrome. Otherwise it calls `onSlow` and waits.
     - A cloud null or empty transcript falls back to Chrome's text.
     - It reuses the hybrid parser's skip policy: 2 failures in a row, or 2G, skip the cloud for 5 min. Extract
       `FAILS_TO_SKIP` / `SKIP_MS` / `SLOW_TYPES` and the counter from `public/js/app/parse.js` into a small shared
       `createSkipPolicy` (same file or `core/policy.js`), so both use one rule. `skipping()` feeds Settings.
   - `available()` = `llm.stt !== 'off'` && `settings.voiceEngine !== 'phone'` && `navigator.onLine` && not skipping.
5. `public/js/app.js` voice wiring (replaces the `isLowConfidence` branch in `onFinal` and the
   `retryClipNext` / `clipOnly` dance):
   - `startListening`: when `cloud.available()`, start the clip for every press (any engine mode), plus the recogniser
     unless `clipMode === 'retry'` (clip only, with the existing 7 s/15 s caps). The auto reply window also records a
     clip in concurrent mode, so an unclear "sari" can still go to the cloud.
   - `onFinal` / clip-only stop: `wantsCloud(...)` ? `await cloud.resolve(...)` : Chrome. Show the chosen
     transcript in `#transcript`. In idle mode, pass `parsed` (a cloud command parse). In mid-dialogue modes,
     pass the transcript text only, so the engine's dialogue logic parses it as today.
     Pass `voice: { engine, latencyMs, fellBack }` through the runner.
   - When the cloud is not available, today's behaviour stays: Chrome first, the low-confidence clip fallback, and
     retry mode. That keeps "Phone first" and no-key demo mode unchanged.
6. `public/js/engine.js`: add `'groq-whisper': 'groq-whisper'` to the `PARSER` map so `entries.parser` (a free-text
   column that already syncs, so no migration) records which ear produced each saved entry.
7. `public/js/app/record-command.js`: accept `voice` in `RunOptions`. The pilot `command` event keeps
   `engine` / `latencyMs` / `fellBack` on the phone only (like reminder events: `toRow` drops them, so the events
   table is unchanged and needs no migration). Add them to the missed log entry too.
8. `public/js/metrics.js`: add `byParser`: for each `entries.parser` value, the count and the first-time / corrected /
   undone rates. This is computed from synced entries, so the admin page sees Gemini vs Chrome-rules vs Groq accuracy per shop.
   It also gives the phone-side median cloud latency and fallback rate from command events (for Settings).
9. Settings (`public/js/ui/screens/settings.js`, `data.js` `DEVICE_SETTINGS`):
   - New phone-only setting `voiceEngine`: `'cloud'` (default) "Accurate (online)" / `'phone'` "Phone first (less data)".
     It is shown only when the server's `stt !== 'off'`.
   - A line under it shows the engine ("Gemini audio" / "Groq Whisper"), "skipping: slow internet" when skipping,
     and the median latency.
10. Housekeeping:
    - Add `app/cloud-voice.js` to `SHELL` in `public/sw.js`, bump `CACHE` to `bolkhata-shell-v16`, and add the new
      modules to `tsconfig.json`.
    - Update `.env.example` (`GEMINI_AUDIO_MODEL`, `STT_PROVIDER`, `GROQ_API_KEY`, `GROQ_STT_MODEL`, `GROQ_STT_LANGUAGE`),
      `render.yaml` if it lists env vars, `CLAUDE.md` (Architecture + Env), `README.md` (voice section) and
      `docs/pilot-handbook.md` (the Voice engine setting, what to tell a shop on bad data).
    - Save this design as `docs/superpowers/specs/2026-12-13-cloud-voice-design.md` and the task list as
      `docs/superpowers/plans/2026-12-13-cloud-voice.md`, per repo convention.
    - No new user-facing replies are expected. If any are added, they need en/ta/hi in `replies.js`.

## Tests (TDD, `node --test`)
- `tests/gemini-audio.test.js`: `thinkingBudget: 0` and `GEMINI_AUDIO_MODEL` appear in the request.
- New `tests/groq.test.js` (fake fetch): multipart fields (model, prompt, response_format, file name by mime type);
  the prompt is clipped to the limit; a timeout or non-2xx throws.
- `tests/server.test.js`: with `STT_PROVIDER=groq`, the route returns Whisper's transcript plus the Gemini parse, or
  `intent: null` without a Gemini key. It returns 503 with no keys, and `/api/health` reports `stt`.
- New `tests/cloud-voice.test.js`: routing (a clear yes stays on Chrome; an unclear yes, an idle command and a
  mid-dialogue answer go to the cloud). The budget race: cloud in time → cloud; late + Chrome confident → Chrome;
  late + Chrome unsure → `onSlow` then the cloud. A null cloud reply falls back to Chrome. Two failures → skipping for
  5 min, and 2G → skip. `voiceEngine: 'phone'` → never the cloud.
- `tests/parse` / policy tests stay green after the skip-policy extraction.
- `tests/engine.test.js`: an entry saved from a `groq-whisper` parse records `parser: 'groq-whisper'`, and the final
  balance is checked.
- `tests/metrics.test.js`: `byParser` rates. `tests/record-command.test.js`: `voice` lands on the phone-only command event.
- `tests/sw.test.js` passes with the new module in `SHELL`.

## Verification
1. `npm test`, `npm run typecheck`, `npm run eval -- --check` (the parser is unchanged, so the baseline must hold).
2. With no keys: `npm run smoke` on this branch and on `main`, then diff the JSON. Demo-mode replies and balances
   must be identical, which proves the Chrome path is untouched when the cloud is off.
3. Locally with `GEMINI_API_KEY`: `node server.js`, then POST a recorded webm to `/api/transcribe-parse` with `curl`.
   Check the transcript, the parse and the latency in the access log, and that `/api/health` shows `stt: 'gemini'`.
   Repeat with `STT_PROVIDER=groq` and `GROQ_API_KEY`. Groq's host isn't reachable from this sandbox, so do that
   check on your machine or on Render.
4. On Render (you set `GEMINI_API_KEY`, optionally `STT_PROVIDER` / `GROQ_API_KEY`), use a phone to run rows 1–12 of
   `docs/superpowers/spikes/2026-12-10-field-test.md`, plus a misheard-name command that Chrome used to accept.
   Confirm the read-back uses the cloud transcript, that "sari" still answers instantly, that airplane mode falls back
   to Chrome or typing, and that Settings → "Phone first" restores today's behaviour.
5. After a week of pilot use, compare `byParser` corrected/undone rates on the admin page to decide whether Groq or
   Gemini stays the default.

## Risks / open notes
- Whisper on Tanglish may write Tamil script or translate to English. The rules already transliterate native script,
  and `GROQ_STT_LANGUAGE` is there to tune it. Gemini stays the default until the metrics say otherwise.
- Every command now costs one cloud call (still small: a 5 s clip is about 160 audio tokens). The shared
  `LLM_RATE_LIMIT` (600 per IP per 15 min) still caps it, and a 429 falls back to Chrome silently.

## Implementation notes
- The recogniser can fail with `audio-capture` before the clip's `getUserMedia` has resolved. The app keeps the
  clip's start promise (`clipReady`) and hands over to clip-only when it opens. A stop that comes before the mic is
  open waits for it, so the recorder is never left running.
- Browser-checked with a fake recogniser and a stubbed `/api/transcribe-parse`: the cloud wins over a misheard
  Chrome transcript; "sari" saves on Chrome; a late cloud falls back to Chrome at 3 s; a cloud failure falls back too;
  `audio-capture` hands over to clip-only; retry-mode phones record the clip only; "Phone first" sends no clip; and
  the 6 s reply window answers on Chrome.
