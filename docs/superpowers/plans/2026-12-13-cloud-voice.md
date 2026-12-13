# Cloud voice: implementation plan (2026-12-13)

Design: [`../specs/2026-12-13-cloud-voice-design.md`](../specs/2026-12-13-cloud-voice-design.md).

- [x] **Server, Gemini:** `GEMINI_AUDIO_MODEL`; `thinkingFor(model)` sends `thinkingBudget: 0` to Flash models (text and audio).
- [x] **Server, Groq:** `server/groq.js`: `whisperPrompt` (Latin names and items, at most 800 characters), `clipName`,
  `callGroqWhisper` (multipart, bearer key, 6 s timeout). Test: `tests/groq.test.js`.
- [x] **Server, switch:** `server/stt.js`: `resolveStt` and `transcribeClip`. `server.js` routes `/api/transcribe-parse`
  through it, `/api/health` reports `stt`, and the startup line names the voice provider. Tests: `tests/groq.test.js`, `tests/server.test.js`.
- [x] **Phone, skip policy:** `createSkipPolicy` extracted from `app/parse.js` (no behaviour change).
- [x] **Phone, cloud voice:** `app/cloud-voice.js` (`wantsCloud`, `createCloudVoice`). Test: `tests/cloud-voice.test.js`
  (routing, budget race, fallbacks, skip, the Groq ear label, saved balance).
- [x] **Phone, wiring:** `app.js`: cloud-first presses, clip-only on retry phones, the reply window records a clip,
  `audio-capture` hands over to the clip, and the old Chrome-first path is kept for "Phone first" and for no key.
- [x] **Labels and metrics:** `engine.js` `PARSER` adds `groq-whisper`; command events and the missed log keep the ear
  (phone only); `metrics.js` `byParser` and `voiceStats`; the admin "By ear" table.
- [x] **Settings:** phone-only `voiceEngine` (Hearing: Accurate / Phone first), shown only with a cloud ear, plus a team note with stats.
- [x] **Housekeeping:** `sw.js` `SHELL` + `CACHE` v16, `tsconfig.json`, `.env.example`, README, CLAUDE.md, pilot handbook.
- [x] **Verify:** `npm test`, `npm run typecheck`, `npm run eval -- --check`; the no-key smoke run matches the base
  commit (only a random UUID differs); a browser check with a fake recogniser covers each voice path.
- [ ] **On Render:** set `GEMINI_API_KEY` (optionally `STT_PROVIDER=groq` + `GROQ_API_KEY`) and run the field-test
  rows on a phone.
- [ ] **After a week of pilot use:** compare correction rates by ear on the admin page and pick the default ear.
