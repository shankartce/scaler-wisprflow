# BolKhata pilot design

- **Date:** 2026-12-07
- **Status:** approved in brainstorming
- **Builds on:** the working demo in this repo (`server.js`, `public/js/*`, 26 passing tests)
- **Build budget:** 4 days, built by Claude, with on-phone checks by the product owner
- **Next:** the architecture evolution (modular, scalable, AI-first) in `2026-12-08-architecture-evolution-design.md`

## 1. Intent

Kirana owners lose udhaar (credit) because entries get skipped during the morning and evening rush, when their hands are
weighing rice and their eyes are on the customer. At month-end the notebook doesn't match what the customer remembers, which
leads to arguments or written-off money.

BolKhata records credit **by voice while the owner keeps packing**, reads the entry back, and saves only after a spoken
"sari" / "haan" / "ok". Payments, balance questions and month-end reminders work the same way.

This design takes the demo to a **finished product ready for a real 8-week, 50-shop pilot in Tamil Nadu**.

### Pilot targets (what "it worked" means)
| Target | How the system measures it |
|---|---|
| ≥80% of credit sales recorded in BolKhata | Weekly field-staff notebook spot-check (form in admin) vs BolKhata entries |
| ≥95% of entries correct without editing | `outcome` on every entry, **strict**: any change before "sari" counts as not correct first time |
| Month-end disputes halved | Baseline survey at onboarding + disputes logged in the weekly check-in |
| Credit unpaid >30 days down 20% | Ledger data, with opening balances dated by the oldest unpaid purchase |
| ≥60% of shops using it daily in week 8 | Daily-active events per shop |

### Top risk
Accuracy and trust: one misheard amount on a customer's bill hurts the relationship more than a forgotten entry. If real-shop
accuracy stays below 95%, owners go back to the notebook.

## 2. Goals, non-goals, anti-goals

**Goals**
- Pilot-ready for 50 Tamil Nadu shops.
- Hands-free start, confirm and correct.
- No data loss: losing or changing the phone doesn't lose the ledger.
- Every pilot target measurable from data.
- Shop onboarding in under 30 minutes.

**Non-goals (these 4 days)**
- Play Store app
- Multiple users per shop (the data model is ready for it, the UI is not)
- Automatic bulk WhatsApp sending
- Payments or UPI collection
- Hindi-state rollout (Hindi already works in the code; no extra tuning)

**Anti-goals (failure even if it "works")**
- Saving anything without a spoken or tapped confirmation.
- The LLM doing price maths.
- An always-listening microphone.
- Reminders sent without the owner's tap.
- An entry blocked because the network is down.

## 3. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | Installable web app (PWA from Chrome). The earpiece button uses the Media Session API while a silent audio clip plays | No SDK, no app store, instant updates. The earpiece trick is a known workaround and may not work on every phone | **Chosen**, with a day-1 spike |
| B | The same web app in a Capacitor Android shell, with a native media-button plugin. The APK is built by GitHub Actions | The button is reliable. About +1 day: the WebView has no Web Speech or Contact Picker, so it needs community plugins (`@capacitor-community/speech-recognition`, `@capacitor-community/contacts`) | **Fallback** if the spike fails |
| C | Full native rewrite (Kotlin or React Native) | Most robust, but doesn't fit 4 days | Rejected |

## 4. Decisions made by the product owner

1. **Target:** a real 50-shop pilot, not just a demo.
2. **Start listening:** one press of a Bluetooth earpiece button. **Every pilot shop gets an earpiece**, so it's the main trigger,
   and a big on-screen button is the fallback.
3. **Platform:** approach A, with B as the fallback (section 3).
4. **WhatsApp reminders:** sent from the **shop's own WhatsApp**. Tap 1 opens the customer's chat (wa.me) with the itemised
   **text** bill. An optional **"+ voice note"** button shares a TTS audio file in the customer's language through Web Share,
   and the owner picks the contact in WhatsApp. Reminders stay optional per customer.
5. **Users:** one phone per shop for now. **Open question for pilot shops:** who records udhaar (owner only, or family/helpers)?
6. **Shop setup:** all of these:
   - pick credit customers from phone contacts (Contact Picker API)
   - a starter Tamil Nadu item list (~150 items)
   - field staff enter data through the admin page
   - learning by voice as a backstop (already exists: "New customer Selvam. Add?", "Price for X?")
7. **Old dues:** one lump per customer plus the **date of the oldest unpaid purchase**, stored as an `opening` entry dated then.
8. **Sign-in:** **shop code + 4-digit PIN**, created by field staff in admin. No SMS/OTP for the pilot.
9. **Metrics:** strict accuracy counting, plus a **weekly field-staff check-in form** and a baseline survey (section 1 table).
10. **Hosting:** **free Render tier** (see the mitigations in 5.6).
11. **Wispr Flow:** the team uses Wispr Flow Pro, and cost is not a concern. It's a **second voice mode, compared in the pilot**
    (section 5.4). Whether every shop gets a Pro seat is **not decided**, so its onboarding step is optional.
