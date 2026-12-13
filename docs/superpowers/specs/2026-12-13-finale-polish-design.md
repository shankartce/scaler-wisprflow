# Finale polish: edge cases, deck to the jury's rubric, demo plan

- **Status:** draft 2026-12-13, waiting for approval. Submission closes 2:30 PM IST (Google Form: GitHub link, PowerPoint, optional live link).
- **Decided with Shankar:** a balanced split (deck about 1 h, edge cases about 1.5 h, rehearsal 30 min). Real-user notes come
  from Shankar. The deck becomes a `.pptx`. The demo runs on an Android phone, a laptop and Wispr Flow. The hero feature
  after the core task is the Collections Copilot. Competitors are named.
- **Rules:** a failing test comes first. Every new reply has en/ta/hi variants. `npm test`, `npm run typecheck` and
  `npm run eval -- --check` stay green. Run a smoke diff before and after: no existing reply or balance changes except
  the intended ones.

## 1. Edge cases (engine and parser)

| # | Case | Today | After | Proof |
|---|---|---|---|---|
| E1 | **Duplicate guard.** The same customer, kind, items and amount are confirmed within 2 min of a saved, unvoided entry | Saved twice | At "Correct?" + yes: "Same as the entry 1 minute ago. Save again?" (mode `duplicate`, a yes/no step: yes saves, no cancels, unclear re-asks). The large-amount check still runs after it | `engine.test.js`: repeat → question; yes → 2 entries; no → 1 entry; repeat after undo → no question; balances checked |
| E2 | **Grams or ml on an item sold per packet or piece** ("200 grams butter") | Read as 200 packets → ₹11,600 (only the ₹3,000 check catches it) | Items carry no pack size (a schema change would need a migration), so ask: "Amul butter is sold per packet. How many packets?" (mode `askQty`; a number answers, cancel cancels). No guessing | `engine.test.js` × en/ta/hi, final balance; golden eval row |
| E3 | **"yes do it" / "haan kar do" / "sari pannu" in a yes/no step** | "do" read as Hindi 2 → not a yes | While `ctx.expectYesNo`, a reply that starts with an explicit yes word and whose other words are only filler or action words (do it, kar do, pannunga, go ahead, save) is a yes. "no" in the reply always wins. Outside yes/no steps nothing changes, so "do packet milk" is still 2 | `parser.test.js` + yesno golden rows; a holdout check that the numbers are unchanged |
| E4 | **Slow network** | Every unsure command waits up to 6 s for Gemini | `createHybridParser` gets a circuit breaker: after 2 Gemini timeouts or failures in a row, or when `navigator.connection.effectiveType` is `2g`/`slow-2g`, skip Gemini for 5 min (rules answer at once); one success resets it. Settings → For the Munshi team shows "Offline understanding (slow network)" | `app/parse` unit tests with a fake clock, a fake api and a fake connection |

Out of scope: pack sizes on items (needs a migration and your approval), Tamil/Hindi screen labels (deferred again).

## 2. Deck (`docs/deck.html` → PDF and `.pptx`), mapped to the four 25% criteria

- **Problem and market:** add a slide of real-user evidence from Shankar's notes (quotes, how often entries are missed, what it costs).
- **Competitive edge:** replace the bolkhata.in comparison with Khatabook, OkCredit, Vyapar, WhatsApp voice-note bots and paper.
  Only claims that can be sourced. Then: why switch (hands-free capture at the moment of the sale) and what is hard to copy
  (the shop's learned words and price list, distribution through FMCG salesmen, trust from read-back).
- **Technical depth:** keep it, and name what we built ourselves vs the APIs (the rule parser, the sound-key matcher, the
  engine, the Copilot, the eval) and Wispr Flow mode.
- **Risks:** add "What we don't know yet" (will owners speak in front of customers, accuracy in a real hall, willingness
  to pay, consent for customer phone numbers).
- **`.pptx`:** generated from the same content with `python-pptx` in the scratchpad (a dev-only tool, not shipped), with
  editable text and the deck's colours.

## 3. Demo (2–3 min) and context

- Script: credit with read-back → a "no, milk two" correction → "sari" → a payment in Tamil → "who should I chase today?"
  → Remind these 3 → a WhatsApp bill. Backup: the laptop with typed chips. Wispr Flow: one dictated command.
- Update `docs/finale-runbook.md` (the demo script, prepared answers to "what if the AI fails / what did you build /
  who is the user", known gaps), `README.md` (new edge cases) and `CLAUDE.md` (new modes and the circuit breaker).
