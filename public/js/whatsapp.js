// Itemised WhatsApp bill in the customer's preferred language, sent through a wa.me link.
// No WhatsApp API or key is needed: the owner's own WhatsApp opens with the text prefilled.

import { rupees, formatQty, unitLabel } from './numbers.js';

const L = {
  en: {
    hello: 'Hello {name},', intro: 'Your account at {shop}:', opening: 'Earlier balance',
    paid: 'Paid', total: 'Total due', thanks: 'Please pay when convenient. Thank you!',
  },
  ta: {
    hello: 'வணக்கம் {name},', intro: '{shop} கணக்கு விவரம்:', opening: 'முந்தைய பாக்கி',
    paid: 'கொடுத்தது', total: 'மொத்த பாக்கி', thanks: 'வசதிப்படும்போது செலுத்துங்கள். நன்றி!',
  },
  hi: {
    hello: 'नमस्ते {name},', intro: '{shop} में आपका हिसाब:', opening: 'पिछला बाकी',
    paid: 'जमा', total: 'कुल बाकी', thanks: 'सुविधा से भुगतान करें. धन्यवाद!',
  },
};

function fmtDate(ts) {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function buildBill(store, customer, { maxEntries = 12 } = {}) {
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
      const u = unitLabel(it.unit, it.qty);
      lines.push(`   • ${formatQty(it.qty)} ${u} ${it.name} = ${rupees(it.amount)}`);
    }
  }
  lines.push('', `*${t.total}: ${rupees(store.balance(customer.id))}*`, '', t.thanks);
  return lines.join('\n');
}

export function waLink(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  const intl = digits.length === 10 ? '91' + digits : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}
