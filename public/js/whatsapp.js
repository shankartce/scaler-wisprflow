// Itemised WhatsApp bill in the customer's preferred language, sent through a wa.me link.
// No WhatsApp API or key is needed: the owner's own WhatsApp opens with the text prefilled.

import { rupees, lineLabel } from './numbers.js';
import { todaysEntries } from './core/slips.js';

const L = {
  en: {
    hello: 'Hello {name},', intro: 'Your account at {shop}:', opening: 'Earlier balance',
    paid: 'Paid', total: 'Total due', thanks: 'Please pay when convenient. Thank you!',
    today: 'Today at {shop} ({date}):', check: 'If anything is wrong, please tell us today. Thank you!',
  },
  ta: {
    hello: 'வணக்கம் {name},', intro: '{shop} கணக்கு விவரம்:', opening: 'முந்தைய பாக்கி',
    paid: 'கொடுத்தது', total: 'மொத்த பாக்கி', thanks: 'வசதிப்படும்போது செலுத்துங்கள். நன்றி!',
    today: '{shop} இன்று ({date}):', check: 'ஏதாவது தவறு இருந்தால் இன்றே சொல்லுங்கள். நன்றி!',
  },
  hi: {
    hello: 'नमस्ते {name},', intro: '{shop} में आपका हिसाब:', opening: 'पिछला बाकी',
    paid: 'जमा', total: 'कुल बाकी', thanks: 'सुविधा से भुगतान करें. धन्यवाद!',
    today: '{shop} में आज ({date}):', check: 'कुछ गलत हो तो आज ही बताएं. धन्यवाद!',
  },
};

/**
 * The closing line by tone (Collections Copilot). 'gentle' is the original thank-you line, so a bill with no tone
 * reads exactly as before. {days} is filled from the brief; the amount is never in this line (it is in the bill).
 */
const CLOSE = {
  en: {
    normal: 'A gentle reminder: please clear the balance this week. Thank you!',
    firm: 'This balance has been pending for {days} days. Please pay it within 3 days. Thank you.',
  },
  ta: {
    normal: 'இந்த வாரத்திற்குள் பாக்கியைச் செலுத்துங்கள். நன்றி!',
    firm: 'இந்த பாக்கி {days} நாட்களாக நிலுவையில் உள்ளது. தயவுசெய்து 3 நாட்களுக்குள் செலுத்துங்கள். நன்றி.',
  },
  hi: {
    normal: 'कृपया इस हफ़्ते बाकी चुका दें. धन्यवाद!',
    firm: 'यह बाकी {days} दिनों से बकाया है. कृपया 3 दिन में भुगतान करें. धन्यवाद.',
  },
};

/** The closing line for `tone` in `lang`, or `fallback` (the gentle thank-you) when there is no tone. */
export function closingLine(lang, tone, days, fallback) {
  const t = CLOSE[lang] && CLOSE[lang][tone];
  return t ? t.replace('{days}', String(days ?? '')) : fallback;
}

