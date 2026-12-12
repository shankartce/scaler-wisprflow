# UX polish and robustness: ranked list

- **Status:** approved 2026-12-13 ("go"). P0 items 1–5 are built on branch `claude/project-thread-dcyjr1` (PR #9); P1 and P2 are not started.
- **Found while building:** a pending question (which customer, what was taken, price…) showed Yes / No buttons, and a Yes tap became the answer ("No customer named Yes"). Questions now show Cancel only.
- **Who judges it:** the owner at a busy counter comes first, and the demo still has to look good.
- **Feedback so far:** none from a real shop yet, so this list comes from a walk-through of `main` (9c9390f, 342 tests passing)
  on a 412 × 915 screen.
- **Scope:** screen text stays in English. Robustness work takes about a third of the round.
- **Rules for every item:** a failing test comes first (TDD). Every reply needs en, ta and hi variants.
  Run `npm run smoke` on the old and new checkouts and diff the output: every balance must match, and any reply that
  changes must be the intended one.

## Principles used to rank
1. **Polish the moment that costs the owner money.** That moment is a missed or misheard entry during the rush. Leverage
   work beats work that is merely nice (Shreyas Doshi's LNO framing).
2. **Never ask the same way twice.** A voice reprompt should say what was caught and ask only for what's missing, and each
   retry should give more help (Amazon Alexa's error-handling pattern and the voice UI literature).
3. **Eyes-free first.** The owner's hands and eyes are on the customer. State should be readable from across the counter
   and audible.
4. **Pre-mortem the pilot.** Ask "it's week 3 and owners stopped using it. Why?" Then fix the likely causes before they
   happen: lost entries, slow replies, a phone that freezes.

## P0: this round (the counter, and recovering from mishearing)

| # | Change | Why | Proof (test written first) |
|---|---|---|---|
| 1 | **Hide the developer details** *(approved)*. Take the `rules · no key` / `Gemini + rules` badge out of the header. In Settings, replace "AI parser … `GEMINI_API_KEY`" with one plain line ("Smart understanding on" or "Works without internet"), and fold the model name and key note into a closed "For the Munshi team" section. Keep the sync badge, because owners need it. | Owners see jargon in the most valuable strip of the screen. | A view test: Settings text has no `GEMINI_API_KEY` outside the folded section. The smoke step reads the new status. |
| 2 | **A specific first reprompt.** The engine already asks for a missing customer or amount ("500 kuduthaan" gets "Which customer?", and "Lakshmi akka paid" gets "How much did Lakshmi akka pay?"). The gap is when only the name is caught: "Lakshmi akka blah blah" gets a plain "Sorry, say again?". Make that reply "Lakshmi akka: what did she take, or how much did she pay?", and keep the pending customer for the next turn. | The first miss loses the one thing Munshi did hear. The edit box only appears after the second miss. | `engine.test.js`: name only, then the follow-up, × en/ta/hi, with a balance check. Add golden eval rows for the follow-ups. |
| 3 | **Show the reply window.** While the 6 s "say sari" window is open, show a countdown ring on the mic and the words "Listening for yes / no". After it closes, say "Tap to answer". | The owner can't tell whether Munshi is still listening for the yes. That causes repeats and double taps. | A home view test for each mic state. A fake-timer test that the window closes at 6 s and the mic is never left on. |
| 4 | **A visible wait.** During the Gemini wait (up to 6 s), show what was heard plus "Checking…". If no answer comes in 2.5 s, show "Using offline understanding" when the rules take over. | A silent 6 s pause at the counter feels broken. | Fake `fetch` with a delay: the state goes from processing to the fallback, with no lost command (serial queue). |
| 5 | **Fit the home screen above the fold.** After the first save, shrink the "Ready" card to one line. Shrink "Start shop day" to a chip once the day has started. That moves the tiles and Munshi's brief into the first screen (today the brief starts at about 790 px). | The brief is the "who to collect from" pitch, and nobody scrolls at the counter. | A smoke assertion at 412 × 915: the brief's top is inside the first screen after one save. A view snapshot test. |

## P1: robustness (about a third of the round)

| # | Change | Why | Proof |
|---|---|---|---|
| 6 | **Duplicate guard.** If the same customer, items and amount are confirmed within 2 minutes, ask "Same as the last entry. Save again?" before saving. | Owners repeat themselves when unsure the first save worked, and a double entry costs a customer's trust. | `engine.test.js`: a repeat triggers the question, a yes saves, a no saves nothing, and the balance is checked. |
| 7 | **A latency budget for slow networks.** On `navigator.connection.effectiveType` 2g/3g, or after two timeouts in a row, skip Gemini for 5 minutes and use the rules straight away. | Rural shops on 2G would otherwise wait 6 s on every miss. | `app/parse.js` unit tests with a fake connection and a fake clock. |
| 8 | **Pre-mortem tests for losing data.** Simulate storage that is full or throws, a crash halfway through a save, and the app being closed with an unsynced outbox, each end to end. Confirm the banner shows and that nothing is lost after a reload. | "We lost my entries" ends a pilot. | `data.test.js` and `sync.test.js` with failing backends, plus a smoke offline reload step that checks the entry survives. |
| 9 | **A cheap-phone budget.** Run the smoke test with 4× CPU throttling. Measure tap-to-reply time and the cost of `render()`. If home re-renders too much, re-render only the reply card on a voice turn. | A Redmi-class phone is the target, and lag reads as "it didn't hear me". | A smoke metric with a CI-checked threshold (a dev-only check, like the eval baseline). |
| 10 | **A "last backed up" line.** Settings shows "Backed up 2 min ago" or "3 entries waiting", in plain words. | Owners trust what they can see. Field staff also need it for check-ins. | A view test from a fake sync status. |

## P2: later
- **Customers screen:** fold "Add customer" behind a button so the list fills the screen.
- **Tamil and Hindi screen labels:** deferred again (Shankar's call, 2026-12-13).
- **A third miss:** offer "Type it instead" and focus the box. This only matters if item 2 doesn't fix most misses.

## Sources
- Shreyas Doshi on pre-mortems and the LNO framework: https://www.lennysnewsletter.com/p/episode-3-shreyas-doshi
- Amazon Alexa, handling errors gracefully: https://developer.amazon.com/en-US/alexa/alexa-haus/patterns-and-components/patterns-errors
- Voice UI systems, chapter 13 (recovery and reprompts): https://livebook.manning.com/book/voice-ui-systems/chapter-13
