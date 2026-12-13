# Munshi pilot handbook (field staff)

This handbook covers the 8-week pilot with 50 Tamil Nadu shops: setting up a shop, the owner's daily use,
how each pilot target is measured, and the known limits.
The admin page is at `https://<app>/admin` (staff accounts only). Shops that asked to join from the landing page's
form are listed there under **Pilot sign-ups**, newest first: call them from that list.

## 1. Shop setup checklist (target: under 30 minutes)

**Before the visit (admin page)**
1. Sign in at `/admin` with your staff email and password.
2. **Create shop:** choose a shop code (3–12 letters or digits, for example `murugan12`), a 4-digit PIN, the shop name, the owner name and the language.
   Write the code and PIN on the setup card you leave with the owner.

**At the shop (owner's phone)**
1. The phone needs Android 13 or later with Chrome up to date. Open the app link (`…onrender.com/app`) in Chrome and tap **Install Munshi** in **Settings → App** (or ⋮ → **Install app**). Check that the Munshi icon is on the home screen, and open the app from it from now on.
2. **Pair the Bluetooth earpiece** in Android settings. Play any song to check that the button pauses it.
3. Open Munshi → **Settings → Shop sign-in** → enter the code and PIN. The app restarts empty, in pilot mode.
4. Allow the microphone when asked. In Settings, set **Speech recognition** to Tamil (ta-IN), or to en-IN if the owner mixes in a lot of English.
5. **Home → Set up your shop:**
   - **Pick customers from contacts:** choose the regular credit customers. A trailing "Akka" or "Anna" in a contact name becomes the honorific.
   - **Add starter item list:** about 159 common items, **with no prices**. The first time an item is used, the app asks
     "Price for X, per kilo?" once. You can also fill prices in `/admin` → shop → **Prices**.
6. **Old dues** (one lump per customer, dated by the **oldest unpaid purchase**). Either:
   - Say it: "Lakshmi akka old balance 1700", then answer "since when?" with "12 November" or "3 maasam munnaadi", then "sari"; or
   - In `/admin` → shop → **Customers**, paste lines like `Lakshmi,akka,9876501001,ta,1700,12/11/2026`.
7. **Baseline check-in** in `/admin` → **Check-ins:** typical month-end disputes, plus notes on who gives credit and how the notebook is kept.
8. **Ask:** "Who records udhaar here: only you, or family or staff too?" Write the answer in the baseline notes.
   (The data model supports several phones per shop; the pilot uses one. This answer decides whether multi-user comes next.)
9. **Optional: Wispr Flow** (when the shop has a Pro seat):
   - Install Wispr Flow, sign in, and choose **Tamil** (one language per dictation).
   - Open `/admin` → shop → **Wispr list** → **Copy list**, and add the words to Wispr Flow's dictionary on the phone.
   - Show the owner: tap the command box, dictate with the Wispr bubble, and the command goes in by itself. Say "sari" to Munshi (not to Wispr) to confirm.
10. Do a practice run together: one credit, one payment, one "cancel last entry", one reminder to your own number.

## 2. Daily use (what to teach the owner)

- In the morning: open Munshi and tap **Start shop day** (the button with the earpiece icon). After that, one earpiece press starts listening, and a second press finishes.
- Speak the udhaar while packing. Munshi reads it back. Say **"sari"** to save it, or correct it ("no, milk two").
- Nothing is saved without "sari". Amounts over ₹3,000 need a second "sari".
- Mistakes: say "Cancel last entry", then "sari". The entry is voided, never deleted.
- With no signal, entries are still saved on the phone. The badge shows "n waiting" and they sync later.
- Collections: **Munshi's brief** on Home lists up to three customers to remind today, with a tone (Gentle, This week, Firm).
  The owner can also ask "Munshi, who should I chase today?" ("yaar kitta baaki kekkanum", "aaj kisse paise maangne hain").
  Tap **Remind these 3**, then **Send bill** (and optionally **+ Voice note**) one customer at a time. Nothing is sent
  automatically. Whoever was reminded drops off the brief for 3 days.
- Loose items by value: "Lakshmi akka 20 rupees jeera" is fine; Munshi records ₹20 and never asks a price mid-rush.
- Morning rates: "today rate tomato 40, onion 35", then "sari". Old entries keep the price they were sold at.
- Privacy: on the speaker Munshi does not say the balance. Teach the earpiece for owners who want to hear it.
- In a rush, with the earpiece, the owner can say "sari" while Munshi is still reading back.
- At closing: **Send today's slips** (or "inniku bill anuppu"), then **Send slip** for each customer. Ask customers to
  reply the same day if a line is wrong.
- At night: "Who owes more than two thousand?" → Customers → **Send reminders** for everyone else who owes.

## 3. Pilot targets and how they are measured

All of these appear in `/admin` → shop → **Metrics**, and for every shop at once in **Export metrics CSV**.

| Target | Measure | Where it comes from |
|---|---|---|
| ≥ 80% of credit sales recorded | `recorded_rate` = Munshi count ÷ notebook count from the **latest weekly check-in** | Field staff spot-check: take one day of credit sales from the notebook and find each one in Munshi |
| ≥ 95% of entries correct without manual edits | `first_time_rate` = first-time ÷ (first-time + corrected + undone). **Strict:** any change before "sari" (a correction, a "which Lakshmi?", a re-ask) counts as corrected | `outcome` on every entry; split **by voice mode** (earpiece / wispr / typed / chip) |
| Month-end disputes halved | `disputes`: the baseline figure compared with the latest weekly figure | Baseline and weekly check-in forms (owner-reported) |
| Credit unpaid for > 30 days down 20% | `overdue30.amount`. Payments clear the oldest dues first (FIFO), so what is left over 30 days old counts | Entries, with opening balances dated by the oldest unpaid purchase |
| ≥ 60% of shops using it daily in week 8 | `active_days_last7` = days with a command or an entry in the last 7 days (IST) | `command` events and entries |

Voided entries never count as recorded udhaar. Opening balances are not counted as "entries" for accuracy.

### Week-1 field questions (counter friction, 2026-12-13 design)

Ask at the first two check-ins and note the answers in the check-in form's notes:

1. **Speaker or earpiece?** Does the owner use the earpiece at the counter? Did a customer react to hearing an amount?
2. **Barge-in:** with the earpiece, does the owner say "sari" before the read-back ends? On the speaker (only if the
   owner turned it on), did Munshi ever save or cancel without the owner speaking? Report that at once.
3. **Loose items:** how many entries a day are "₹20 jeera"-style lines? Were any read back wrong?
4. **Rates:** which items' rates change daily? Did the owner set them in the morning?
5. **Slips:** how many slips go out a day? Did a customer reply to correct a line? Disputes since the last check-in.

Barge-ins and sent slips sync as `barge_in` and `slip_text` events (the type only; who was sent a slip stays on the
phone), so the team can count them per shop in the `events` table. The admin page does not show them yet.

## 4. Known limits

- **Wispr Flow:** one language per dictation (choose Tamil; there is no Tanglish mode). It needs internet and Android 13+.
  Its cleanup can rewrite self-corrections, and it does not appear in number or phone fields.
- **Voice notes** arrive in WhatsApp as audio files. The owner picks the customer in WhatsApp's share sheet.
- **The first request of the morning can be slow** (free server waking up). Recording still works; Gemini and voice notes
  catch up once the server is awake.
- **Cloud voice (Settings → Voice understanding → Hearing):** "Accurate (online)" sends each spoken command to the
  server, which hears names and numbers better than Chrome. It adds about 1–3 s before the read-back on mobile data.
  If the shop's data is poor or costly, switch it to **Phone first (less data)**. Munshi already skips the cloud for
  5 minutes after two failures in a row or on 2G. "For the Munshi team" there shows how many commands the cloud heard,
  its median time and how often the phone fell back. The admin page's **By ear** table compares correction rates.
- **Earpiece button:** it works only after **Start shop day** has been tapped that session. If Android kills Chrome in the background, tap it again.
- **Barge-in on the speaker** is off by default until a field test shows the phone's mic does not hear Munshi's
  own voice as an answer. Munshi already ignores words that came from its own read-back.
- **"Today's rates"** learns which items move from this phone's rate changes; a new phone starts with none.
- One phone per shop in the pilot.

## 5. Support

- **"Wrong shop code or PIN":** check the code in `/admin`. To reset a PIN, create a new code. PIN reset is not built yet.
- **"Too many tries":** wait 15 minutes.
- **The sync badge stays on "n waiting" for a long time:** open Settings → **Sync now**. If it still fails, note the time and report it.
