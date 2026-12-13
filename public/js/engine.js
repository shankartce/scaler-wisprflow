// Munshi dialogue engine.
// Takes one transcript at a time, keeps a small state machine, and returns a reply:
//   { status: 'saved' | 'pending' | 'info' | 'error', text, en, lang, ...extras }
// Nothing is written to the ledger until the owner confirms. All price maths is here,
// in code — the parser (rules or LLM) only extracts names, quantities and intents.

import { parseRules, normalize } from './parser.js';
import { resolveCustomer, resolveItem, rankCustomers, rankItems, tokens, HONORIFICS, similarity } from './match.js';
import { extractDigits, UNIT_WORDS, rupees } from './numbers.js';
import { say, spoken, describeLines } from './replies.js';
import { buildBill, waLink } from './whatsapp.js';
import { parseSpokenDate, formatSpokenDate, isFutureDate } from './dates.js';
import { copilotBrief } from './core/collections.js';
import { slipCustomers } from './core/slips.js';
import { learnAliases } from './core/learn.js';

import { LARGE_AMOUNT, MIN_CONFIDENCE, YES_NO_MODES, DUPLICATE_WINDOW_MS } from './core/policy.js';

export { LARGE_AMOUNT, MIN_CONFIDENCE };

const ORDINALS = [
  ['first', 'one', '1', 'mudhal', 'mudhala', 'muthal', 'pehla', 'pehli', 'pehle', 'ek', 'onnu', 'first one'],
  ['second', 'two', '2', 'rendavathu', 'irandavathu', 'doosra', 'dusra', 'doosri', 'do', 'rendu'],
];

const titleCase = (s) => String(s).split(/\s+/).filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/** A parsed item as a draft line. `amount` is the rupees the owner said for it ("20 rupees tomato"), if any. */
const toLine = (i) => ({ name: i.name, qty: i.qty, unit: i.unit, itemId: null, amount: i.amount ?? null });
/** A line bought by rupee value: no quantity, the spoken amount is the price (no price list needed). */
const isAmountLine = (l) => l.qty == null && l.amount != null && Number(l.amount) > 0;

