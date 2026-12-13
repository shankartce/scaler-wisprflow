# Chat UX: design

- **Status:** approved 2026-12-13 (plan mode)
- **Plan:** docs/superpowers/plans/2026-12-13-chat-ux.md

## Context
Today the home screen is a dashboard: one reply card that is replaced on every turn, a big mic, a transcript line,
the tiles, Munshi's brief, the last 5 entries and "Try saying" chips. The owner can't see the back-and-forth, so it
doesn't feel like talking to an assistant. The user wants it to feel like ChatGPT or Gemini: a conversation where
Munshi visibly listens, thinks and replies, plus a voice mode like ChatGPT Voice.

**Decisions (asked 2026-12-13):**
- **Home:** the whole home screen becomes the chat thread plus a bottom composer. Each day opens with a Munshi
  message that carries today's tiles and the chase list. The "Last 5 entries" list moves to the Customers tab.
- **Voice:** both. The composer mic streams your words in as a chat bubble, and a separate voice-mode button opens a
  full-screen ChatGPT-style overlay (orb, live captions, big Yes/No).
- **History:** today's thread is kept on this phone only (it survives reloads and starts fresh each morning). It is
  never synced and needs no migration.
- **Feel:** typing dots while thinking, rich cards inside bubbles, and a Munshi avatar with a time-of-day greeting.
  There is no word-by-word reveal.

**Outcome:** every reply, balance, saved entry and metric stays exactly as it is. Only the presentation changes.

## Rules this round keeps (and the one it changes)
- **Kept:** push-to-talk plus one 6 s reply window. The overlay is *not* always listening: the orb is a tap-to-talk
  button and reopens only for the existing reply window. Every other invariant is kept: confirm before save,
  `#typein` stays `type="text"`, reminders only on a tap, and no engine, parser or `replies.js` text change except
  the new greeting keys.
- **Changed (your approval of this plan approves it):** CLAUDE.md says "The app gets polish only: no 3D and no new
  runtime JavaScript beyond icon and illustration strings." This round adds app modules (a chat log, chat views and
  the overlay). There is still no build step and no npm dependency. All motion is CSS inside
  `prefers-reduced-motion: no-preference`, and there is no 3D.

## Design

### Thread model: `public/js/app/chat-log.js` (new, phone-only)
- **Factory:** `createChatLog({ storage, now })`, modelled on `public/js/missed.js` (injected storage, which falls
  back to memory if storage throws).
- **Storage:** key `bolkhata.chat` (the old prefix on purpose, per Naming). It holds `{ day: 'YYYY-MM-DD' (local),
  messages: [...] }`.
- **Message:** `{ id, role: 'owner'|'munshi', ts, text?, source?, reply? }`. `reply` is a trimmed copy of the engine
  reply: status, text, en, lang, mode, draft, list, link, links, chips, editable, and the entry id.
- **API:**
  - `addOwner(text, source)` and `addMunshi(reply)`;
  - `list()`;
  - `settle(id, outcome)`, which marks an older pending bubble as answered;
  - `rollover()`, which clears the thread when the local day has changed.
- **Cap:** 200 messages; the view renders the newest 60 behind an "Earlier today" fold.
- **Never synced:** the log is not added to `DEVICE_SETTINGS` or to `sync.js`.

### Views: `public/js/ui/views/chat.js` (new, pure; every user value goes through `esc`)
- **`dayCard(store, now, lang)`:** the first Munshi message, computed live (not stored), so its numbers stay current.
  It holds:
  - the greeting (morning / afternoon / evening);
  - the three tiles, which keep the ids `#today-credit`, `#today-collected` and `#total-due`;
  - the current `chaseCard` content from `home.js`, including `#brief-remind`.

  In a pilot shop that has not finished setup, `setupCard` renders here instead.
- **`ownerBubble(msg)`:** right-aligned, with a small source icon (mic, earpiece, Wispr, typed or chip).
- **`munshiBubble(msg, { live })`:** left-aligned with the avatar. Its body is today's `replyCard` content
  (`ui/views/reply.js`) moved inside the bubble:
  - the draft bill table, lists, WhatsApp buttons and fix-it chips render as cards;
  - Yes / No / Cancel become quick-reply chips under the bubble.
- **Only the newest bubble is `live`.** It alone carries `id="reply"`, `data-status`, `#reply-text`, the action
  buttons, Undo and the edit box. Older bubbles render without buttons and show a muted "Saved ✓", "Cancelled" or
  "Answered" tag, so an old Yes can never be tapped.
- **Restored threads:** after a reload, a restored pending bubble whose engine dialogue is gone shows "Ask again" and
  has no Yes/No buttons.