12. **On-phone testing:** the product owner has an Android phone with Chrome and a BT earpiece.

## 5. Design

### 5.1 Architecture

```
 Phone (PWA, Chrome Android)                                Server (Render, Node, std-lib)
 ┌──────────────────────────────────────────┐              ┌──────────────────────────────┐
 │ Triggers: earpiece (Media Session) ·     │              │ /api/health  (also wake-up)  │
 │   on-screen button · Wispr Flow text ·   │              │ /api/parse   (Gemini text)   │
 │   typed · chips                          │   HTTPS      │ /api/transcribe-parse        │
 │ speech.js: Web Speech ─┐                 │ ───────────► │   (Gemini audio → JSON)      │
 │   audio clip (low conf)┘                 │              │ /api/tts     (voice note)    │
 │ parser.js → engine.js (all money maths)  │              │ /api/admin/* (staff)         │
 │ store: local first, outbox ──── sync ────┼──────┐       └──────────────────────────────┘
 │ service worker: app shell offline        │      │       ┌──────────────────────────────┐
 └──────────────────────────────────────────┘      └─────► │ Supabase: Postgres + Auth +  │
                                                           │ RLS per shop_id; staff role  │
                                                           └──────────────────────────────┘
```

- **Supabase** (free tier) holds shops, customers, items, entries, events and check-ins. The browser talks to it directly under
  row-level security keyed on `shop_id`. The server uses the service-role key only for admin and for creating shop accounts.
- `server.js` stays dependency-free where possible: it calls Supabase REST through `fetch`.

### 5.2 Data model (changes from the demo)

- **IDs:** sequential `nextId()` → **UUIDs** (`crypto.randomUUID()`), so two devices and the admin page never collide.
- **Entries are append-only:** "cancel last entry" sets `voidedAt` and `voidReason` instead of deleting. Balances ignore voided entries.
- Every record carries `shopId`, `deviceId`, `recordedBy`, `updatedAt`.
- New entry fields:
  - `source`: `earpiece` | `wispr` | `typed` | `chip`
  - `outcome`: `first_time` | `corrected` | `undone` | `voided`
  - `transcript`, `confidence`, `parser` (`rules` | `gemini-text` | `gemini-audio`)
- **Items:** `priceStatus`: `confirmed` | `unconfirmed`. Starter items arrive unconfirmed, with **no price**. The first time one is used,
  the existing "Price for X, per kilo?" flow asks for its price, so **no default price can ever reach a bill**.
- **Opening balance:** an `opening` entry (this type already exists), with `ts` = the oldest unpaid purchase date.
- **Events:** `app_open`, `command` (with source), `daily_active`, and reminder sent or shared.
- **Check-ins:** a weekly per-shop form with notebook count, BolKhata count and disputes reported. The baseline survey runs at onboarding.

### 5.3 Offline-first sync

- The local store (`createStore({ backend })`) stays the **source of truth on the phone**. Writes are instant and never wait on the network.
- Each change goes into an **outbox** (in IndexedDB). A sync loop pushes when online and pulls changes since `lastSyncAt`.
- Conflicts are resolved by **last write wins per record** (`updatedAt`). Entries are append-only, so real conflicts are rare.
- **Demo vs pilot:** the public demo URL keeps **demo mode**, with seeded data and no sync. A signed-in shop runs in **pilot mode**
  and starts empty. Tests keep using `seedData()` explicitly.

### 5.4 Voice input: two modes, compared in the pilot

**Mode 1: earpiece + built-in speech**
- One earpiece press starts the Web Speech recogniser. The language is the shop's setting (`ta-IN` by default).
- When parse confidence is below 0.7 and a Gemini key is set, the recorded **audio clip** goes to `/api/transcribe-parse`.
  Gemini transcribes and parses it in one call. If Chrome can't run recognition and MediaRecorder at the same time
  (a day-1 spike check), the fallback is a "say it again" clip that goes to Gemini only.
- Estimated Gemini cost: a few hundred to ₹2k a month for 50 shops (to verify).

**Mode 2: Wispr Flow** (a third-party Android dictation app; floating bubble, tap to start and tap Done)
- The **command box stays a plain text field**: Wispr Flow hides itself in numeric and phone fields.
- Text that arrives without keystrokes (an `input` event with no keydown, then about 700 ms of quiet) is **submitted automatically**
  and tagged `source: 'wispr'`.
