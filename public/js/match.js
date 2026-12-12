// Fuzzy matching for customer names and item aliases.
// "Lechumi" -> Lakshmi, "Laxmi" -> Lakshmi, "rais" -> rice. Honorifics are ignored for
// matching, but a spoken honorific that matches the saved one breaks ties
// ("Lakshmi akka" vs "Lakshmi Murugan").

export const HONORIFICS = new Set([
  'akka', 'anna', 'annan', 'amma', 'aunty', 'anty', 'uncle', 'bhaiya', 'bhaiyya', 'bhai',
  'didi', 'behen', 'sir', 'madam', 'ji', 'thambi', 'thangachi', 'paati', 'thatha', 'mama',
  'akkaa', 'annaa', 'chechi', 'chetta', 'saar', 'mami', 'bhabhi',
]);

export function phonetic(s) {
  let w = String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/x/g, 'ks')
    .replace(/tch/g, 'sh')
    .replace(/ksh/g, 'sh')
    .replace(/ks/g, 'sh')
    .replace(/ch/g, 'sh')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/zh/g, 'l')
    .replace(/sh/g, 's')
    .replace(/c([eiy])/g, 's$1')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/ai|ay|ei/g, 'e')
    .replace(/y$/g, 'i')
    .replace(/h/g, '')
    .replace(/(.)\1+/g, '$1');
  return w;
}

/** Consonant skeleton: first letter + consonants. */
export function skeleton(s) {
  const p = phonetic(s);
  if (!p) return '';
  return p[0] + p.slice(1).replace(/[aeiou]/g, '');
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

function levSim(a, b) {
  const m = Math.max(a.length, b.length);
  return m === 0 ? 1 : 1 - levenshtein(a, b) / m;
}

/** Similarity of two words/phrases in [0, 1]. */
export function similarity(a, b) {
  const ra = String(a).toLowerCase().replace(/[^a-z ]/g, '').trim();
  const rb = String(b).toLowerCase().replace(/[^a-z ]/g, '').trim();
  if (!ra || !rb) return 0;
  if (ra === rb) return 1;
  const pa = phonetic(ra);
  const pb = phonetic(rb);
  if (pa === pb) return 0.97;
  let score = levSim(pa, pb);
  const sa = skeleton(ra);
  const sb = skeleton(rb);
  if (sa.length >= 3 && sa === sb) score = Math.max(score, 0.86);
  else if (sa.length >= 3 && sb.length >= 3) score = Math.max(score, levSim(sa, sb) * 0.85);
  // very short words need to be near-exact
  if (Math.min(pa.length, pb.length) <= 2 && pa !== pb) score = Math.min(score, 0.5);
  return score;
}

export function stripHonorifics(words) {
  return words.filter((w) => !HONORIFICS.has(w));
}

export function tokens(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/-/g, ' ')
    .split(/\s+/).filter(Boolean);
}

/**
 * Rank customers against a spoken phrase.
 * Returns [{ customer, score }] sorted best first.
 */
export function rankCustomers(phrase, customers) {
  const words = tokens(phrase);
  const spokenHon = words.filter((w) => HONORIFICS.has(w));
  const nameWords = stripHonorifics(words);
  if (!nameWords.length) return [];

  const ranked = customers.map((c) => {
    const cw = tokens(c.name);
    let best = 0;
    // Try every contiguous span of the spoken words against the customer's name words.
    for (let len = 1; len <= Math.min(cw.length, nameWords.length); len++) {
      for (let i = 0; i + len <= nameWords.length; i++) {
        const span = nameWords.slice(i, i + len).join(' ');
        for (let k = 0; k + len <= cw.length; k++) {
          const target = cw.slice(k, k + len).join(' ');
          let s = similarity(span, target);
          if (len === cw.length && len > 1) s += 0.15 * (len - 1); // full multi-word name
          else if (len < cw.length) s -= 0.0; // first name only: same base score
          best = Math.max(best, s);
        }
      }
    }
    // Extra spoken words that don't belong to this customer's name lower the score
    // (e.g. "Lakshmi Murugan" vs customer "Lakshmi").
    if (nameWords.length > cw.length) {
      const extra = nameWords.filter((w) => !cw.some((x) => similarity(w, x) > 0.8));
      best -= 0.12 * extra.length;
    }
    // Words the owner taught by fixing a misheard name (core/learn.js).
    for (const a of c.aliases || []) best = Math.max(best, similarity(nameWords.join(' '), String(a)));
    if (spokenHon.length && c.honorific && spokenHon.some((h) => similarity(h, c.honorific) > 0.8)) {
      best += 0.2;
    }
    return { customer: c, score: best };
  });
  return ranked.sort((a, b) => b.score - a.score);
}

export const CUSTOMER_THRESHOLD = 0.75;
const AMBIGUITY_MARGIN = 0.1;

/**
 * Resolve a spoken customer phrase.
 * -> { status: 'match', customer } | { status: 'ambiguous', options } |
 *    { status: 'unknown', name } | { status: 'none' }
 */
export function resolveCustomer(phrase, customers) {
  const words = stripHonorifics(tokens(phrase));
  if (!words.length) return { status: 'none' };
  const ranked = rankCustomers(phrase, customers).filter((r) => r.score >= CUSTOMER_THRESHOLD);
  if (!ranked.length) {
    const name = tokens(phrase).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    return { status: 'unknown', name };
  }
  const top = ranked[0];
  const close = ranked.filter((r) => top.score - r.score < AMBIGUITY_MARGIN);
  if (close.length > 1) return { status: 'ambiguous', options: close.map((r) => r.customer) };
  return { status: 'match', customer: top.customer, score: top.score };
}

/**
 * Rank items against a spoken item phrase using the item name and all aliases.
 * Partial phrase matches are penalised by how much of the phrase is left unexplained,
 * so "kadalai paruppu" does not collapse onto an unrelated item.
 */
export function rankItems(phrase, items) {
  const words = tokens(phrase);
  if (!words.length) return [];
  const full = words.join(' ');
  return items.map((it) => {
    const names = [it.name, ...(it.aliases || [])].map((n) => tokens(n).join(' '));
    let best = 0;
    for (const n of names) {
      best = Math.max(best, similarity(full, n));
      const nl = tokens(n).length;
      if (words.length > nl) {
        for (let i = 0; i + nl <= words.length; i++) {
          const span = words.slice(i, i + nl).join(' ');
          const coverage = nl / words.length;
          best = Math.max(best, similarity(span, n) * Math.sqrt(coverage));
        }
      }
    }
    // Every word names this same item ("aavin paal": the brand alias and the Tamil alias): the phrase is the item.
    if (words.length > 1 && best < 1) {
      const aliasWords = names.flatMap((n) => [n, ...tokens(n)]);
      const each = words.map((w) => Math.max(...aliasWords.map((a) => similarity(w, a))));
      if (each.every((x) => x >= 0.85)) best = Math.max(best, Math.min(...each));
    }
    return { item: it, score: best };
  }).sort((a, b) => b.score - a.score);
}

export const ITEM_THRESHOLD = 0.72;

export function resolveItem(phrase, items) {
  const ranked = rankItems(phrase, items);
  if (ranked.length && ranked[0].score >= ITEM_THRESHOLD) return ranked[0].item;
  return null;
}

/** Does a single token look like (part of) a known item? Used by the parser for tagging. */
export function itemWordScore(word, items) {
  let best = 0;
  for (const it of items) {
    for (const n of [it.name, ...(it.aliases || [])]) {
      for (const w of tokens(n)) {
        if (w.length < 3) continue;
        best = Math.max(best, similarity(word, w));
      }
    }
  }
  return best;
}
