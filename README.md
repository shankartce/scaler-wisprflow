# Munshi — the voice accountant at the kirana counter

> Speak the udhaar. Hear it read back. Confirm without touching the phone. Then let Munshi tell you who to collect from.

Kirana owners lose money because credit entries get skipped during the rush: hands are busy
weighing rice, eyes are on the customer. Munshi lets the owner **say** the entry in mixed
Tamil / Hindi / English ("Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar"), hears it
read back with the new total, and saves only after a spoken "sari" / "haan" / "ok".

**Live demo:** https://bolkhata-u3w6.onrender.com/app, with the story and pilot sign-up at
https://bolkhata-u3w6.onrender.com (free tier: the first load can take ~50 s while it wakes up)

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000/app** for the ledger (http://localhost:3000 is the landing page). No keys, no `.env`
and no database are needed. All data lives in the browser's localStorage, and the app starts with 5 demo customers
and 15 priced items.

Without Docker: `node server.js` (Node 18+, zero npm dependencies). Tests: `npm test`.

> The microphone needs **Chrome** (Android or desktop) and a page served from `localhost` or HTTPS.
> Every command can also be typed in the "Message Munshi…" box at the bottom of the chat or tapped from the
> "Try saying" chips above it, so the full flow can be judged without a mic.

Home is a chat with Munshi. Each day opens with Munshi's message: a greeting, today's numbers and who to collect from.
What you say shows on the right, and Munshi's read-back, with the bill and the Yes / No buttons, shows on the left.
Today's thread stays on the phone (never synced) and starts fresh the next morning. The round button beside the mic
opens **voice mode**: a full-screen orb with live captions and big Yes / No buttons. Like the mic, it is
push-to-talk: it listens once when opened, and again only for the 6 s reply window after a question.

### Optional: Gemini parsing

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | *(empty)* | When set, transcripts are parsed by Gemini into JSON. When empty, the built-in rule parser is used (Settings → Voice understanding → For the Munshi team says which). |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model name. |
| `STT_PROVIDER` | `gemini` | Cloud voice: `gemini` (Gemini audio hears and parses the clip) or `groq` (Groq Whisper transcribes, Gemini parses the text). |
| `GEMINI_AUDIO_MODEL` | `GEMINI_MODEL` | The Gemini model that hears clips. Flash models run with no "thinking", for speed. |
| `GROQ_API_KEY`, `GROQ_STT_MODEL`, `GROQ_STT_LANGUAGE` | *(empty)*, `whisper-large-v3-turbo`, *(auto)* | Groq Whisper, for `STT_PROVIDER=groq`. |
| `PORT` | `3000` | HTTP port. |

Copy `.env.example` to `.env`, or run `GEMINI_API_KEY=... docker compose up`. If Gemini is slow
(more than 6 s), errors or runs out of quota, the app silently falls back to the rule parser.
**The LLM never does price maths**: it only returns `{intent, customer, items:[{name, qty, unit}], amount, confidence}`,
and all totals are calculated in code from the shop's own price list.

## Install it on a phone

Munshi is an installable web app (no Play Store). It opens full screen from its own icon and works offline once
it has loaded.

- **Android (Chrome):** open the landing page or `/app` and tap **Install Munshi** (also in **Settings → App**),
  or use Chrome's ⋮ menu → **Install app**. Long-press the icon for the **New entry** and **Customers** shortcuts.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**. The app shows the same steps.

An installed copy always opens the ledger, even one installed before the landing page moved the app to `/app`.

## The voice commands (demo script)

| # | Say | Munshi replies |
|---|---|---|
| 1 | "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar" | "Lakshmi akka, 2 kilo Ponni rice, 1 Aavin milk, ₹147. Total due ₹1,865. Correct?" (yellow) |
| 2–3 | "sari" / "haan" / "ok", or a correction: "no, milk two" | Saved (green), or the entry is re-read with the change. Nothing saves without confirmation. |
| 4 | "Ravi 500 kuduthaan" / "Ravi paid 500 cash" | "Ravi anna ₹500 கொடுத்தார். பாக்கி ₹740. சரியா?" |
| 5 | "Who owes more than two thousand?" / "Lakshmi akka evvalavu baaki?" | Spoken answer plus an on-screen list |
| 6 | "Cancel last entry" / "last entry delete pannu" | Reads back the entry, removes it on "sari" |
| 7 | "Send reminder to Lakshmi akka" | Opens WhatsApp (wa.me) with an itemised bill in the customer's language |
| 8 | "Munshi, who should I chase today?" / "yaar kitta baaki kekkanum" / "aaj kisse paise maangne hain" | "Chase 3 today: Selvi akka ₹2,450, 20 days; Fatima didi ₹2,100, 11 days; Lakshmi akka ₹1,718, 12 days." Then tap **Remind these 3** on Munshi's brief: the reminder queue opens with each customer's tone |
| 9 | "Lakshmi akka account kaatu" / "open Ravi anna" / "Fatima didi ka khata dikhao" | "Lakshmi akka owes ₹1,718." and the customer's page opens |
| 10 | "rice price 65" / "arisi vilai 62" / "chawal ka rate 70" | "Ponni rice: ₹60 to ₹65 per kilo. Correct?" Saved to the price list only on a yes |
| 11 | In the reminder queue (earpiece): "next" / "adutha" / "agla", "back", "send" | Moves through the queue and says who is next; "send" lights up **Send bill**. WhatsApp still opens only on a tap |
| 12 | "Lakshmi akka 20 rupees jeera" / "bees rupaye ka tamatar" / "20 rupaikku thakkali" | "Lakshmi akka, Jeera ₹20, ₹20. Total due ₹1,738. Correct?" No price question, even for an item not on the list |
| 13 | "today rate tomato 40, onion 35" / "inniku vilai thakkali 40 vengayam 35" / "aaj ka bhav tamatar 40 pyaaz 35" | "New rates: Tomato ₹40, Onion ₹35. Correct?" All saved on one yes |
| 14 | "today's slips" / "inniku bill anuppu" / "aaj ke bill bhejo" (or **Send today's slips** on Home after 6 PM) | Opens a queue of everyone served today, each with an itemised slip; **Send slip** opens WhatsApp on a tap |

Edge cases that are handled:

- **Misheard name**: "Lechumi akka …" → Lakshmi akka (phonetic + edit-distance fuzzy match; honorifics ignored, but used to break ties).
- **Two matches**: "Lakshmi one kilo sugar" → "Lakshmi akka or Lakshmi Murugan?"
- **Unknown customer**: "Selvam two kilo atta udhaar" → "New customer Selvam. Add?" → the phone number is taken by voice.
- **Unknown item**: "… half kilo kadalai paruppu" → "Price for Kadalai Paruppu, per kilo?" → "120" saves it to the price list.
- **Large entry**: anything above ₹3,000 needs a second "That is large. Confirm?"
- **Same entry twice**: the same customer, items and amount confirmed again within 2 minutes asks "Lakshmi akka already
  has this same entry from a moment ago. Save it again?" (owners repeat themselves when unsure the first save worked).
- **Grams of a packet item**: "200 grams butter" for an item sold per packet asks "Amul butter is sold per packet. How
  many packets?" instead of pricing 200 packets (items carry no pack size, so Munshi never guesses).
- **Yes, do it**: at "Correct?", "yes do it" / "haan kar do" / "ok go ahead" / "sari pannunga" is a yes ("do" is also
  Hindi for two, so this applies only while Munshi waits for a yes or no).
- **Slow network**: after two Gemini failures in a row, or on 2G, Munshi skips Gemini for 5 minutes and answers from the
  rules at once.
- **Not understood**: an empty transcript or confidence below 0.7 gets "Sorry, say again?". On the second failure the transcript is shown as editable text with tap-to-fix suggestion chips.
- **Units**: a quantity without a unit uses the item's default unit, and grams, ml and dozens are converted.
- **Numbers in three languages**: rendu / do / two, arai / aadha / half, dedh, saade teen, ainooru, hazaar…
- **Native script**: Chrome's ta-IN / hi-IN recognisers return Tamil / Devanagari text, which is transliterated before parsing.
  Transliteration spells words as written, not spoken ("कितना" → kitanaa, "பாக்கெட்" → paakked), so a sound-key matcher
  maps each unknown word to the parser's vocabulary (long vowels collapsed, voiced = voiceless, dropped vowels ignored),
  only when the closest candidates agree in meaning and never for a word that looks like a customer or item name.
  Tamil case endings are split off ("akkaavukku" → akkaa ku, "rendaayiraththukku" → 2000).
- **Every way of saying yes**: yes / sari / haan / ok / theek hai / aamaam / saringka / "yes boss" / "sari sari sari", and the
  same words in Tamil or Devanagari script (Chrome writes an English "yes" as "எஸ்" or "यस"). A reply Munshi can't read at
  "Correct?" asks "Say yes to go ahead, or no to cancel." It never cancels and never saves on an unclear reply.
- **Learns the shop's words**: when a misheard word is fixed with a tap-to-fix chip and the entry is confirmed, Munshi
  says "I will remember "lukku" means Lakshmi akka." and matches it from then on, offline (at most 10 per customer or
  item, never a word that already means someone else; shown with a forget button on the customer's page).
- **Bought by value**: "₹20 jeera", "jeera 20 rupees", "30 rupees ka karuveppilai" record a line at the amount said
  (no quantity, no price list maths). An item not on the list joins it, unpriced, only after the yes. "rice 2 kilo
  120 rupees" still prices the rice from the list.
- **Private read-back**: on the phone's speaker Munshi says the items and the amount but never the running balance
  ("…₹147. Correct?", then "Saved."), so the people behind the customer don't hear it. The screen shows the balance,
  and with the earpiece the full reply is spoken. A balance the owner asks for is still said aloud.
- **Answer while Munshi speaks (barge-in)**: with the earpiece (or Settings → Voice → Answer while Munshi is speaking),
  "sari" during the read-back stops it and saves. Munshi ignores its own words: its "Correct?" never saves an entry.
- **Not understood log**: every "Sorry, say again" is kept on the phone (Settings → Not understood) and copies out as
  eval rows, so a new phrasing becomes a test in minutes.

On screen:

- **Undo**: a saved entry's card has an Undo button. It reads the entry back first ("Delete Lakshmi akka ₹147 credit? Correct?"), so it still needs a Yes.
- **Recent customers**: chips under the mic put "Lakshmi akka " in the command box; type or dictate the rest.
- **Today**: credit given, money collected and the total due.
- **Today's rates**: before the first sale, items whose price the owner changed at least twice in 30 days show as chips
  (Tomato ₹30, Onion ₹40); a tap puts "tomato rate " in the box.
- **Today's slips** (from 6 PM, and when the shop day ends): one itemised WhatsApp per customer who bought or paid today,
  ending "If anything is wrong, please tell us today", so a line is checked the same day, not argued at month end.
- **Munshi's brief** (Collections Copilot, `core/collections.js`): up to three customers with a balance and no payment
  for 7 days, ranked by balance × how overdue they are. Anyone reminded in the last 3 days is left out. Each row says
  why ("20 days · never paid", "40 days since last payment · usually pays in 20 days") and picks a tone: **Gentle**
  for good payers, **This week**, or **Firm** for slow payers and big month-old dues. The tone changes only the closing
  line of the WhatsApp bill. **Remind these N** opens the reminder queue; each bill still goes only on a tap. After
  reminders, the card shows what was collected within 7 days. The ranking is plain code, not an LLM, so it never
  invents an amount.
- **Customers**: search by name, phone digits or a misheard spelling ("lechumi"). Each row says when the customer last paid, and a customer's page shows the balance after every entry.
- **Large text**: Settings → Voice → Large text, for this phone only.

## Measured accuracy (no AI key, offline)

`npm run eval` scores the rule parser against 238 golden commands (`eval/golden/*.jsonl`): the README script, mixed
Tamil/Hindi in Latin script, native Tamil and Devanagari script, off-script English paraphrases, yes/no replies, the
new commands, purchases said by rupee value, and a held-out set written before any tuning. A row counts only if intent, customer, items and amount
are all right.

| Slice | Exact |
|---|---|
| All 238 | 99.6% |
| Held-out (46, never tuned on) | 97.8% |
| Native script (before this work: 38.5%) | 100% |
| Yes / no replies | 100% |

CI fails if any slice falls below `eval/baseline.json`. `node eval/run.mjs --llm http://localhost:3000` also scores
Gemini and the hybrid pick against the same rows. The report with every miss is in `eval/report.md`.

## How it works

```
 Hold mic ─► Web Speech API (en-IN / ta-IN / hi-IN) ─► transcript
                                                         │
                     ┌──────── Gemini (optional, /api/parse) ───┐
                     │                                          ▼
                     └─► rule parser (always available) ─► {intent, customer, items, amount, confidence}
                                                         │
                         engine.js: fuzzy match customer & items, price maths in code,
                         confirm / correct / disambiguate / ask price / ask phone / >₹3000 check
                                                         │
             speechSynthesis read-back + colour card (green saved · yellow waiting · red not understood)
                                                         │
                                 localStorage ledger · wa.me WhatsApp bill
```

| File | What it does |
|---|---|
| `server.js` | Zero-dependency Node server: static files, `/api/health`, `/api/parse` (Gemini proxy, so the key never reaches the browser) |
| `public/js/parser.js` | Rule-based parser: intents, customer phrase, item segments (both "two kilo rice" and "arisi rendu kilo" word orders) |
| `public/js/numbers.js` | Spoken numbers, fractions and units in English, Tamil and Hindi |
| `public/js/match.js` | Phonetic fuzzy matching for names and item aliases |
| `public/js/translit.js` | Tamil / Devanagari → Latin transliteration |
| `public/js/engine.js` | Dialogue state machine and all money maths |
| `public/js/replies.js` | Short replies in English, Tamil and Hindi |
| `public/js/whatsapp.js` | Itemised bill in the customer's language plus the wa.me link |
| `public/js/speech.js` | Push-to-talk recognition, read-back voice selection, beep cue |
| `public/js/app.js` | Screens: Home, Customers, Customer detail, Price list, Settings |
| `tests/` | `node --test` suites for the parser and for every voice flow (final balances checked) |

**Never always-listening.** The mic opens only while the button is held (or the space bar on
desktop), plus one 6-second reply window right after the app asks a question, so the owner can say
"sari" hands-free. That window can be switched off in Settings.

## Pilot mode (50 shops)

The same app runs a real pilot when the server has Supabase settings (see `.env.example`). Without them it stays the
public demo above.

- **Shop sign-in:** shop code + 4-digit PIN (Settings → Shop sign-in). A signed-in phone starts with an empty ledger,
  saves every entry locally first, and syncs to Supabase through an outbox (works offline; the badge shows `n waiting`).
- **Hands-free start:** **Start shop day 🎧** arms the Bluetooth earpiece button (Media Session API). One press listens, the next finishes.
- **Wispr Flow:** text dictated into the command box submits itself after 0.7 s of quiet. Typed text waits for Enter.
- **Cloud voice:** with a key, every spoken command's audio clip goes to `/api/transcribe-parse` (Gemini audio, or Groq
  Whisper with `STT_PROVIDER=groq`) and the cloud transcript is what Munshi hears. Chrome's words show live and answer
  when the cloud takes more than 3 s, fails or the phone is offline; a clear "sari / no" in a yes/no step stays on Chrome.
  Settings → Voice understanding → **Hearing: Phone first** goes back to Chrome first, with the clip sent only when its
  transcript makes no sense. Each entry's `parser` says which ear heard it (`gemini-audio` / `groq-whisper` / `rules` /
  `gemini-text`), and the admin page compares their correction rates.
- **Reminders:** a one-customer-at-a-time queue: a text bill via wa.me, plus an optional TTS voice note shared via Web Share.
- **Setup:** contacts import, an unpriced starter list of ~159 items, and old dues by voice ("Lakshmi akka old balance 1700" → "12 November").
- **Admin** (`/admin`, staff only): create shops, import customers and old dues by CSV, fill prices, weekly check-ins,
  pilot metrics by voice mode, the Wispr dictionary list, and a CSV export.
- Entries are append-only (undo = void), every entry records its `source` and `outcome`, and nothing is sent without a tap.

Field staff guide: [`docs/pilot-handbook.md`](docs/pilot-handbook.md). Database: [`supabase/migrations/001_pilot.sql`](supabase/migrations/001_pilot.sql).
Design: [`docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md`](docs/superpowers/specs/2026-12-07-bolkhata-pilot-design.md).

## If a dependency gets costly or stops working

| Dependency | Cost | If it fails |
|---|---|---|
| Gemini (optional) | Estimate: about ₹0.01 (Flash-Lite) to ₹0.05 (Flash) per command (~1,000 input + 100 output tokens). A clear "sari" / "no" never calls it. With cloud voice each spoken command adds one short audio call (a 5 s clip is about 160 audio tokens). About ₹10–45 per shop per month at 30 commands a day. | Automatic fallback to Chrome's speech recognition and the built-in rule parser, which work with no key and no cost |
| Groq Whisper (optional, `STT_PROVIDER=groq`) | Estimate: about $0.04 per hour of audio (billed at 10 s minimum per clip), so roughly ₹0.01 per command | Gemini audio, or Chrome's own recognition |
| Chrome Web Speech API | Free, in the browser | Type box, editable transcript and tap chips |
| speechSynthesis | Free, on-device voices | Reply is always shown as large text; English voice if no Tamil/Hindi voice is installed |
| WhatsApp wa.me links | Free | Bill text is also shown in the app; reminders are optional |
| localStorage | Free, on-device | "Export backup" in Settings downloads all data as JSON |

## Pitch deck

`docs/Munshi_Pitch_Deck.pdf`