- After BolKhata reads an entry back, its **own 6-second reply window** still listens for "sari" or "no, milk two", so
  confirming stays hands-free in this mode too.
- The admin page generates a per-shop **"Wispr dictionary list"** (customer names with honorifics, plus brand and item names) for staff
  to add to Wispr Flow's dictionary at onboarding. There's no import API, so it's entered by hand.
- Known limits, to put in the handbook:
  - one language per dictation, with Tamil chosen manually and no Tanglish mode, so the output is Tamil script
    (handled by `translit.js`) or English
  - its cleanup may rewrite self-corrections
  - needs internet and Android 13+

**Both modes:** admin metrics break accuracy, corrections and daily use down **by source**.

### 5.5 WhatsApp bill and voice note
- The text bill comes from `whatsapp.js` as today, through a wa.me link straight to the customer's chat: **one tap**.
- **Voice note:** the server renders TTS in the customer's language (`/api/tts`, Google Cloud TTS or Gemini TTS) into an audio file.
  The phone shares it with `navigator.share({ files })`, and the owner picks the contact. Browser `speechSynthesis` can't record
  to a file, which is why this runs on the server.
- The "send reminders" queue walks through customers due one at a time: the owner taps Send, then moves to the next.

### 5.6 Hosting on the free tier
- A service worker caches the app shell, so the app opens instantly, even offline.
- The app pings `/api/health` when it opens, to wake the server.
- A GitHub Actions cron pings every 10 min from 7am to 10pm IST, which fits within the 750 free hours.
- Gemini and TTS calls tolerate a cold start: they fall back to the rule parser and the text bill.

### 5.7 Auth
- **Shops:** shop code + PIN. The builder chooses between two implementations:
  - Supabase Auth with a synthetic email/password per shop (`<shopcode>@shops.bolkhata`, where password = PIN + a server-side pepper,
    hashed through `/api/login`)
  - a custom JWT minted by `server.js`

  Either way, RLS is keyed on `shop_id`.
- **Staff:** Supabase email + password, with a `staff` role that can read all shops and write onboarding data.

### 5.8 Admin page (`/admin`, staff only)
- Create a shop: code and PIN, owner name, language.
- Import customers and opening balances. Fill in or confirm prices.
- Weekly check-in form and baseline survey.
- Metrics per shop and overall: first-time accuracy (also by source), daily use, overdue >30 days, disputes.
- Wispr dictionary list for each shop. CSV export.

## 6. Invariants (carried from the demo, plus new)
- Nothing is written to the ledger until the owner confirms.
- The LLM never does price maths. It only returns `{intent, customer, items, amount, confidence}`.
- The rule parser works with no key and no network.
- Entries above ₹3,000 need a second confirmation. Confidence below 0.7 gets "say again".
- The mic is never always-listening: push-to-talk or the earpiece press, plus one optional 6-second reply window.
- Every reply has en, ta and hi variants.
- **New:**
  - entries are append-only (void, never delete)
  - reminders are never sent without the owner's tap
  - offline never blocks an entry
  - the command box stays a plain text field
  - every entry records its `source` and `outcome`

## 7. Four-day phasing
1. **Day 1:**
   - Throwaway phone spike, run by the product owner: earpiece button, recognition + MediaRecorder together, BT headset mic,
     WhatsApp file share, Wispr Flow with the 7 demo commands into the command box. Then **decide A vs B**.
   - Supabase schema + RLS, shop code + PIN sign-in, UUIDs + voiding, outbox sync, service worker, keep-awake cron.
2. **Day 2:** offline-first store on sync, tracking fields and events, Gemini audio path, earpiece trigger,
   Wispr auto-submit + source tagging.
3. **Day 3:**
   - Voice-note bills + reminder queue.
   - Onboarding: contacts, starter list, opening balances by voice.
   - Admin page: shops and PINs, prices, check-ins, metrics by source, Wispr dictionary list, CSV.
4. **Day 4:** on-phone field test, Tamil polish, deploy, pilot handbook (setup checklist, metric definitions, Wispr Flow notes).

**If behind:** cut admin polish first, then voice-note audio (the text bill still works).

## 8. Risks
- The earpiece button may not work in a PWA → fallback B.
- Chrome may not use the BT headset's mic.
- Recognition and MediaRecorder may conflict over the mic.
- A free-tier cold start slows the first Gemini call of the morning.
- Wispr Flow's single-language mode may garble Tanglish.
- 4 days is tight.

## 9. Left to the builder
- Supabase Auth vs custom JWT for shop sign-in.
- The IndexedDB outbox library, or none.
- The exact TTS provider.
- The admin page's UI framework (plain JS preferred, to match the project).
- The contents of the starter item list (names, aliases, units; **no prices**).
