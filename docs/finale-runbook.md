# Finale runbook (Sun 13 Dec 2026)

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
- Rule parser, offline, no AI key: **99.1% of 215 golden commands** exactly right (intent, customer, items, amount),
  **95.7% on a held-out set** written before tuning. Native Tamil / Devanagari script: **38.5% → 100%**.
- 340+ automated tests; every voice flow checks its final balance; a browser smoke diff proves replies are unchanged.
- Gemini is optional: about ₹0.01–0.05 a command, a 6 s timeout, and the rules take over on any failure.

## Known gaps (say them before a mentor finds them)
- Grams said for an item priced per packet ("200 grams butter") are not converted; the ₹3,000 double check catches
  the large total.
- "yes do it": "do" is also Hindi for two, so it is read as a number. Plain "yes" works.
- Queue voice commands come through the earpiece; the big mic button is on Home only.
- Learned customer words stay on the phone they were taught on (no database column yet; a migration needs approval).