export function createEngine({ store, parse, now = Date.now } = {}) {
  // While a yes/no question is open, the parser may accept a yes one slip away ("yse").
  const rules = (text, yesNo = false) => parseRules(text,
    yesNo ? { customers: store.state.customers, items: store.state.items, expectYesNo: true } : store.state);
  const parseFn = parse || (async (text) => rules(text));

  let s = freshState();
  let meta = {}; // { source, parsed } for the handle() call in progress
  let failures = 0;
  let lang = 'en';

  function freshState() { return { mode: 'idle', draft: null, options: null, undoId: null, tries: 0, heard: null }; }
  function reset() { s = freshState(); }

  const name = (c) => store.displayName(c);

  const PARSER = { rules: 'rules', gemini: 'gemini-text', 'gemini-audio': 'gemini-audio', 'groq-whisper': 'groq-whisper' };
  /** Pilot tracking for a new draft: taken from the first command of the draft. */
  const track = (parsed, text) => ({
    source: meta.source, transcript: text, confidence: parsed.confidence,
    parser: PARSER[parsed.source] || 'rules', corrected: false,
    fixes: Array.isArray(meta.fixes) ? meta.fixes : [], // tap-to-fix chips used on this command (core/learn.js)
  });
  const markCorrected = () => { if (s.draft && s.draft.track) s.draft.track.corrected = true; };

  function reply(status, key, vars, extra = {}) {
    const r = say(key, lang, vars);
    const quiet = spoken(key, lang, vars); // what the speaker says: no running balance
    return { status, ...r, ...(quiet ? { say: { text: quiet.text, en: quiet.en } } : {}), mode: s.mode, ...extra };
  }
  /** Join two parts of a reply, keeping the speaker version in step. */
  function joined(a, b) {
    const out = { ...b, text: `${a.text} ${b.text}`, en: `${a.en} ${b.en}` };
    if (a.say || b.say) {
      const sa = a.say || a; const sb = b.say || b;
      out.say = { text: `${sa.text} ${sb.text}`, en: `${sa.en} ${sb.en}` };
    }
    return out;
  }
  function withPrefix(prefix, r) {
    if (!prefix) return r;
    return joined(prefix, r);
  }

  // ---------------------------------------------------------------- failures
  function suggestions(text) {
    const out = [];
    const seen = new Set();
    for (const w of tokens(normalize(text).join(' '))) {
      if (w.length < 3 || HONORIFICS.has(w)) continue;
      const c = rankCustomers(w, store.state.customers)[0];
      if (c && c.score >= 0.55 && c.score < 1 && !seen.has(c.customer.name)) {
        seen.add(c.customer.name); out.push({ from: w, to: c.customer.name.toLowerCase() });
      }
      const it = rankItems(w, store.state.items)[0];
      if (it && it.score >= 0.55 && it.score < 1 && !seen.has(it.item.name)) {
        seen.add(it.item.name); out.push({ from: w, to: it.item.name.toLowerCase() });
      }
    }
    for (const word of ['udhaar', 'paid', 'baaki', 'reminder']) {
      if (!text.toLowerCase().includes(word)) out.push({ from: null, to: word });
    }
    return out.slice(0, 8);
  }

  /**
   * The one known customer whose name opens a command that was otherwise missed, or null.
   * The words must cover the whole display name ("Lakshmi akka") or an alias; a bare first name counts
   * only when no other customer shares it, so "Lakshmi blah" never guesses between two Lakshmis.
   */
  function customerAtStart(text) {
    const toks = normalize(text);
    if (toks.length < 2) return null;
    const close = (names) => names.some((n) => {
      const nt = tokens(n);
      return nt.length && nt.length < toks.length && similarity(toks.slice(0, nt.length).join(' '), nt.join(' ')) >= 0.8;
    });
    const customers = store.state.customers;
    const full = customers.filter((c) => close([name(c), ...(c.honorific ? [] : [c.name]), ...(c.aliases || [])]));
    if (full.length) return full.length === 1 ? full[0] : null;
    const bare = customers.filter((c) => close([c.name]));
    if (bare.length !== 1) return null;
    const first = (c) => tokens(c.name)[0] || '';
    const sharing = customers.filter((c) => similarity(first(c), toks[0]) >= 0.8);
    return sharing.length === 1 ? bare[0] : null;
  }

  function fail(text) {
    failures++;
    const heard = failures === 1 && s.mode === 'idle' && customerAtStart(text || '');
    if (heard) {
      s.mode = 'heardCustomer'; s.heard = heard;
      return reply('pending', 'heardName', { name: name(heard) }, { missed: true });
    }
    if (failures >= 2) {
      return reply('error', 'sorryEdit', {}, { editable: text || '', chips: suggestions(text || '') });
    }
    return reply('error', 'sorry', {});
  }

  // ---------------------------------------------------------------- maths
  function normUnit(u) {
    if (!u) return null;
    const k = String(u).toLowerCase().trim();
    return UNIT_WORDS[k] || k;
  }

  /** Convert a spoken qty/unit into the item's own unit and price it. */
  function priceLine(line, item) {
    let qty = line.qty == null ? 1 : Number(line.qty);
    const spoken = normUnit(line.unit);
    if (spoken && spoken !== item.unit) {
      if (spoken === 'g' && item.unit === 'kg') qty = qty / 1000;
      else if (spoken === 'ml' && item.unit === 'litre') qty = qty / 1000;
      else if (spoken === 'dozen' && item.unit === 'piece') qty = qty * 12;
    }
    qty = Math.round(qty * 1000) / 1000;
    const amount = Math.round(qty * item.price);
    return { itemId: item.id, name: item.name, qty, unit: item.unit, price: item.price, amount };
  }

  /** A spoken weight or volume can be priced only for an item sold by weight or volume. */
  function convertible(spoken, unit) {
    if (spoken === 'g') return unit === 'kg' || unit === 'g';
    if (spoken === 'ml') return unit === 'litre' || unit === 'ml';
    return true;
  }

  const UNIT_SAID = {
    packet: { ta: 'பாக்கெட்', hi: 'पैकेट' }, piece: { ta: 'எண்ணிக்கை', hi: 'पीस' },
    litre: { ta: 'லிட்டர்', hi: 'लीटर' }, kg: { ta: 'கிலோ', hi: 'किलो' },
  };
  function askQty(it) {
    const en = it.unit === 'kg' ? 'kilo' : it.unit;
    const said = UNIT_SAID[it.unit] || { ta: en, hi: en };
    return reply('pending', 'askQty', { item: it.name, unit: { en, ...said }, units: { en: `${en}s`, ...said } });
  }

  function computeDraft(d) {
    if (d.kind === 'payment' || d.kind === 'opening') return { lines: [], total: Number(d.amount) };
    const lines = d.lines.map((l) => {
      if (!isAmountLine(l)) return priceLine(l, store.item(l.itemId));
      const it = l.itemId ? store.item(l.itemId) : null;
      return { itemId: it ? it.id : null, name: it ? it.name : titleCase(l.name), qty: null, unit: it ? it.unit : '', price: null, amount: Math.round(Number(l.amount)) };
    });
    if (!lines.length && d.amount != null) {
      lines.push({ itemId: null, name: 'Items', qty: 1, unit: '', price: Number(d.amount), amount: Math.round(Number(d.amount)) });
    }
    return { lines, total: lines.reduce((a, l) => a + l.amount, 0) };
  }

  // ---------------------------------------------------------------- flow
  function proceed(prefix) {
    const d = s.draft;

    // 1. Customer
    if (!d.customer) {
      if (!d.customerPhrase) { s.mode = 'askCustomer'; markCorrected(); return withPrefix(prefix, reply('pending', 'whichCustomer', {})); }
      const r = resolveCustomer(d.customerPhrase, store.state.customers);
      if (r.status === 'match') d.customer = r.customer;
      else if (r.status === 'ambiguous') {
        s.mode = 'choose'; s.options = r.options.slice(0, 3); markCorrected();
        return withPrefix(prefix, reply('pending', 'which', { a: name(s.options[0]), b: name(s.options[1]) },
          { chips: s.options.map((c) => ({ from: null, to: name(c), replaceAll: true })) }));
      } else if (r.status === 'unknown' && (d.kind === 'credit' || d.kind === 'opening')) {
        s.mode = 'newCustomer'; d.newName = r.name;
        return withPrefix(prefix, reply('pending', 'newCustomer', { name: r.name }));
      } else {
        const nm = r.name || d.customerPhrase;
        reset();
        return withPrefix(prefix, reply('error', 'noCustomer', { name: titleCase(nm) }));
      }
    }

    if (d.kind === 'reminder') return doReminder(d.customer, prefix);
    if (d.kind === 'query') { const c = d.customer; reset(); return withPrefix(prefix, answerBalance(c)); }
    if (d.kind === 'open') {
      const c = d.customer; reset();
      return withPrefix(prefix, { ...answerBalance(c), navigate: { screen: 'customer', id: c.id } });
    }

    // 2. Items (credit) / amount (payment)
    if (d.kind === 'credit') {
      for (const line of d.lines) {
        const it = line.itemId ? store.item(line.itemId) : resolveItem(line.name, store.state.items);
        if (isAmountLine(line)) {
          // "₹20 jeera": the owner said what it cost, so no price or pack size is needed. An unknown name stays
          // a plain line now and joins the price list (unconfirmed) only after the yes.
          line.itemId = it ? it.id : null;
          continue;
        }
        if (it && it.priceStatus !== 'unconfirmed' && it.price > 0) {
          line.itemId = it.id;
          if (!convertible(normUnit(line.unit), it.unit)) {
            // "200 grams butter" for an item sold per packet: the pack size is unknown, so ask, never guess.
            s.mode = 'askQty'; s.priceLine = line; markCorrected();
            return withPrefix(prefix, askQty(it));
          }
          continue;
        }
        if (it) {
          // Known item without a confirmed price: ask for it and confirm it in place.
          line.itemId = null; line.confirmItemId = it.id; line.newUnit = it.unit;
          s.mode = 'askPrice'; s.priceLine = line;
          return withPrefix(prefix, reply('pending', 'askPrice', { item: it.name, unit: it.unit === 'kg' ? 'kilo' : it.unit }));
        }
        s.mode = 'askPrice'; s.priceLine = line;
        const unit = normUnit(line.unit);
        const u = unit === 'g' ? 'kg' : unit === 'ml' ? 'litre' : unit || 'kg';
        line.newUnit = u;
        return withPrefix(prefix, reply('pending', 'askPrice', { item: titleCase(line.name), unit: u === 'kg' ? 'kilo' : u }));
      }
      if (!d.lines.length && d.amount == null) {
        s.mode = 'askItems'; markCorrected();
        return withPrefix(prefix, reply('pending', 'askItems', { name: name(d.customer) }));
      }
    }
    if (d.kind === 'opening') {
      if (d.amount == null || !(Number(d.amount) > 0)) {
        s.mode = 'askAmount'; markCorrected();
        return withPrefix(prefix, reply('pending', 'askOpeningAmount', { name: name(d.customer) }));
      }
      if (d.ts == null) {
        s.mode = 'askOpeningDate'; s.tries = 0;
        return withPrefix(prefix, reply('pending', 'askOpeningDate', { name: name(d.customer) }));
      }
    }
    if (d.kind === 'payment' && (d.amount == null || !(Number(d.amount) > 0))) {
      s.mode = 'askAmount'; markCorrected();
      return withPrefix(prefix, reply('pending', 'askAmount', { name: name(d.customer) }));
    }

    // 3. Read back and wait for confirmation
    const { lines, total } = computeDraft(d);
    d.computed = { lines, total };
    const bal = store.balance(d.customer.id);
    s.mode = 'confirm';
    if (d.kind === 'opening') {
      return withPrefix(prefix, reply('pending', 'openingReadback', {
        name: name(d.customer), amount: total, date: formatSpokenDate(d.ts, lang, now()), total: bal + total,
      }, { draft: preview() }));
    }
    if (d.kind === 'payment') {
      return withPrefix(prefix, reply('pending', 'paymentReadback',
        { name: name(d.customer), amount: total, total: bal - total }, { draft: preview() }));
    }
    return withPrefix(prefix, reply('pending', 'readback', {
      name: name(d.customer), items: describeLines(lines), amount: total, total: bal + total,
    }, { draft: preview() }));
  }

  function preview() {
    const d = s.draft;
    if (!d || !d.computed) return null;
    return {
      kind: d.kind, customer: name(d.customer), lines: d.computed.lines, total: d.computed.total,
      balanceAfter: store.balance(d.customer.id) + (d.kind === 'payment' ? -1 : 1) * d.computed.total,
    };
  }

  /** Item lines as a comparable key: "i1:2|i2:1". */
  const linesKey = (lines) => lines.map((l) => (l.qty == null ? `${l.itemId || l.name}:₹${l.amount}` : `${l.itemId}:${l.qty}`)).sort().join('|');

  /**
   * True when a live entry with the same customer, kind, amount and items was recorded in the last
   * DUPLICATE_WINDOW_MS (owners repeat an entry when unsure the first one saved). Opening balances never ask.
   */
  function isDuplicate(d) {
    if (d.duplicateOk || d.kind === 'opening') return false;
    const key = linesKey(d.computed.lines);
    return store.entriesFor(d.customer.id).some((e) => !e.voidedAt && e.type === d.kind &&
      e.amount === d.computed.total && Math.abs(now() - e.ts) <= DUPLICATE_WINDOW_MS &&
      linesKey(e.items || []) === key);
  }

  function commit() {
    const d = s.draft;
    const { lines, total } = d.computed;
    // Confirmed: an unknown item bought by rupee value joins the price list, with no price until the owner sets one.
    for (const l of lines) {
      if (l.itemId || l.qty != null) continue;
      const known = resolveItem(l.name, store.state.items);
      const it = known || store.addItem({ name: l.name, aliases: [l.name.toLowerCase()], unit: 'kg', priceStatus: 'unconfirmed' });
      l.itemId = it.id; l.unit = it.unit;
    }
    const t = d.track || {};
    const entry = store.addEntry({
      customerId: d.customer.id, type: d.kind, items: lines, amount: total, method: d.method,
      ...(d.kind === 'opening' ? { ts: d.ts } : {}),
      source: t.source, outcome: t.corrected ? 'corrected' : 'first_time',
      transcript: t.transcript, confidence: t.confidence, parser: t.parser,
    });
    const c = d.customer;
    reset();
    failures = 0;
    const bal = store.balance(c.id);
    // Confirmed: the misheard words the owner fixed become aliases (never before a yes).
    const learned = (t.fixes || []).length
      ? learnAliases({ store, fixes: t.fixes, customerId: c.id, itemIds: lines.map((l) => l.itemId).filter(Boolean) })
      : [];
    const r = d.kind === 'payment'
      ? reply('saved', 'paymentSaved', { name: name(c), amount: total, total: bal }, { entry })
      : reply('saved', 'saved', { name: name(c), total: bal }, { entry });
    if (!learned.length) return r;
    const l = learned[0];
    const note = say('learned', lang, { from: l.from, to: l.to });
    return { ...joined(r, { ...r, text: note.text, en: note.en, say: undefined }), learned };
  }

  function applyCorrection(parsed) {
    const d = s.draft;
    markCorrected();
    if (d.kind === 'opening') { // an old balance has no item lines: only a spoken amount changes it
      if (parsed.amount != null) d.amount = parsed.amount;
      return proceed();
    }
    if (d.kind === 'payment') {
      const amt = parsed.amount ?? (parsed.items[0] && parsed.items[0].qty);
      if (amt != null) d.amount = amt;
      return proceed();
    }
    for (const p of parsed.items || []) {
      const it = resolveItem(p.name, store.state.items);
      const idx = d.lines.findIndex((l) =>
        (it && l.itemId === it.id) || similarity(l.name, p.name) > 0.8);
      if (parsed.remove || p.qty === 0) {
        if (idx >= 0) d.lines.splice(idx, 1);
        continue;
      }
      if (idx >= 0) {
        const l = d.lines[idx];
        if (p.amount != null && p.qty == null) { l.amount = p.amount; l.qty = null; } // "no, tomato 30 rupees"
        else if (p.qty != null) { l.qty = p.qty; l.amount = null; }
        if (p.unit) l.unit = p.unit;
      } else {
        d.lines.push({ ...toLine(p), itemId: it ? it.id : null });
      }
    }
    if (parsed.amount != null && !(parsed.items || []).length) d.amount = parsed.amount;
    return proceed();
  }

  /** "Tomato ₹40, Onion ₹35" */
  const ratesList = (rates) => rates.map((r) => `${store.item(r.itemId).name} ${rupees(r.price)}`).join(', ');

  /** "today rate tomato 40, onion 35": one read-back for every rate, saved only on a yes. */
  function askRates(parsed, text) {
    const rates = [];
    for (const p of parsed.items) {
      const it = resolveItem(p.name, store.state.items);
      if (!it || !(Number(p.amount) > 0) || rates.some((r) => r.itemId === it.id)) return fail(text);
      rates.push({ itemId: it.id, price: Number(p.amount) });
    }
    failures = 0;
    s.mode = 'priceChange'; s.draft = { kind: 'price', rates };
    return reply('pending', 'ratesAsk', { list: ratesList(rates) });
  }

  // ---------------------------------------------------------------- answers
  function answerBalance(c) {
    return reply('info', 'balance', { name: name(c), total: store.balance(c.id) },
      { list: [{ id: c.id, name: name(c), balance: store.balance(c.id) }] });
  }

  function answerQuery(parsed) {
    const all = store.customersByDue();
    if (parsed.amount != null) {
      const over = all.filter((c) => c.balance > parsed.amount);
      const list = over.map((c) => ({ id: c.id, name: name(c), balance: c.balance }));
      if (!over.length) return reply('info', 'overNone', { amount: parsed.amount }, { list });
      const spoken = list.slice(0, 3).map((c) => `${c.name} ${rupees(c.balance)}`).join(', ');
      return reply('info', 'overList', { count: over.length, amount: parsed.amount, list: spoken }, { list });
    }
    if (parsed.customer) {
      s.draft = { kind: 'query', customerPhrase: parsed.customer };
      return proceed();
    }
    const due = all.filter((c) => c.balance > 0);
    const list = due.map((c) => ({ id: c.id, name: name(c), balance: c.balance }));
    const total = due.reduce((a, c) => a + c.balance, 0);
    return reply('info', 'totalDue', {
      total, count: due.length,
      list: list.slice(0, 2).map((c) => `${c.name} ${rupees(c.balance)}`).join(', '),
    }, { list });
  }

  function doReminder(c, prefix) {
    reset();
    const bal = store.balance(c.id);
    if (bal <= 0) return withPrefix(prefix, reply('info', 'noDue', { name: name(c) }));
    const bill = buildBill(store, c);
    return withPrefix(prefix, reply('info', 'reminder', { name: name(c), total: bal },
      { link: waLink(c.phone, bill), bill, customerId: c.id }));
  }

  /** Collections Copilot: who to chase today, highest priority first (the brief card shows the same rows). */
  function answerChase() {
    const brief = copilotBrief(store, now());
    const list = brief.map((r) => ({ id: r.id, name: r.name, balance: r.balance }));
    if (!brief.length) return reply('info', 'chaseNone', {}, { list, brief });
    const DAYS = { en: 'days', ta: 'நாள்', hi: 'दिन' };
    const spoken = (lng) => brief.map((r) => `${r.name} ${rupees(r.balance)}, ${r.days} ${DAYS[lng]}`).join('; ');
    return reply('info', 'chaseList', { count: brief.length, list: { en: spoken('en'), ta: spoken('ta'), hi: spoken('hi') } },
      { list, brief });
  }

  function remindAll() {
    const due = store.customersByDue().filter((c) => c.balance > 0);
    const links = due.map((c) => ({ name: name(c), balance: c.balance, link: waLink(c.phone, buildBill(store, c)) }));
    return reply('info', 'reminderAll', { count: due.length }, { links });
  }

  // ---------------------------------------------------------------- fresh commands
  function startCommand(parsed, text) {
    if (!parsed || parsed.intent === 'unknown' || (parsed.confidence ?? 1) < MIN_CONFIDENCE) return fail(text);
    switch (parsed.intent) {
      case 'credit':
      case 'correction': {
        if (parsed.remove) return fail(text);
        const lines = (parsed.items || []).map(toLine);
        s.draft = { kind: 'credit', customerPhrase: parsed.customer, lines, amount: parsed.amount ?? null, track: track(parsed, text) };
        failures = 0;
        return proceed();
      }
      case 'opening':
        s.draft = { kind: 'opening', customerPhrase: parsed.customer, amount: parsed.amount ?? null, ts: null, track: track(parsed, text) };
        failures = 0;
        return proceed();
      case 'payment':
        s.draft = { kind: 'payment', customerPhrase: parsed.customer, amount: parsed.amount, method: parsed.method || 'cash', track: track(parsed, text) };
        failures = 0;
        return proceed();
      case 'query':
        failures = 0;
        return answerQuery(parsed);
      case 'undo': {
        failures = 0;
        const last = store.lastEntry();
        if (!last) return reply('info', 'nothingToUndo', {});
        s.mode = 'undo'; s.undoId = last.id;
        const c = store.customer(last.customerId);
        return reply('pending', 'undoAsk', { name: c ? name(c) : '', amount: last.amount, kind: last.type }, { entry: last });
      }
      case 'chase':
        failures = 0;
        return answerChase();
      case 'slips': {
        failures = 0;
        const n = slipCustomers(store, now()).length;
        if (!n) return reply('info', 'slipsNone', {});
        return reply('info', 'slipsOpen', { count: n, people: n === 1 ? 'customer' : 'customers' }, { navigate: { screen: 'slips' } });
      }
      case 'open':
        failures = 0;
        s.draft = { kind: 'open', customerPhrase: parsed.customer };
        return proceed();
      case 'price': {
        if ((parsed.items || []).length >= 2) return askRates(parsed, text);
        const it = resolveItem(parsed.items[0].name, store.state.items);
        if (!it || !(Number(parsed.amount) > 0)) return fail(text);
        failures = 0;
        s.mode = 'priceChange'; s.draft = { kind: 'price', itemId: it.id, price: Number(parsed.amount) };
        const unit = it.unit === 'kg' ? 'kilo' : it.unit;
        return it.price > 0 && it.priceStatus !== 'unconfirmed'
          ? reply('pending', 'priceChangeAsk', { item: it.name, old: rupees(it.price), price: Number(parsed.amount), unit })
          : reply('pending', 'priceNewAsk', { item: it.name, price: Number(parsed.amount), unit });
      }
      case 'reminder':
        failures = 0;
        if (parsed.all) return remindAll();
        if (!parsed.customer) { s.draft = { kind: 'reminder' }; s.mode = 'askCustomer'; return reply('pending', 'whichCustomer', {}); }
        s.draft = { kind: 'reminder', customerPhrase: parsed.customer };
        return proceed();
      case 'name':
        // A bare name: assume they want that customer's balance.
        if (resolveCustomer(parsed.customer, store.state.customers).status === 'unknown') return fail(text);
        failures = 0;
        s.draft = { kind: 'query', customerPhrase: parsed.customer };
        return proceed();
      default:
        return fail(text);
    }
  }

  function chooseOption(text) {
    const toks = tokens(normalize(text).join(' '));
    for (let i = 0; i < ORDINALS.length && i < s.options.length; i++) {
      if (toks.length <= 2 && toks.some((t) => ORDINALS[i].includes(t))) return s.options[i];
    }
    const ranked = rankCustomers(text, s.options);
    if (ranked.length && ranked[0].score >= 0.75 &&
        (ranked.length < 2 || ranked[0].score - ranked[1].score >= 0.1)) return ranked[0].customer;
    // Honorific only ("akka")
    const hon = toks.find((t) => HONORIFICS.has(t));
    if (hon) {
      const m = s.options.filter((c) => c.honorific && similarity(c.honorific, hon) > 0.8);
      if (m.length === 1) return m[0];
    }
    return null;
  }

  // ---------------------------------------------------------------- main entry
  async function handle(raw, callMeta = {}) {
    meta = callMeta || {};
    const text = String(raw || '').trim();
    if (!text) return fail('');
    const quick = rules(text, YES_NO_MODES.has(s.mode));
    // A reply that is neither yes, no nor a command: ask again, never cancel on it.
    const unclear = quick.intent === 'unknown' || quick.intent === 'name';
    const shortReply = ['confirm', 'deny', 'cancel', 'number', 'name'].includes(quick.intent);
    // Reply in the language of the last full command; "sari" / "haan" don't switch it.
    if (!shortReply) lang = quick.lang;

    if (quick.intent === 'cancel' && s.mode !== 'idle') { reset(); return reply('info', 'cancelled', {}); }

    switch (s.mode) {
      case 'confirm': {
        if (quick.intent === 'confirm') {
          if (isDuplicate(s.draft)) {
            s.mode = 'duplicate';
            return reply('pending', 'duplicate', { name: name(s.draft.customer) }, { draft: preview() });
          }
          if (s.draft.computed.total > LARGE_AMOUNT && !s.draft.largeOk) {
            s.mode = 'large';
            return reply('pending', 'large', { amount: s.draft.computed.total }, { draft: preview() });
          }
          return commit();
        }
        if (quick.intent === 'deny') { markCorrected(); return reply('pending', 'askChange', {}, { draft: preview() }); }
        if (s.draft.kind === 'opening') {
          const ts = parseSpokenDate(text, now());
          if (ts != null) { markCorrected(); s.draft.ts = ts; return proceed(); }
          if (isFutureDate(text, now())) return reply('pending', 'futureDate', {}, { draft: preview() });
        }
        if (quick.intent === 'number' && (s.draft.kind === 'payment' || s.draft.kind === 'opening')) { markCorrected(); s.draft.amount = quick.amount; return proceed(); }
        const p = quick.intent === 'correction' || quick.intent === 'credit' || quick.intent === 'payment' ? quick : await parseFn(text);
        if (p.customer && (p.intent === 'credit' || p.intent === 'payment')) {
          const r = resolveCustomer(p.customer, store.state.customers);
          const same = r.status === 'match' && r.customer.id === s.draft.customer.id;
          if (!same) { reset(); return startCommand(p, text); }
        }
        if ((p.items && p.items.length) || p.amount != null) return applyCorrection(p);
        return reply('pending', 'confirmPrompt', {}, { draft: preview() });
      }
      case 'priceChange': {
        if (s.draft.rates) { // several rates at once: yes saves all, a bare number is unclear
          if (quick.intent === 'confirm') {
            const list = ratesList(s.draft.rates);
            for (const r of s.draft.rates) { store.confirmPrice(r.itemId, r.price); store.addEvent({ type: 'price_set', itemId: r.itemId, ts: now() }); }
            reset();
            return reply('saved', 'ratesSaved', { list });
          }
          if (unclear || quick.intent === 'number') return reply('pending', 'yesOrNo', {});
          reset();
          return reply('info', 'cancelled', {});
        }
        if (quick.intent === 'confirm') {
          store.addEvent({ type: 'price_set', itemId: s.draft.itemId, ts: now() });
          const it = store.confirmPrice(s.draft.itemId, s.draft.price);
          reset();
          return reply('saved', 'priceSaved', { item: it.name, price: it.price, unit: it.unit === 'kg' ? 'kilo' : it.unit });
        }
        if (quick.intent === 'number') { s.draft.price = quick.amount; return reply('pending', 'priceNewAsk', { item: store.item(s.draft.itemId).name, price: quick.amount, unit: store.item(s.draft.itemId).unit === 'kg' ? 'kilo' : store.item(s.draft.itemId).unit }); }
        if (unclear) return reply('pending', 'yesOrNo', {});
        reset();
        return reply('info', 'cancelled', {});
      }
      case 'duplicate':
        if (quick.intent === 'confirm') {
          s.draft.duplicateOk = true;
          if (s.draft.computed.total > LARGE_AMOUNT && !s.draft.largeOk) {
            s.mode = 'large';
            return reply('pending', 'large', { amount: s.draft.computed.total }, { draft: preview() });
          }
          return commit();
        }
        if (unclear) return reply('pending', 'yesOrNo', {}, { draft: preview() });
        reset();
        return reply('info', 'cancelled', {});

      case 'large':
        if (quick.intent === 'confirm') { s.draft.largeOk = true; return commit(); }
        if (unclear) return reply('pending', 'yesOrNo', {}, { draft: preview() });
        s.mode = 'confirm'; markCorrected();
        return reply('pending', 'askChange', {}, { draft: preview() });

      case 'choose': {
        const c = chooseOption(text);
        if (!c) {
          return reply('pending', 'which', { a: name(s.options[0]), b: name(s.options[1]) },
            { chips: s.options.map((o) => ({ from: null, to: name(o), replaceAll: true })) });
        }
        s.draft.customer = c; s.options = null;
        return proceed();
      }
      case 'newCustomer':
        if (quick.intent === 'confirm') {
          s.mode = 'askPhone'; s.tries = 0;
          return reply('pending', 'askPhone', { name: s.draft.newName });
        }
        if (unclear) return reply('pending', 'yesOrNo', {});
        reset();
        return reply('info', 'cancelled', {});

      case 'askPhone': {
        const toks = normalize(text);
        const digits = extractDigits(toks);
        const skip = toks.some((t) => ['skip', 'later', 'illa', 'nahi', 'no', 'venam'].includes(t));
        if (digits.length >= 10 || skip || s.tries >= 1) {
          const phone = digits.length >= 10 ? digits.slice(-10) : '';
          const c = store.addCustomer({ name: s.draft.newName, phone, lang: lang === 'en' ? 'ta' : lang });
          s.draft.customer = c;
          return proceed(say('customerAdded', lang, { name: c.name }));
        }
        s.tries++;
        return reply('pending', 'phoneAgain', {});
      }
      case 'askPrice': {
        const toks = normalize(text);
        const priceQ = quick.amount ?? (quick.items && quick.items[0] && quick.items[0].qty);
        const line = s.priceLine;
        if (priceQ == null || !(priceQ > 0)) {
          return reply('pending', 'askPrice', { item: titleCase(line.name), unit: line.newUnit === 'kg' ? 'kilo' : line.newUnit });
        }
        if (line.confirmItemId) {
          const it = store.confirmPrice(line.confirmItemId, priceQ);
          line.itemId = it.id; line.confirmItemId = null;
          s.priceLine = null;
          return proceed(say('priceSaved', lang, { item: it.name, price: it.price, unit: it.unit === 'kg' ? 'kilo' : it.unit }));
        }
        const spokenUnit = toks.map((t) => UNIT_WORDS[t]).find(Boolean);
        const unit = spokenUnit && !['g', 'ml'].includes(spokenUnit) ? spokenUnit : line.newUnit;
        const it = store.addItem({ name: titleCase(line.name), aliases: [line.name.toLowerCase()], unit, price: priceQ });
        line.itemId = it.id;
        s.priceLine = null;
        return proceed(say('priceSaved', lang, { item: it.name, price: it.price, unit: unit === 'kg' ? 'kilo' : unit }));
      }
      case 'askQty': {
        const line = s.priceLine;
        const it = store.item(line.itemId);
        const qty = quick.amount ?? (quick.items && quick.items[0] && quick.items[0].qty);
        if (qty == null || !(qty > 0)) return askQty(it);
        line.qty = qty; line.unit = it.unit;
        s.priceLine = null;
        return proceed();
      }
      case 'askOpeningDate': {
        let ts = parseSpokenDate(text, now());
        if (ts == null && s.tries < 1) {
          s.tries++; markCorrected();
          if (isFutureDate(text, now())) return reply('pending', 'futureDate', {});
          return reply('pending', 'askOpeningDate', { name: name(s.draft.customer) });
        }
        let prefix = null;
        if (ts == null) { ts = now(); prefix = say('dateDefaulted', lang); }
        s.draft.ts = ts;
        return proceed(prefix);
      }
      case 'heardCustomer': {
        // Only the name was caught: the follow-up says what was taken or paid.
        const c = s.heard;
        const p = ['payment', 'credit', 'correction'].includes(quick.intent) ? quick : await parseFn(text);
        reset();
        if (p.customer && ['credit', 'payment', 'opening', 'query', 'reminder', 'open', 'undo', 'chase', 'price'].includes(p.intent)) {
          return startCommand(p, text); // a full new command wins
        }
        const ok = (p.confidence ?? 1) >= MIN_CONFIDENCE;
        if (ok && p.intent === 'payment' && p.amount != null) {
          s.draft = { kind: 'payment', customer: c, amount: p.amount, method: p.method || 'cash', track: track(p, text) };
        } else if (ok && (p.intent === 'credit' || p.intent === 'correction') && !p.remove && ((p.items || []).length || p.amount != null)) {
          const lines = (p.items || []).map(toLine);
          s.draft = { kind: 'credit', customer: c, lines, amount: p.amount ?? null, track: track(p, text) };
        } else {
          return fail(text);
        }
        failures = 0;
        markCorrected();
        return proceed();
      }
      case 'askCustomer': {
        const phrase = quick.customer || text;
        s.draft.customerPhrase = phrase;
        return proceed();
      }
      case 'askAmount': {
        const amt = quick.amount ?? (quick.items && quick.items[0] && quick.items[0].qty);
        if (amt == null) return reply('pending', 'askAmount', { name: name(s.draft.customer) });
        s.draft.amount = amt;
        return proceed();
      }
      case 'askItems': {
        const p = await parseFn(text);
        const items = p.items || [];
        if (!items.length && p.amount == null) return reply('pending', 'askItems', { name: name(s.draft.customer) });
        s.draft.lines = items.map(toLine);
        s.draft.amount = p.amount ?? null;
        return proceed();
      }
      case 'undo': {
        if (quick.intent === 'confirm') {
          const removed = store.voidEntry(s.undoId, 'undo');
          if (removed) store.setEntryOutcome(removed.id, 'undone');
          reset();
          if (!removed) return reply('info', 'nothingToUndo', {});
          const c = store.customer(removed.customerId);
          return reply('saved', 'undoDone', { name: c ? name(c) : '', total: c ? store.balance(c.id) : 0 });
        }
        if (unclear) return reply('pending', 'yesOrNo', {});
        reset();
        return reply('info', 'cancelled', {});
      }
      default: {
        if (['confirm', 'deny', 'number'].includes(quick.intent)) return fail(text);
        // Undo / confirm-style commands are cheap to detect locally; everything else may go to the LLM.
        const p = quick.intent === 'undo' ? quick : (meta.parsed || await parseFn(text));
        return startCommand(p, text);
      }
    }
  }

  return {
    handle,
    reset() { reset(); failures = 0; },
    get mode() { return s.mode; },
    get draft() { return preview(); },
    get lang() { return lang; },
  };
}
