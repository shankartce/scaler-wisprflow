# Counter friction design: privacy, rush speed, loose ₹ purchases, daily slips

- **Status:** approved 2026-12-13. Plan: `docs/superpowers/plans/2026-12-13-counter-friction.md`.

## Context
Four friction points are likely to show up at a busy Tamil Nadu counter. I checked each against the code on `main` (f961c85):

| Friction | What the code does today (verified) | Root cause |
|---|---|---|
| 1. Privacy | Every read-back and save speaks the running balance on the speaker: "…₹30. Total due ₹1,748. Correct?", "Saved. Lakshmi akka total due ₹1,748." Only the earpiece keeps it private. | One reply string serves both the screen and the speaker (`replies.js` `readback`/`saved`/`paymentReadback`/`paymentSaved`/`openingReadback` include `{total}`). |
| 2. Rush latency | The 6 s "sari" window opens only **after** the whole read-back ends (`app.js` `showReply`: `await speak(reply)`, then `recognizer.start`). A mic, earpiece or orb press already interrupts the speech (`startListening` → `stopSpeaking`). | Speak-then-listen is sequential. The read-back is long (the balance clause adds about 1.5 s). |
| 3. Loose ₹ purchases | **A real bug:** "Lakshmi akka 20 rupees tomato" reads back "1 kilo Tomato, ₹30": the parser returns `amount: 20` plus an item with no qty, and the engine ignores `d.amount` once there are lines (`computeDraft`). "30 rupees jeera" stops at "Price for Jeera, per kilo?". "20 rupaikku jeeragam" parses as the item "rupaikku jeeragam", qty 20. | The parse has one top-level `amount` and no per-item rupee value. An unknown or unpriced item always goes to `askPrice`. |
| 4. Disputes | WhatsApp is used only for the overdue reminder bill (`whatsapp.js` `buildBill`, the reminder queue). A customer sees an itemised list only when chased, often weeks later. | No same-day record reaches the customer. |

**Decisions made (2026-12-13):** speak items and amount only, and speak the balance only through the earpiece. Voice barge-in "sari" during the read-back. Loose ₹ lines plus a day's-rate flow. An end-of-day slip digest, with one tap per customer.

**Invariants kept:** nothing saves without a yes. The LLM still does no price maths. Reminders and slips go only on the owner's tap. Push-to-talk stays, with one bounded reply window. Every reply has en/ta/hi variants. Entries are append-only. No migration.
**Two invariant texts change** (CLAUDE.md is updated with the code): (a) the reply window runs from the start of a yes/no read-back to 6 s after it ends; (b) an LLM item may carry the `amount` the owner *said* for it, which is not computed.

## Step 0: write the design down
Save this design as `docs/superpowers/specs/2026-12-13-counter-friction-design.md` and the task list as `docs/superpowers/plans/2026-12-13-counter-friction.md`. Every step below writes a failing test first, keeps `npm test`, `npm run typecheck` and `npm run eval -- --check` green, and includes a smoke diff of the old and new checkouts (only the intended replies may change).

