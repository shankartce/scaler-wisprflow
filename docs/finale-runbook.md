# Finale runbook (Sun 13 Dec 2026)

## The 2–3 minute demo (round 1: 4 min slot; round 2: 6 min with Q&A)
Core task first, then the strongest feature. Reset demo data before each run. Speak each line; tap only where it says
tap. Home is now a chat: what you say appears on the right, Munshi's read-back with the bill on the left. Checked
against the engine on `main` (4473969): every reply and balance below is real.

| # | Say (phone, en-IN or ta-IN) | Screen shows | Speaker says (private read-back) |
|---|---|---|---|
| 1 | "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar" | "…₹147. Total due ₹1,865. Correct?" with the bill | "…₹147. Correct?": **no balance aloud** (point this out: people queue behind her) |
| 2 | "no, milk two" | Re-read: ₹174, total due ₹1,892 | "…₹174. Correct?" Nothing is saved yet |
| 3 | "sari" (with the earpiece, say it **while Munshi is still talking**: barge-in) | "Saved. Lakshmi akka total due ₹1,892." (green) | "Saved." |
| 4 | "Lakshmi akka 20 rupees tomato" → "sari" | "Lakshmi akka, Tomato ₹20, ₹20. Total due ₹1,912." Saved | No price question: loose purchases go in at the rupees said |
| 5 | "Ravi 500 kuduthaan" → "aamaam" | Tamil read-back, saved: balance ₹740 | "Saved. Ravi anna paid ₹500." (in Tamil) |
| 6 | **Strongest feature:** "Munshi, who should I chase today?" | "Chase 3 today: Selvi akka ₹2,450, 20 days; Fatima didi ₹2,100, 11 days; Lakshmi akka ₹1,912, 12 days." | Said in full: the owner asked for it |
| 7 | Tap **Remind these 3** on Munshi's brief → **Send bill** | WhatsApp opens with Selvi akka's itemised bill in Tamil, tone "This week" (Fatima didi and Lakshmi akka get "Gentle") | Nothing is sent without the tap |
| 8 | (if time) "today's slips" / "inniku bill anuppu" → **Send slip** | "2 customers today. Opening their slips: tap Send for each." Lakshmi akka's slip, in Tamil: 2 kilo Ponni rice ₹120, 2 packets Aavin milk ₹54, Tomato ₹20, balance ₹1,912, "if anything is wrong, tell us today" | Answers Abdul Kader's ₹200 dispute (deck slide 5): checked the same day |

One line to open with: "Kirana owners lose udhaar entries in the rush because their hands are busy. Munshi lets them
say it, hears it back, and saves only on a spoken yes."

Spares, if a mentor wants more:
- **Voice mode:** the round button beside the mic opens a full-screen orb with live captions and big Yes / No buttons.
- **Day's rate:** "today rate tomato 40, onion 35" → "New rates: Tomato ₹40, Onion ₹35. Correct?" → "sari" saves both.
- **Hindi + Wispr Flow (laptop):** dictate "Fatima didi ko do packet doodh udhaar" → "haan kar do". Read back in
  Hindi (₹54, total due ₹2,154), saved on "haan kar do".

## Mentor questions: straight answers
- **What did you build yourselves?** The rule parser and the native-script sound matcher, the dialogue engine with all
  money maths (corrections, duplicate guard, loose ₹ purchases, the ₹3,000 check), the Collections Copilot and
  end-of-day slips, private read-back and barge-in with echo filtering, offline storage and sync, earpiece, voice mode
  and Wispr Flow modes, and the 224-command eval. Rented: cloud hearing (Gemini audio, or Groq Whisper as a switch),
  Chrome speech recognition, speechSynthesis, wa.me, Supabase.
- **What if the voice or AI service fails?** Cloud hearing slow (over 3 s), failing or offline: Chrome's own
  transcript answers, and the rule parser understands it with no key. After 2 Gemini failures or on 2G, Gemini is
  skipped for 5 minutes. A clear "sari" / "no" never waits for the cloud. Chrome speech down: type, tap a chip, or
  dictate with Wispr Flow into the same box. No network: entries save on the phone and sync later.
- **Who is your user?** A Tamil Nadu kirana owner, 30–60, giving monthly credit to 30–60 regular households, who types
  slowly and speaks Tamil-English mixed (Hindi too near Hosur). Five owners we spoke to lose ₹2,500–6,500 a month each
  to 2–6 missed entries a day (deck slides 4–5). The customer never installs anything; they get a WhatsApp bill.
