# Counter friction: implementation plan (2026-12-13)

Design: [`../specs/2026-12-13-counter-friction-design.md`](../specs/2026-12-13-counter-friction-design.md).
Every step writes a failing test first; `npm test`, `npm run typecheck` and `npm run eval -- --check` stay green.

- [ ] **Loose ₹ lines:** parser binds a spoken rupee amount to its item (`items[i].amount`); engine amount lines skip
  `askPrice`/`askQty`; unknown names join the price list unconfirmed after the yes; Gemini prompt + sanitize; bill
  and customer detail render "Jeera ₹20"; eval slice `loose.jsonl`.
- [ ] **Day's rate:** several rates in one confirm; "Today's rates" on the day card for items whose price moves.
- [ ] **Private read-back:** `*Say` replies without the balance; `speak` uses them unless the earpiece is armed.
- [ ] **Barge-in:** `app/barge-in.js` (`isEcho`, `acceptBargeIn`); the reply window opens as a yes/no read-back
  starts. Needs the Android spike before it is trusted in the field.
- [ ] **End-of-day slips:** `core/slips.js`, `buildSlip`, the slips queue, a day-card chip and a `slips` voice intent.
- [ ] **Docs:** pilot handbook questions, README, CLAUDE.md (amount line, `say`, barge-in, slips, two invariant texts).
- [ ] **Verify:** tests, typecheck, eval, smoke diff against `main`.
- [ ] **On a phone:** the barge-in spike (speaker and earpiece) and one counter-noise check.
