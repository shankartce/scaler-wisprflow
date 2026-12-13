# Finale runbook (Sun 13 Dec 2026)

## The 2–3 minute demo (round 1: 4 min slot; round 2: 6 min with Q&A)
Core task first, then the strongest feature. Reset demo data before each run. Say each line, don't tap.

| # | Say (phone, ta-IN or en-IN) | What the mentor sees and hears |
|---|---|---|
| 1 | "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar" | Read back: ₹147, total due ₹1,865. Correct? (yellow) |
| 2 | "no, milk two" | Re-read with ₹174: nothing is saved without a yes |
| 3 | "sari" (no tap: the 6 s reply window is listening) | Saved (green). Total due ₹1,892 |
| 4 | "Ravi 500 kuduthaan" → "aamaam" | Read back in Tamil, saved: balance ₹740 |
| 5 | "Munshi, who should I chase today?" | "Chase 3 today: Selvi akka ₹2,450, 20 days; …" with a reason and tone on screen |
| 6 | Tap **Remind these 3** → **Send bill** | WhatsApp opens with Selvi akka's itemised bill in Tamil, tone "This week" (Fatima didi and Lakshmi akka get "Gentle") |
| 7 | (if time) Laptop: Wispr Flow dictates "Fatima didi ko do packet doodh udhaar" → say "haan kar do" | Auto-submits, read back in Hindi, saved on "haan kar do" |

One line to open with: "Kirana owners lose udhaar entries in the rush because their hands are busy. Munshi lets them
say it, hears it back, and saves only on a spoken yes."

## Mentor questions: straight answers
- **What did you build yourselves?** The rule parser and the native-script sound matcher, the dialogue engine with all
  money maths, the Collections Copilot, offline storage and sync, earpiece and Wispr Flow modes, and the 224-command
  eval. Rented: Chrome speech recognition, optional Gemini (JSON only), speechSynthesis, wa.me, Supabase.
- **What if the voice or AI service fails?** Gemini off, slow or out of quota: the rules answer (after 2 failures or on
  2G it is skipped for 5 minutes). Every demo command works with no key. Chrome speech down: type, tap a chip, or
  dictate with Wispr Flow into the same box. No network: entries save on the phone and sync later.
- **Who is your user?** A Tamil Nadu kirana owner, 30–60, giving monthly credit to 20–60 regular households, who types
  slowly and speaks Tamil-English mixed. The customer never installs anything; they get a WhatsApp bill.
- **Why voice?** At the moment of credit the owner's hands are weighing rice and their eyes are on the customer; the
  customer is already saying the items aloud.
- **What don't you know?** Whether owners will speak in front of customers, real-shop accuracy, willingness to pay.
  The pilot measures each one (deck slide 21).

## Before the evaluation (10 minutes ahead)
1. Open https://bolkhata-u3w6.onrender.com/api/health. Render's free tier sleeps, so the first load can take about 50 s.
   Check `"llm": "gemini"` (the key is set) and `"version"` is the latest deploy.
2. Open `/app` on the demo phone (Android Chrome) and on the laptop. Settings → **Reset demo data**.
3. Settings → Speech recognition: **en-IN** for English-speaking mentors, **ta-IN** / **hi-IN** for Tamil / Hindi
   (yes/no in any language works in all three).
4. Settings → Voice: "Listen for sari / no after a question" **on**, so a mentor can answer hands-free.
5. Headphones with a mic help in a noisy hall. The mic is push-to-talk: hold the big button (space bar on a laptop).

**If Render or the Wi-Fi is down:** on the laptop, run `node server.js` and open http://localhost:3000/app. The phone can
reach the laptop over a hotspot. With no Gemini key everything still works on the rule parser (Settings → Voice understanding → For the Munshi team shows which parser is on).

## Between mentors
- Settings → **Reset demo data** (Lakshmi akka back to ₹1,718).
- Settings → **Not understood**: anything a mentor said that failed is listed. Tap **Copy**, paste it into
  `eval/golden/` with the expected answer, fix it, and run `npm test && npm run eval`.

## Mentor card: six things to try, off script
| Try | What should happen |
|---|---|
| "Lakshmi akka, two kilo rice and one milk, on credit" | Read back with ₹147 and the new total; saved only after "yes" / "sari" / "haan" / "ok" |
| Say **"Yes"** with the recogniser on Tamil or Hindi | Still a yes (Chrome writes it as "எஸ்" / "यस"); "theek hai", "sari sari", "aamaam" too |
| "Cancel last entry", then mumble something | "Say yes to go ahead, or no to cancel." Nothing changes until a clear yes or no |
| "Ravi gave two fifty" / "Ravi ne saade teen sau diye" | ₹250 / ₹350 payment read back with the balance |
| "rice price 65", then "Lakshmi akka two kilo rice" | Old → new price confirmed by voice, then ₹130 on the bill |
| "Lakshmi akka account kaatu" / "who should I chase today?" | The balance is spoken and her page opens / the top 3 to collect from, with reasons |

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
- Learned customer words stay on the phone they were taught on (no database column yet; a migration needs approval).