- **Why voice?** At the moment of credit the owner's hands are weighing rice and their eyes are on the customer; the
  customer is already saying the items aloud. Kavitha in Trichy installed Khatabook and stopped: she can't type Tamil
  brand names in the rush.
- **Isn't speaking the balance aloud a privacy problem?** It was; now the speaker never says a running balance. The
  screen shows it, and the earpiece speaks it in full.
- **What don't you know?** Whether owners will speak in front of customers, real-shop accuracy, willingness to pay,
  and whether barge-in works on a phone's speaker (not yet tested on Android). The pilot measures each one (deck
  slide 22).

## Before the evaluation (10 minutes ahead)
1. Open https://bolkhata-u3w6.onrender.com/api/health. Render's free tier sleeps, so the first load can take about 50 s.
   Check `"llm": "gemini"` (the key is set) and `"version"` is the latest deploy.
2. Open `/app` on the demo phone (Android Chrome) and on the laptop. Settings → **Reset demo data**.
3. Settings → Speech recognition: **en-IN** for English-speaking mentors, **ta-IN** / **hi-IN** for Tamil / Hindi
   (yes/no in any language works in all three).
4. Settings → Voice: "Listen for sari / no after a question" **on**, so a mentor can answer hands-free. Leave
   "Answer while Munshi is speaking" **off** on the speaker (untested on Android); with the earpiece it is always on.
5. Headphones with a mic help in a noisy hall. The mic is push-to-talk: hold the big button (space bar on a laptop).

**If Render or the Wi-Fi is down:** on the laptop, run `node server.js` and open http://localhost:3000/app. The phone can
reach the laptop over a hotspot. With no Gemini key everything still works on the rule parser (Settings → Voice understanding → For the Munshi team shows which parser is on).

## Between mentors
- Settings → **Reset demo data** (Lakshmi akka back to ₹1,718).
- Settings → **Not understood**: anything a mentor said that failed is listed. Tap **Copy**, paste it into
  `eval/golden/` with the expected answer, fix it, and run `npm test && npm run eval`.

## Mentor card: things to try, off script
| Try | What should happen |
|---|---|
| "Lakshmi akka, two kilo rice and one milk, on credit" | Read back with ₹147 and the new total; saved only after "yes" / "sari" / "haan" / "ok" |
| Say **"Yes"** with the recogniser on Tamil or Hindi | Still a yes (Chrome writes it as "எஸ்" / "यस"); "theek hai", "sari sari", "aamaam" too |
| "Cancel last entry", then mumble something | "Say yes to go ahead, or no to cancel." Nothing changes until a clear yes or no |
| "Ravi gave two fifty" / "Ravi ne saade teen sau diye" | ₹250 / ₹350 payment read back with the balance |
| "rice price 65", then "Lakshmi akka two kilo rice" | Old → new price confirmed by voice, then ₹130 on the bill |
| "Lakshmi akka account kaatu" / "who should I chase today?" | The balance is spoken and her page opens / the top 3 to collect from, with reasons |
| "Lakshmi akka 20 rupees jeera" (an item not on the list) | "Jeera ₹20, ₹20." No price question; jeera joins the list unpriced after the yes |
| "Lakshmi akka two kilo rice" twice, "sari" both times | The second asks "…already has this same entry from a moment ago. Save it again?" |

## Numbers to quote
- Rule parser, offline, no AI key: **99.6% of 224 golden commands** exactly right (intent, customer, items, amount),
  **97.8% on a held-out set** written before tuning. Native Tamil / Devanagari script: **38.5% → 100%**.
- 377 automated tests; every voice flow checks its final balance; a browser smoke diff proves replies are unchanged.
- Gemini is optional: about ₹0.01–0.05 a command, a 6 s timeout, and the rules take over on any failure.

## Known gaps (say them before a mentor finds them)
- Items have no pack size, so "200 grams butter" asks "How many packets?" rather than converting (fixed 13 Dec from
  pricing 200 packets). A pack-size column needs a migration.
- The last held-out miss is the same case: "Ravi anna 200 grams butter" expects 0.2 packets at the parse level.
- Queue voice commands come through the earpiece; the big mic button is on Home only.
- Barge-in on the phone's speaker is not yet tested on Android (Chrome may hear Munshi's own voice), so it is on only
  with the earpiece by default. Munshi ignores its own words, and its "Correct?" never saves an entry.
- "Today's slips" appears on Home from 6 PM; before that, say "today's slips".
- Learned customer words stay on the phone they were taught on (no database column yet; a migration needs approval).