- **`typingBubble(state)`:** three animated dots while `micState` is `processing`. When it is `slow`, it shows "Still
  checking… slow internet". The `#mic-label` text stays as it is for screen readers and smoke.
- **`liveTranscriptBubble(text)`:** the owner bubble that grows during `onInterim`. It keeps `id="transcript"`.
- **Empty-thread suggestions:** with no messages yet, the `TRY` chips render as ChatGPT-style starter prompts above
  the composer. The recent-customer chips (`data-prefill`) stay above the composer.

### Home screen: `public/js/ui/views/home.js` (rewritten)
- **`homeView`** renders three parts:
  - the thread: the day card, the messages, then the typing or transcript bubble;
  - the chips row;
  - the composer: `#typein` (`type="text"`), Go, the compact mic button (keeps `id="mic"` and `#mic-label` as visually
    hidden text with a visible icon state) and a new voice-mode button `#voice-mode`.
- **"Start shop day" (`#shopday`)** becomes a chip in the chips row.
- **Kept and reused:** `entryRow` moves to the Customers screen as "Last 5 entries" (`#recent`). `micLabel`, `TRY`,
  `setupCard` and `chaseCard` stay.
- **Layout:** the thread scrolls between the topbar and a sticky composer above the tabs. Add
  `interactive-widget=resizes-content` to the viewport meta in `public/index.html`, so the keyboard doesn't cover the
  composer.
- **Scrolling:** the thread scrolls to the bottom on every new message. With reduced motion off, it uses CSS
  `scroll-behavior` and a fade-in on the newest bubble only.

### Voice mode overlay: `public/js/ui/views/voice.js` (new, pure) and its wiring in `app.js`
- **`voiceView({ micState, replyWindow, mode, speaking, transcript, reply })`:** a full-screen `role="dialog"` with:
  - a close button;
  - a large orb `#orb`, which is the push-to-talk control with the same tap/hold rules as `bindMic`;
  - live captions (what you said, then Munshi's reply text);
  - big Yes / Sari and No buttons in yes/no modes (`YES_NO_MODES`) and Cancel for questions;
  - a status line from `micLabel`.
- **Orb states (CSS only):** idle (breathing), listening (pulse), the reply window (a draining ring for 6 s, reusing
  today's `.window` timing), thinking (a spin) and speaking (a ripple).
- **Speaking state:** set a `speaking` flag around `await speak(reply)` in `showReply`.
- **Microphone:** no `getUserMedia` level metering. Phones with `clipMode: 'retry'` can't share the mic, so the
  animation is state-driven, not driven by sound level.
- **Shared thread:** turns made in the overlay go to the same chat log, so closing the overlay shows them in the
  thread.
- **Painting:** `paintMic()` paints both `#mic` and `#orb`. Closing the overlay, switching tabs or pressing Escape
  aborts the recogniser, as the tab switch does today (`app.js:640`).

### Wiring in `public/js/app.js` (composition root only)
- **Command runner hooks** (`createCommandRunner`):
  - `before` calls `chat.addOwner(text, source)`;
  - `onReply` calls `chat.addMunshi(reply)` and settles the previous live pending bubble.
  - Mic error replies also go through `addMunshi`.
- **Rendering:** `lastReply` becomes the newest Munshi message. `renderHome` renders the thread and keeps every
  existing binding: the dictation watcher, `#edit-run`, `[data-chip]`, the delegated
  `[data-say]` / `[data-prefill]` / `[data-open]` handler and `#brief-remind`. `onInterim` updates `#transcript` as
  it does today.
- **Startup:** call `chat.rollover()` at startup, and when the app comes back to the foreground on a new day.
- **Settings:**
  - "Clear Munshi's chat" goes under the existing reset area.
  - The current reset (`app.js:607`, `lastReply = null`) also clears the chat.

### Greeting text (the only new reply strings)
- Add `greet_morning`, `greet_afternoon` and `greet_evening` to `public/js/replies.js` in en, ta and hi, for example
  "Good morning! Here's today so far." These go only in the day card and are not spoken on load.
- The landing copy is not changed.

### Avatar and styles
- **Avatar:** an `ICONS.munshi` avatar string in `public/js/ui/icons.js`, made from the existing logo SVG. The 25 KB
  icon and illustration budget test still has to pass.
- **`public/styles.css`:** add bubble, composer, chip-row, typing-dots, day-card, overlay and orb styles, using the
  current green and cream palette and the rem scale (Large text still works). Bubbles stay at most 85% wide, and at
  360 px there must be no horizontal scroll.