function fmtDate(ts) {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function buildBill(store, customer, { maxEntries = 12, tone = null, days = null } = {}) {
  const lang = L[customer.lang] ? customer.lang : 'en';
  const t = L[lang];
  const name = store.displayName(customer);
  const shop = store.state.settings.shopName || 'our shop';
  const entries = store.entriesFor(customer.id).slice().reverse(); // oldest first
  const recent = entries.slice(-maxEntries);
  const older = entries.slice(0, entries.length - recent.length);
  const olderBalance = older.reduce((s, e) => s + (e.type === 'payment' ? -e.amount : e.amount), 0);

  const lines = [t.hello.replace('{name}', name), t.intro.replace('{shop}', shop), ''];
  if (olderBalance) lines.push(`${t.opening}: ${rupees(olderBalance)}`);
  for (const e of recent) {
    if (e.type === 'opening') { lines.push(`${fmtDate(e.ts)}  ${t.opening}: ${rupees(e.amount)}`); continue; }
    if (e.type === 'payment') { lines.push(`${fmtDate(e.ts)}  ${t.paid}: -${rupees(e.amount)}`); continue; }
    lines.push(`${fmtDate(e.ts)}  ${rupees(e.amount)}`);
    for (const it of e.items || []) {
      if (!Number.isFinite(it.amount)) continue; // never print an unpriced line
      lines.push(`   • ${lineLabel(it)} = ${rupees(it.amount)}`);
    }
  }
  lines.push('', `*${t.total}: ${rupees(store.balance(customer.id))}*`, '', closingLine(lang, tone, days, t.thanks));
  return lines.join('\n');
}

/**
 * Today's slip: what the customer took and paid today, line by line, and the balance, asking them to say today
 * if anything is wrong. In the customer's language; sent only through the owner's tap (wa.me).
 */
export function buildSlip(store, customer, now = Date.now()) {
  const lang = L[customer.lang] ? customer.lang : 'en';
  const t = L[lang];
  const shop = store.state.settings.shopName || 'our shop';
  const lines = [t.hello.replace('{name}', store.displayName(customer)), t.today.replace('{shop}', shop).replace('{date}', fmtDate(now)), ''];
  for (const e of todaysEntries(store, customer.id, now)) {
    if (e.type === 'payment') { lines.push(`${t.paid}: -${rupees(e.amount)}`); continue; }
    const items = (e.items || []).filter((it) => Number.isFinite(it.amount)); // never print an unpriced line
    if (!items.length) { lines.push(`   • ${rupees(e.amount)}`); continue; }
    for (const it of items) lines.push(`   • ${lineLabel(it)} = ${rupees(it.amount)}`);
  }
  lines.push('', `*${t.total}: ${rupees(store.balance(customer.id))}*`, '', t.check);
  return lines.join('\n');
}

export function waLink(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  const intl = digits.length === 10 ? '91' + digits : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/** Customers who owe at least `min`, highest first, for the reminder queue. */
export function dueCustomers(store, { min = 1 } = {}) {
  return store.customersByDue()
    .filter((c) => c.balance >= min)
    .map((c) => ({
      customer: store.customer(c.id),
      balance: c.balance,
      hasPhone: String(c.phone || '').replace(/\D/g, '').length >= 10,
    }));
}

const SPEECH = {
  en: {
    hello: 'Hello {name}.', from: 'This is {shop}.', credit: 'On {date}, {items}, {amount} rupees.',
    creditPlain: 'On {date}, {amount} rupees.', paid: 'On {date}, you paid {amount} rupees.',
    earlier: 'Earlier balance {amount} rupees.', total: 'Total due {total} rupees.',
    thanks: 'Please pay when convenient. Thank you.',
  },
  ta: {
    hello: 'வணக்கம் {name}.', from: '{shop} கடையிலிருந்து பேசுகிறோம்.', credit: '{date} அன்று {items}, {amount} ரூபாய்.',
    creditPlain: '{date} அன்று {amount} ரூபாய்.', paid: '{date} அன்று {amount} ரூபாய் கொடுத்தீர்கள்.',
    earlier: 'முந்தைய பாக்கி {amount} ரூபாய்.', total: 'மொத்த பாக்கி {total} ரூபாய்.',
    thanks: 'வசதிப்படும்போது செலுத்துங்கள். நன்றி.',
  },
  hi: {
    hello: 'नमस्ते {name}.', from: '{shop} से बोल रहे हैं.', credit: '{date} को {items}, {amount} रुपये.',
    creditPlain: '{date} को {amount} रुपये.', paid: '{date} को आपने {amount} रुपये दिए.',
    earlier: 'पिछला बाकी {amount} रुपये.', total: 'कुल बाकी {total} रुपये.',
    thanks: 'सुविधा से भुगतान करें. धन्यवाद.',
  },
};
const LOCALE = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' };
const spokenAmount = (n) => String(Math.round(Number(n) * 100) / 100);
const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => (v[k] != null ? String(v[k]) : ''));

/**
 * A short spoken bill for a WhatsApp voice note, in the customer's language: greeting, shop,
 * the last 5 entries (older ones summed as an earlier balance), then the total due.
 */
export function buildBillSpeech(store, customer, { maxEntries = 5, tone = null, days = null } = {}) {
  const lang = SPEECH[customer.lang] ? customer.lang : 'en';
  const t = SPEECH[lang];
  const date = (ts) => new Date(ts).toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
  const entries = store.entriesFor(customer.id).slice().reverse(); // oldest first
  const recent = entries.slice(-maxEntries);
  const older = entries.slice(0, entries.length - recent.length);
  const olderBalance = older.reduce((sum, e) => sum + (e.type === 'payment' ? -e.amount : e.amount), 0);
  const parts = [fill(t.hello, { name: store.displayName(customer) })];
  const shop = store.state.settings.shopName;
  if (shop) parts.push(fill(t.from, { shop }));
  if (olderBalance) parts.push(fill(t.earlier, { amount: spokenAmount(olderBalance) }));
  for (const e of recent) {
    const amount = spokenAmount(e.amount);
    if (e.type === 'opening') parts.push(fill(t.earlier, { amount }));
    else if (e.type === 'payment') parts.push(fill(t.paid, { date: date(e.ts), amount }));
    else {
      const names = (e.items || []).filter((i) => Number.isFinite(i.amount)).map((i) => i.name);
      const items = names.length > 3 ? names.slice(0, 3).join(', ') + '…' : names.join(', ');
      parts.push(fill(items ? t.credit : t.creditPlain, { date: date(e.ts), items, amount }));
    }
  }
  parts.push(fill(t.total, { total: spokenAmount(store.balance(customer.id)) }), closingLine(lang, tone, days, t.thanks).replace(/!$/, '.'));
  return parts.join(' ');
}
