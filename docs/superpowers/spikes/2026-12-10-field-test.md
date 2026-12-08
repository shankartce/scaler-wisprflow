# BolKhata pilot: field test checklist (Day 4)

Run this on the Android test phone, with Chrome and the Bluetooth earpiece. Do it against the Render deploy (HTTPS), signed in as a
test shop. Play TV or market audio in the background for the noisy runs. For every row, write **pass / fail**
and what you saw or heard. Paste the filled-in tables back to Claude: each failure becomes a failing test, a fix
and a `fix:` commit.

Before you start:
- The Supabase project is set up (Task 4) and the Render env vars are set (Task 18 step 3).
- A test shop has been created in `/admin`. Use code `TEST1` with PIN `4321`.
- `GEMINI_API_KEY` is set on the server, which turns on the audio fallback and voice notes.

## 1. Earpiece mode (the 7 README demo commands)
Tap **Start shop day 🎧**, then lock the screen (or let it dim) for half of the commands.

| # | Say | Expected | Result |
|---|---|---|---|
| 1 | press → "Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar" | beep, readback with the total, then the reply window beeps | |
| 2 | "sari" (in the reply window, no press) | "Saved…" | |
| 3 | press → "Lakshmi akka rice 1 kilo" → "no, milk two" | re-read with the change; the saved entry has outcome `corrected` | |
| 4 | press → "Ravi 500 kuduthaan" → "sari" | payment saved | |
| 5 | press → "Who owes more than two thousand?" | list spoken and shown | |
| 6 | press → "Cancel last entry" → "sari" | entry voided (balance back) | |
| 7 | press → "Send reminder to Lakshmi akka" | WhatsApp opens with the bill | |
| 8 | screen dimmed: repeat #1 | the earpiece press still starts listening | |
| 9 | mumble a credit command on purpose (unclear) | `/api/transcribe-parse` is called (Gemini audio) and the readback is right, **or** "Sorry, say again?", then the next press records a clip only (retry mode) | |

## 2. Wispr Flow mode (the same 7 commands)
Wispr Flow is installed with **Tamil** selected, and the shop's dictionary list from `/admin` → Wispr list has been added.

| # | Do | Expected | Result |
|---|---|---|---|
| 1 | tap the command box, then dictate command 1 with the Wispr bubble | text appears, then submits by itself about 0.7 s later; readback | |
| 2 | say "sari" (to BolKhata's reply window, not Wispr) | saved; the entry has `source: 'wispr'` | |
| 3–7 | dictate commands 3–7 | same as earpiece mode | |
| 8 | type "Ravi 500" with the keyboard (no Wispr) | does **not** auto-submit; Enter submits it | |
| 9 | tap a keyboard suggestion while typing | does not auto-submit | |
| 10 | Tamil script output ("லட்சுமி அக்கா…") | transliterated and understood | |

## 3. Offline and sync
| # | Do | Expected | Result |
|---|---|---|---|
| 1 | airplane mode → close and reopen the app | the app opens (offline shell) | |
| 2 | record 10 entries offline | each one saves; the badge shows `10 waiting` | |
| 3 | turn the network back on | the badge goes to `synced`; `/admin` metrics show the 10 entries after a refresh | |
| 4 | change a price in `/admin`, then wait 30 s on the phone | the new price is used on the phone | |

## 4. Reminders
| # | Do | Expected | Result |
|---|---|---|---|
| 1 | Customers → **Send reminders** | the queue shows the highest dues first | |
| 2 | **Send bill** to your own number | WhatsApp opens with the itemised bill in the customer's language | |
| 3 | **+ Voice note** → **Share voice note** → WhatsApp | the audio arrives and plays in Tamil | |
| 4 | a customer with no phone | shows **Add number** | |
| 5 | 3 customers through **Next** | nothing is sent without a tap | |

## 5. New shop onboarding (time it: target under 30 min)
| # | Do | Expected | Result |
|---|---|---|---|
| 1 | `/admin` → create shop `TEST2` | 201; code and PIN work on the phone | |
| 2 | phone: Settings → Shop sign-in | pilot mode, empty store, setup card shown | |
| 3 | **Pick customers from contacts** (choose 5) | added, with the honorific split off | |
| 4 | **Add starter item list** | ~159 items with no prices | |
| 5 | "Selvi akka old balance 1700" → "12 November" → "sari" | opening entry dated 12 Nov | |
| 6 | first credit with an unpriced item | asks "Price for X, per kilo?" once | |
| 7 | `/admin` → Customers CSV paste (3 rows, one with an opening balance) | imported; shows on the phone after sync | |
| 8 | `/admin` → baseline and weekly check-in | saved; the metrics tab shows the recorded rate | |
| | **Total time** | | |

## 6. Tamil readback
Listen to every reply in Tamil (Settings → recognition ta-IN). Note any phrasing that sounds awkward, along with how it should be said:

| Reply | What it said | Better wording |
|---|---|---|
| | | |

## 7. Supabase checks (when the project is set up, Task 4)
Done by Claude with the Supabase tools after the migration is applied, and listed here so nothing is skipped:

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | Auth settings: **disable email sign-ups** | nobody can register `<code>@shops.bolkhata.app` before staff create the shop | **open:** dashboard setting, for the user (not visible to SQL) |
| 2 | As a shop user, PATCH an entry's `amount`, or set `voided_at` back to null on a voided entry | the row is unchanged (append-only trigger) | **pass** 2026-12-08: amount stayed 100; voided_at stayed set; outcome change kept; staff can't change amounts either |
| 3 | Insert a row with another shop's `shop_id` | refused by RLS | **pass**: 42501; A sees 0 of B's rows; updating B's rows touches 0; deletes touch 0; anon sees nothing |
| 4 | Insert an item with `price_status = 'confirmed'` and price 0 or null | refused (check constraint) | **pass**: both refused; an unpriced starter item is accepted |
| 5 | Any write | `synced_at` is set to the server time | **pass**: set on insert, moves on update |
| 6 | 5 wrong PINs for one code, then the right PIN | 429; rows in `login_failures` | **pass** 2026-12-08 on Render (main 10b1d0d): 5× 401, 6th 429; 5 code + 5 ip rows logged, then deleted |
| 7 | Security and performance advisors | no errors | **pass**: info only (login_failures has no policies by design; indexes unused on an empty database) |