## Step 1: loose ₹ lines (bug fix first)
- **Parser** (`public/js/parser.js`, `public/js/numbers.js`): bind a rupee amount to the item next to it when that item has no qty. Phrasings: "₹20 jeera", "20 rupees jeera", "jeera 20 rupees", "20 rupees ka jeera", "bees rupaye ka jeera", "20 rupaikku jeeragam" (add `rupaikku/rupaykku/rupayku` as currency words). The output becomes `items[i].amount = 20`, and the top-level `amount` stays null when every amount is bound. A bare "Lakshmi akka 200" (amount only) is unchanged.
- **Engine** (`public/js/engine.js`): a line with `amount` and no qty is an **amount line** `{itemId|null, name, qty:null, unit, price:null, amount}`. It never goes to `askPrice` or `askQty`. `priceLine`/`computeDraft` take its amount as said, and `describeLines` reads it as "Jeera ₹20" (en/ta/hi forms). An unknown name keeps `itemId: null` with a title-cased name. After the yes (in `commit`), it is added to the price list as `priceStatus: 'unconfirmed', price: 0`, only when no item scores above `ITEM_THRESHOLD`, using the store's existing add-item path. Corrections ("no, jeera 30 rupees") update the line through `applyCorrection`. The duplicate guard's `linesKey` includes the amount.
- **LLM** (`server/gemini.js`): the prompt and `sanitize` allow `items[].amount` (the rupees spoken for that item, a number or null). `public/js/adapters/api.js` passes it through unchanged.
- **Display** (`whatsapp.js` `buildBill`/`buildBillSpeech`, the customer detail in `ui/screens/customers.js`): a qty-null line renders as "Jeera ₹20". Confirm that `entries.items` in `001_pilot.sql` is JSON, so a null qty syncs with no migration.
- **Eval**: a new slice `eval/golden/loose.jsonl`. Extend the scorer's item tuple to `[itemId, qty|null, amount?]` in `eval/run.mjs`.
- Tests: `engine.test.js`: "Lakshmi akka 20 rupees tomato" + sari leaves c1 at ₹1738; unknown "jeera" saves with no price question and adds an unconfirmed item; a mixed "rice 2 kilo and 20 rupees tomato" gives ₹140; each × en/ta/hi.

