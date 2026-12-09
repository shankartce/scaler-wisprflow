# Counter UX round: faster counter flow, find a customer fast, day summary and visual polish (Design + Implementation Plan)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (the user chose sequential, inline execution) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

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

## Global Constraints
- No runtime npm dependencies and no build step. Browser modules import only relative files. The dev script may use only `node:*`.
- **Phases 0–2 rule carried over:** no change to any reply text, balance or engine behaviour. `engine.js`, `replies.js`, `parser.js` and the seed data stay untouched.
- Every user value placed in HTML goes through `esc` (`ui/dom.js`). Views stay pure: a view model goes in and HTML comes out, with no `document` access at load.
- New modules go into `tsconfig.json` `files` and into `SHELL` in `public/sw.js`. Bump `CACHE` to `bolkhata-shell-v5`.
- `#typein` stays `type="text"`. The search box may be `type="search"`.
- The public demo must keep working, with every README reply identical.
- Windows CRLF: use the Edit tool, and normalise `\r\n` in any scripted edit.
- Branch `ux/counter-day`, cut from `arch/eod-safety-ui` (PR #2 isn't merged yet). Commit once per task, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. **Never push or merge without asking.**

## Review Focus
1. **Undo after another phone's entry synced in.** The read-back must name the entry the engine picks (the last one made on this phone), and Yes restores the balance. Task 2 test: tap Undo, then Yes, and c1 is back to ₹1,718.
2. **Search text with regex or HTML characters**, such as `(`, `*` or `<b>`. It must not throw, and the matches must render escaped. Task 1 test: `searchCustomers(list, '(')` returns `[]`. Task 3 escape test.
3. **Midnight.** A payment at 23:59 yesterday is not counted as "collected today". Task 1 test with a fixed `now`.
4. **Voided entries.** A voided payment is neither "last paid" nor "collected", and a voided credit is not in the running balance. Task 1 tests.
5. **Typing in search keeps focus and the filter.** The binding hides rows without re-rendering. The Task 5 browser smoke types "laksh" and checks the visible rows and that the box still has focus.

---

### Task 0: Branch, save the design and plan, commit the browser smoke script
**Files:** create `docs/superpowers/specs/2026-12-09-counter-ux-design.md` (the Context and Design sections above), `docs/superpowers/plans/2026-12-09-counter-ux.md` (this file) and `scripts/smoke-browser.mjs`. Modify `package.json` (`"smoke": "node scripts/smoke-browser.mjs"`) and `CLAUDE.md` (Commands: one line for `npm run smoke`).
- [ ] `git switch -c ux/counter-day arch/eod-safety-ui`.
- [ ] Copy the scratchpad driver (`C:\Users\rufus\AppData\Local\Temp\claude\s\499063559749\scratchpad\drive.mjs`) to `scripts/smoke-browser.mjs` with these changes:
  - The Chrome path comes from `CHROME_PATH`, with the current Windows path as the default.
  - Arguments are `<checkoutDir=.> <port=3210> <out.json> [shot.png]`, with an optional `--width 412 --height 915` viewport (`Emulation.setDeviceMetricsOverride`).
  - Each step has a name, so later tasks can add steps.
- [ ] Run it against the branch. Expected: no errors, and the 27 steps match the earlier run (the same README replies and balances `{c1:1925,c2:950,c3:1240,c4:2450,c5:2100}`). Save a "before" screenshot at 412×915 into the scratchpad.
- [ ] Commit with `docs: counter UX design and plan; dev: headless-Chrome smoke script`.

### Task 1: `core/insights.js` and `core/search.js`: the numbers and matching behind the new screens
**Files:** create `public/js/core/insights.js`, `public/js/core/search.js`, `tests/insights.test.js`. Add both modules to `tsconfig.json`.

**Interfaces (produces):**
- `core/insights.js` (pure; takes `store` as a read-only argument, like `dueCustomers(store)` in `whatsapp.js`):
  - `export const CHASE_DAYS = 14`
  - `startOfDay(ts) → number` (local midnight)
  - `daysSince(ts, now) → number` (whole calendar days, `startOfDay(now) - startOfDay(ts)` / DAY)
  - `todayTotals(store, now = Date.now()) → { credit, collected, due }`: live entries since `startOfDay(now)`. `due` is the sum of positive balances, as `homeView` computes it today.
  - `lastPaymentTs(store, customerId) → number|null`: the newest live payment.
  - `chaseList(store, now = Date.now(), { days = CHASE_DAYS, limit = 3 } = {}) → Array<{ id, name, balance, days }>`. `name` is `store.displayName(c)`.
  - `withRunningBalance(entries) → Array<entry & { balanceAfter }>`: takes `store.entriesFor(id)` (newest first) and returns the same order, with each entry's balance after it, summed oldest-first.
  - `recentCustomers(store, n = 4) → Array<{ id, name }>`: distinct customers from `store.recentEntries(20)`, newest first.
- `core/search.js`:
  - `searchCustomers(customers, query) → customers` (order kept).
  - An empty or blank query returns all of them.
  - Otherwise a customer matches when any of these holds:
    - the case-insensitive substring of the query is in `name + ' ' + honorific`;
    - the query's digits (≥ 3 of them) are in `phone`;
    - for queries of ≥ 3 letters, `rankCustomers(query, [c])` scores ≥ `CUSTOMER_THRESHOLD` (`match.js:103,139`).
  - It never builds a RegExp from the query.

- [ ] **Step 1: Write the failing tests**, using the demo store and a fixed `now` taken from `seedData(now)` via `createStore({ backend: { load: () => ({ ...seedData(NOW) }), save() {} } })`. Check the shape `normaliseState` accepts first.
  - `todayTotals on the seed is 0 / 0 / 8458`. Then add a credit of 147 and a payment of 500 for c3 at `NOW`: the result is `{ credit: 147, collected: 500, due: 8105 }`.
  - `a payment at 23:59 yesterday is not collected today`
  - `a voided payment is not collected and not the last payment`
  - `chase list on the seed is Selvi akka (20 days) then Ravi anna (15 days)`. Assert the exact ids `['c4','c3']`, the balances `2450, 1240` and the days `20, 15`.
  - `a customer who paid within 14 days leaves the chase list`: c3 pays 500 at `NOW`, and the list becomes `['c4']`.
  - `a customer in credit (negative balance) is never chased`
  - `running balance: the newest row equals store.balance and voided entries are skipped`
  - `recent customers are distinct and newest first`
  - `search: 'laksh' finds c1 and c2; '501003' finds c3; 'lechumi' finds c1; '' finds all; 'zzz' finds none`
  - `search does not throw on '(' or '*' and returns []`
- [ ] **Step 2:** Run `node --test tests/insights.test.js`. Expected: FAIL (the modules are missing).
- [ ] **Step 3:** Implement both modules.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(core): day totals, chase list, last payment, running balance and customer search`.

### Task 2: Faster counter flow on Home (Undo, bigger confirm, recent-customer chips, folding examples)
**Files:** modify `public/js/ui/views/reply.js`, `public/js/ui/views/home.js`, `public/js/app.js` (a `[data-prefill]` branch in the delegated click handler at `app.js:512`, plus `now` passed to `homeView`) and `public/styles.css` (the confirm buttons). Test: `tests/views-home.test.js`, `tests/record-command.test.js`.

**Interfaces:**
- `replyCard(r)`: when `r.status === 'saved' && r.entry`, add `<button class="btn secondary undo" data-say="Cancel last entry">↶ Undo</button>`. A pending card wraps its buttons in `<div class="actions confirm">` (styled full width, ≥ 56 px tall).
- `homeView(vm)` gains `now` (default `Date.now()`). Under the mic it shows `recentCustomers(store)` as `<button class="chip" data-prefill="${esc(name)} ">`, only when that list is non-empty.
- "Try saying" renders as `<details class="try" open>` in demo mode. In pilot mode it is open only while the shop has fewer than 10 live non-opening entries.
- `app.js` delegated click: on `[data-prefill]`, set `#typein.value` to it, focus the box, and put the caret at the end. It does not submit. Setting `.value` fires no `input` event, so Wispr's auto-submit does not trigger (`dictation.js`).

- [ ] **Step 1: Write the failing tests:**
  - `saved card offers Undo; undo-done and pending cards do not`
  - `pending card's yes/no/cancel sit in .actions.confirm`
  - `home shows recent-customer chips only after an entry, newest first`: on a fresh demo store there is no `data-prefill`. After saving a credit for c1, the chips include `data-prefill="Lakshmi akka "`.
  - `examples are open in the demo and folded for a pilot shop with 10 entries`
  - In `record-command.test.js`: `Undo runs the existing undo dialogue and restores the balance`. Run the README credit and `sari` (balance 1865), then `run('Cancel last entry', { source: 'chip' })`, which is pending, then `sari`. The balance is 1718, and the voided entry has outcome `undone`.
  - The escape test covers a chip for a customer named `<b>x</b>`.
- [ ] **Step 2:** Run `node --test tests/views-home.test.js tests/record-command.test.js`. Expected: the new tests FAIL. The Undo flow test may already pass, which is fine: it pins the existing behaviour the button relies on.
- [ ] **Step 3:** Implement the view changes, the `data-prefill` branch and the CSS.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(home): undo on saved, bigger confirm buttons, recent-customer chips, folding examples`.

### Task 3: Find a customer fast (search, last paid, running balance)
**Files:** modify `public/js/ui/screens/customers.js` and `public/styles.css`. Test: `tests/views-screens.test.js`.

**Interfaces:**
- `customersView({ store, due, now })` adds `<input id="cust-search" type="search" placeholder="Search name or phone" aria-label="Search customers">` above the list.
  - Each row gets `data-id` and a subtitle of `phone · paid N days ago`, `paid today` or `never paid`, built from `lastPaymentTs` and `daysSince`.
  - A hidden `<div class="empty-note" id="no-match">No customer matches</div>` sits after the list.
- `bindCustomers` adds an `input` listener on `#cust-search`. It computes `searchCustomers(list, q)` ids, sets `row.hidden` on non-matches and shows `#no-match` when none match. **It does not re-render**, so focus and the caret stay put.
- `detailView` shows each entry row's `balanceAfter` from `withRunningBalance` as a muted line, `balance ₹X`.

- [ ] **Step 1: Write the failing tests:**
  - `customer rows say when each customer last paid`: on the seed every row says `never paid`. After c3 pays at `now`, Ravi's row says `paid today`.
  - `customers view has a search box and a hidden no-match note`
  - `detail shows a running balance ending at the current balance`: c1 after the README credit shows `balance ₹1,865` on the newest row and `balance ₹1,718` on the opening row.
  - Extend `screens escape user values`: a customer named `"><script>` is escaped in the row subtitle and detail.
- [ ] **Step 2:** Run `node --test tests/views-screens.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implement the changes, and pass `now: Date.now()` from `app.js` `renderCustomers`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(customers): search, last paid and running balance`.

### Task 4: Day summary on Home, visual refresh and Large text
**Files:** modify `public/js/ui/views/home.js`, `public/styles.css`, `public/js/data.js` (add `'largeText'` to `DEVICE_SETTINGS`, `data.js:94`), `public/js/ui/screens/settings.js` and `public/js/app.js` (apply the class in `render()`). Test: `tests/views-home.test.js`, `tests/views-screens.test.js`, `tests/data.test.js` (the existing "not synced" loop covers the new key).

**Interfaces:**
- `homeView` replaces the two stat tiles with `todayTotals(store, now)` as three tiles, with ids `today-credit`, `today-collected` and `total-due`. The existing ids are kept, so the smoke script and tests still find them.
- Under the tiles, a "Chase today" card (`<section class="chase">`): `chaseList(store, now)` rows, each `<div class="row click" data-open="${esc(id)}">` showing the name, `₹balance` and `N days`. It is left out when the list is empty.
- `settingsView` adds `<label class="toggle">Large text <input type="checkbox" id="s-large"></label>` under Voice. `bindSettings` saves it with `store.setSetting('largeText', checked)` and calls a new `applyLook()` dependency.
- `app.js`: `applyLook()` runs `document.documentElement.classList.toggle('large-text', !!store.state.settings.largeText)`. It runs at boot and from settings.
- **CSS refresh** (use the `frontend-design` skill for this step), keeping `--green` / `--paper`:
  - Convert every `font-size` to rem: 16 px base and a 6-step scale.
  - Spacing tokens.
  - Every button, chip and row at least 48 px tall.
  - A 3-column stats grid, which wraps to 1 column under 340 px.
  - A distinct but quiet chase card.
  - `html.large-text { font-size: 118.75%; }`.

- [ ] **Step 1: Write the failing tests:**
  - `home shows credit, collected and total due for today`: after the README credit, `today-credit` is `₹147`, `today-collected` is `₹0` and `total-due` is `₹8,605`.
  - `chase card lists Selvi akka then Ravi anna on the seed and links to each`: `data-open="c4"` comes before `data-open="c3"`.
  - `chase card is left out when nobody is overdue`
  - `settings has a Large text toggle reflecting the setting`
  - `DEVICE_SETTINGS includes largeText` (the existing loop then proves it isn't synced).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement the changes, then run `npm run smoke -- . 3210 out.json after.png --width 412 --height 915`. Compare against the Task 0 "before" screenshot. Read both screenshots, and also check Large text on.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(home): day summary and chase list; style: refreshed type scale, tap targets and large-text mode`.

### Task 5: Service worker, docs and end-to-end browser smoke
**Files:** modify `public/sw.js` (`CACHE` to `bolkhata-shell-v5`; `SHELL` adds `/js/core/insights.js` and `/js/core/search.js`), `CLAUDE.md` (two lines under the layers for the new core modules; one line on the chase rule and `CHASE_DAYS`), `README.md` (a short "On screen" note: Undo, search, chase today) and `scripts/smoke-browser.mjs` (new steps).
- [ ] Add these smoke steps:
  - After the first save, `#reply .undo` exists. Tapping it gives a pending "Delete…" reply, then `sari` restores c1 to ₹1,718. Then redo the README credit and `sari`, so the rest of the script matches.
  - The `data-prefill` chip fills `#typein` with `Lakshmi akka ` and does not submit.
  - The chase card shows `c4,c3` before "Ravi 500 kuduthaan" and only `c4` after it.
  - Customers: type `laksh` into `#cust-search` (dispatch `input`). The visible rows are the two Lakshmis, and `document.activeElement.id === 'cust-search'`. Type `zzz` and `#no-match` is visible.
  - Settings: Large text on, and `html.large-text` is set.
  - No console errors.
- [ ] Run the `SHELL` existence check from the previous plan (`node -e …sw.js…`). Expected: no output.
- [ ] Run `npm test && npm run typecheck && npm run smoke`. Expected: all green. Every README reply text is identical to the Task 0 run.
- [ ] Commit with `docs: counter UX in CLAUDE.md and README; sw: cache the new modules; smoke: new steps`.

---

## Verification (end of the round)
- `npm ci && npm test && npm run typecheck`: green (226 existing tests plus about 25 new).
- `npm run smoke`:
  - the README script's replies are identical to `bolkhata-pilot`'s;
  - the new steps pass;
  - no console errors.
- Read the before and after screenshots at 412×915, with normal and large text.
- `git diff arch/eod-safety-ui -- public/js/engine.js public/js/replies.js public/js/parser.js` is empty.
- Final whole-branch review, then finishing-a-development-branch. Nothing is pushed without asking.

## Left to the builder
- The exact type scale values and spacing tokens, within the rules above.
- The wording of small UI labels (English only this round).
- Whether `recentCustomers` shows 4 or 5 chips. The plan says 4, to keep one row on a 412 px screen.
