# Counter UX round: design

- **Status:** approved 2026-12-09 (plan mode)
- **Plan:** docs/superpowers/plans/2026-12-09-counter-ux.md
- **Builds on:** branch arch/eod-safety-ui (PR #2)

## Context
The architecture work (PR #2, branch `arch/eod-safety-ui`) split every screen into pure view modules plus bind functions, so screens can now change safely. The user wants the next round to make BolKhata better to use. **Who it's for:** shop owners at the counter first, but it must also look good in a demo.

The user picked three themes:
- a faster counter flow
- finding a customer fast
- a day summary plus a visual polish

The user did **not** pick Tamil/Hindi screen labels, so screen chrome stays English this round. No field-test feedback exists yet (the Day 4 checklist hasn't been run), so these features come from gaps I found in the screens, not from owner complaints.

**Goal:** The owner confirms and undoes faster, finds any customer in two keystrokes, and sees at a glance what came in today and who to chase. The app also looks sharper on a cheap Android phone in bright light. Every reply, balance and saved entry stays exactly as it is today.

## Design

### Goals
1. **Faster counter flow**
   - **Undo button** on the "Saved" card.
   - **Bigger Yes / No / Cancel** buttons on a pending card.
   - **Recent-customer chips** under the mic.
   - **"Try saying" folds away** once a pilot shop has real entries.
2. **Find a customer fast**
   - **Search** on Customers: name, phone digits, or a misheard spelling such as "lechumi".
   - **"Paid 12 days ago" / "never paid"** on each customer row.
   - **Running balance** on each row of the customer's page.
3. **Day summary and polish**
   - **Three tiles:** credit today, collected today, total due.
   - **A "Chase today" card:** the top 3 dues not paid for 14+ days. Tapping a row opens that customer.
   - **A visual refresh** within the current identity: green and cream, a type scale in rem, 48 px tap targets, clearer card hierarchy.
   - **A "Large text" setting**, kept on the phone only.

### Non-goals and anti-goals
- **Not this round:** Tamil/Hindi screen labels, a new colour identity, new voice commands, and extracting the voice controller.
- **Must not change:**
  - any reply text or balance;
  - the engine's dialogue, or the `first_time` / `corrected` metric;
  - the confirm-before-save rule;
  - the demo script's output;
  - the type of `#typein`, which stays `text`.
- **Must never send** a reminder automatically. The Chase card only opens the customer's page; sending stays a tap.

### Approach (one sensible way; my calls, open to correction)
- **Build on the existing view modules and delegated click handler.** `app.js:512` already handles `[data-say]` (runs a command as `chip`) and `[data-open]` (opens a customer). The Undo button and Chase rows reuse those, so **no engine change and no home-binding extraction** is needed.
- **Undo goes through the existing undo dialogue.**
  - **Behaviour:** `Undo` is `data-say="Cancel last entry"`. The app reads back "Delete Lakshmi akka ₹147…? Correct?" and the owner taps Yes. That's two taps.
  - **What it reuses:** today's undo dialogue, its read-back in all three languages, and the `undone` outcome.
  - **Rejected:** a one-tap void, because it would write to the ledger without a read-back.
- **Recent-customer chips fill in the command box** with `"Lakshmi akka "` and focus it. The owner then types or dictates the rest.
  - **Rejected:** a chip that starts the "what did she take?" question. That path calls `markCorrected()` (`engine.js:160`), which would mark every chip entry `corrected` and skew the pilot's first-time rate.
  - **Limitation:** the chips help typing and Wispr Flow users. Mic users still say the name.
- **Chase rule:** a customer with balance > 0 whose last live payment is ≥ `CHASE_DAYS = 14` days ago, or, if they have never paid, whose first live entry is. Sorted by balance, highest first, top 3.
  - **Why 14 days:** the demo seed's opening balances are 9–20 days old, so Selvi akka (20 days) and Ravi anna (15 days) show up. After "Ravi 500 kuduthaan", Ravi drops off the list, which is a good demo moment.
  - **Seed:** unchanged, because tests pin it.
- **Day boundary:** the phone's local midnight, the same as `store.todaysCredit` (`data.js:260`).
- **Large text:** convert font sizes in `styles.css` from px to rem during the refresh. Then `html.large-text { font-size: 118.75% }`, which gives a 19 px base. `largeText` joins `DEVICE_SETTINGS`, so it is never synced.
- **"Try saying":** in pilot mode, once the shop has ≥ 10 live non-opening entries, it renders as a closed `<details>`. The demo always shows it open.