## Step 2: day's rate
- **Several rates in one confirm** (parser `price` intent, engine `priceChange`): "inniku thakkali 40 vengayam 35" / "today tomato 40 onion 35" builds one draft with a list of rates and one read-back, "Tomato ₹30→₹40, Onion ₹40→₹35 per kilo. Correct?", which saves only on a yes. The yes/no handling stays as in `YES_NO_MODES`.
- **"Today's rates" on the day card** (`ui/views/chat.js` day card, a new pure helper in `core/insights.js`): it lists items whose price changed at least twice in the last 30 days (from this phone's price events; check which event `priceChange` logs, and add one if missing). It shows "Tomato ₹30 · Onion ₹40", until the first sale of the day. Tapping one fills the composer with "tomato rate " through `setText`.
- Test that a rate change never changes past entries: lines keep the price they were sold at.

## Step 3: private read-back
- **Replies** (`public/js/replies.js`): add spoken-only variants `readbackSay`, `paymentReadbackSay`, `openingReadbackSay`, `savedSay`, `paymentSavedSay` (en/ta/hi) with no `{total}`. Example: "Lakshmi akka, 2 kilo Ponni rice, ₹120. Correct?" / "Saved." / "Saved. Lakshmi akka paid ₹500."
- **Engine** `reply()`: when a `<key>Say` exists, attach `say: { text, en }`, and `withPrefix` prefixes it too. The screen `text` is unchanged, so the existing reply-text tests and the smoke screen text stay identical.
- **Speech** (`public/js/speech.js` `speak(reply, { full })`): speak `reply.say` unless `full`. `app.js` passes `full: earpiece.armed`. Balance questions, the chase list and the brief are still spoken in full, because the owner asked for them.
- Tests: engine `say` lacks the balance × 3 languages; `speak` picks `say`/`text` with a fake `speechSynthesis`.

## Step 4: barge-in "sari"
- **Spike first (on a real Android phone, about 1 h):** can Chrome's `SpeechRecognition` run while `speechSynthesis` plays on the speaker? Does it cut the speech, and does it hear Munshi's own voice? Write the result in `docs/superpowers/` notes.
- **New pure module** `public/js/app/barge-in.js`: `isEcho(heard, spokenText)` drops a result whose normalised tokens all come from the read-back ("சரியா" ≠ "sari", so the owner's yes survives). `acceptBargeIn(text, mode)` accepts only an explicit yes/no/cancel (the parser's quick yes/no with `expectYesNo`), and anything else is ignored during speech.
- **`app.js` `showReply`**: for a pending reply in `YES_NO_MODES` with `autoListen` on, start the recognizer when speech starts (Chrome ear only; `wantsCloud` already keeps yes/no on Chrome and records no clip). An accepted result calls `stopSpeaking()` and is run through the runner. The window still ends 6 s after the speech ends, and the mic is never left on.
- **If the spike fails** (TTS and the recognizer conflict on the speaker), turn voice barge-in on only while `earpiece.armed`. Otherwise the speed comes from Step 3's shorter read-back plus the press interrupt that already exists, and a Yes tap during the speech (add a test that it saves at once).
- Add `bolkhata.*`-safe metrics: a phone-only `bargeIn` flag on command events, counted in `voiceStats` (`metrics.js`).
- Add `app/barge-in.js` to `SHELL` in `public/sw.js` (bump `CACHE`) and to `tsconfig.json`. Update CLAUDE.md's reply-window invariant.

## Step 5: end-of-day slips
- **New `public/js/core/slips.js`**: `slipCustomers(store, now)` returns customers with a live entry since local midnight, a 10-digit phone, and no `slip_text` event today. `buildSlip(store, customer, now)` (in `whatsapp.js`, reusing its text tables and `rupees`, in the customer's language) produces: "Today (13 Dec): Ponni rice 2 kg ₹120, Jeera ₹20. Paid ₹200. Balance ₹1,838." plus the shop's closing line. Voided entries are excluded.
- **Queue**: generalise the reminder queue state in `app.js` (`reminders` gets `kind: 'reminders' | 'slips'`) and `remindersView`/`bindReminders` (`ui/screens/customers.js`) to show the slip and a "Send on WhatsApp" wa.me button. Track it as a `slip_text` event (customerId kept on the phone only, like reminders; it is not in `REMINDER_EVENTS`, so the Copilot snooze is unaffected). Voice next/back/send works through `queueIntent` unchanged.
- **Entry points**: a day-card chip "Send today's slips (n)" from 6 PM local, or when the owner ends the shop day (`toggleShopDay` disarm). A voice intent `slips` ("today's slips", "inniku bill anuppu", "aaj ke bill bhejo") in `parser.js` opens the queue, like `chase`. The reply strings get en/ta/hi variants.
- Tests: `slips.test.js` (who is listed, voided excluded, sent-today excluded, slip text × 3 languages), a view test for the queue, and an engine/parser test for the intent. Add `core/slips.js` to `SHELL` and `tsconfig.json`.

## Step 6: pilot questions and docs
- `docs/pilot-handbook.md`: week-1 field questions. Speaker or earpiece? Do owners barge in? What share of entries are ₹ lines? How many slips go out per day? Disputes reported at check-ins.
- Update `README.md` (new edge cases, the demo line "₹20 jeera") and `CLAUDE.md` (the amount line, `say`, barge-in, slips, the two invariant texts).

## Critical files
`public/js/parser.js`, `numbers.js`, `engine.js`, `replies.js`, `speech.js`, `app.js`, `whatsapp.js`, `core/insights.js`, new `core/slips.js` and `app/barge-in.js`, `ui/views/chat.js`, `ui/screens/customers.js`, `server/gemini.js`, `public/sw.js`, `tsconfig.json`, `eval/run.mjs`, `eval/golden/loose.jsonl`, `tests/{engine,parser,speech,slips,views}.test.js`.

## Verification
1. `npm test`, `npm run typecheck`, `npm run eval -- --check` (run `--write-baseline` only after the loose slice is reviewed; never tune on `holdout.jsonl`).
2. `npm run smoke` on `main` and on the branch, then diff the JSON. Every seed balance matches. The only changed replies are the "₹ + item" read-backs, and spoken text only (`say`). Screen text is otherwise identical.
3. Manual run with `node server.js` at 412 × 915:
   - "Lakshmi akka 20 rupees tomato", then "sari": the balance is ₹1738.
   - "today tomato 40 onion 35", then "sari".
   - A read-back with the earpiece off says no balance.
   - After 6 PM (fake clock), "Send today's slips" opens the queue, and the wa.me text is itemised.
4. The barge-in spike on an Android phone before Step 4 merges, plus one field check with the speaker at counter noise.
