// Rule-based transcript parser. Turns a mixed Tamil/Hindi/English utterance into the same
// JSON the LLM returns: { intent, customer, items:[{name, qty, unit}], amount, confidence }.
// Used when no GEMINI_API_KEY is set, when the LLM call fails, and for quick replies
// (sari / haan / no / prices / phone numbers) where a network round-trip is wasteful.

import { readNumber, isUnitWord, UNIT_WORDS } from './numbers.js';
import { HONORIFICS, itemWordScore, levenshtein } from './match.js';
import { toLatin, scriptOf } from './translit.js';

const set = (s) => new Set(s.split(/\s+/).filter(Boolean));

export const CONFIRM_WORDS = set(`sari seri sariye correct yes yeah yep yup ok okay okey k haan han ha haa
  haanji haanji theek thik thikhai thikh done confirm confirmed aamaa aama ama amam right save sure
  accha acha bilkul podu pannu sollu saridhan saridaan perfect fine
  es yas yess yah yea yeh oke okey okk okie okies alright allright aamaam aamam aamaa aamanga sariya sarida
  sarithaan sarithan seri seriya proceed ahead theeke sahi sahee`);
export const DENY_WORDS = set(`no nope illa illai ille venam vendam vendaam vendaa nahi nahin nai na
  wrong thappu thappa galat mat nako noo naheen nahee`);
// Words a short yes/no reply may carry without changing its meaning: "theek hai", "sari da", "yes boss",
// "sari thaan", "go ahead". They never make a reply on their own.
const REPLY_PARTICLES = set(`hai haina hain da pa ma nga ngka boss bro thaan dhaan than ji jee go am maam
  ah aa re yaar`);
// Tamil polite endings: "saringka" -> "sari", "illanga" -> "illa", "podunga" -> "podu".
const POLITE_SUFFIX = /(ngka|ngga|nga|nge|ngo|ngal)$/;

/** Map one token of a short reply to its yes/no word, stripping a polite ending if that is what hides it. */
function replyWord(t) {
  if (CONFIRM_WORDS.has(t) || DENY_WORDS.has(t) || CANCEL_WORDS.has(t)) return t;
  const stem = t.replace(POLITE_SUFFIX, '');
  if (stem !== t && (CONFIRM_WORDS.has(stem) || DENY_WORDS.has(stem))) return stem;
  return t;
}

/** A yes word one typing slip away ("yse", "okai"), only while a yes/no question is open. */
function fuzzyConfirm(t) {
  if (t.length < 3) return false;
  const near = (words) => [...words].filter((w) => w.length >= 2 && Math.abs(w.length - t.length) <= 1 && levenshtein(w, t) <= 1);
  return near(CONFIRM_WORDS).length > 0 && near(DENY_WORDS).length === 0 && near(CANCEL_WORDS).length === 0;
}

export const CANCEL_WORDS = set(`cancel leave chodo choddo vidu vittudu stop discard forget`);
const UNDO_VERBS = set(`cancel delete undo remove erase hatao hata hatado mitao mita azhi azhichidu
  azhichu thookku thookidu thookkidu nikal nikalo kaatu clear`);
const LAST_WORDS = set(`last previous kadaisi kadasi kadaisiya pichla pichli pichhla aakhri akhri
  recent just munnadi`);
const REMIND_WORDS = set(`remind reminder reminders whatsapp watsapp whatsup message msg bill
  anuppu anuppunga anupu bhejo bhej bhejdo`);
// Collections Copilot: "who should I chase today", "yaar kitta baaki kekkanum", "aaj kisse paise maangne hain".
const CHASE_WORDS = set(`chase chasing collect collection collections recover recovery vasool vasooli vasuli
  kekkanum kekkanam ketkanum kekka ketka maangne maangna mangna maangu maango brief`);
const QUERY_WORDS = set(`owes owe owing baaki baki bakhi balance due dues evvalavu evlo evalo
  evvalo ethana ethanai kitna kitne kitni how who yaar yaaru kaun list total outstanding
  pending maximum highest`);
const THRESHOLD_WORDS = set(`more above over greater mela mele melae zyada jyada jada adhigam
  morethan exceed exceeds than`);
const PAY_WORDS = set(`paid pay payment pays kuduthaan kuduthan kuduthaanga kuduthanga kuduthaa
  kudutha koduthaan koduthan kuduthu kuduthar kudutthaar kuduthaar kudutharu kodutha diya diye
  di dia jama received got vaanginen vaangiten vanginen returned settled gave`);
const METHOD_WORDS = { cash: 'cash', gpay: 'UPI', upi: 'UPI', phonepe: 'UPI', paytm: 'UPI',
  online: 'UPI', card: 'card', googlepay: 'UPI' };
const CREDIT_WORDS = set(`udhaar udhar udaar udhaari udhari udar credit kadan kadhan kadana
  khata khaata khate likh likho likhdo ezhuthu eluthu ezhudhu add kanakku kanakula account
  baakila`);
const FILLER = set(`and aur um also plus for to ku kku ko ka ki ke the of please pls give gave
  kudu is has have did does send from by in on with me my mera enakku konjam kitta se ne what
  at today innaiku inniki aaj now a an this that it its put write entry entries ah va la le
  um umm uh hmm then next one's sir munshi munshiji`);
const SEP_WORDS = set(`and aur um also plus comma`);
// "old balance" / "pazhaya baaki" / "purana baki": an opening balance during shop setup.
const OPENING_WORDS = set(`old pazhaya pazhaiya palaya pazaya pazhaya purana purani puraana opening`);
const OPENING_DUE = set(`balance baaki baki bakhi due dues udhaar udhar kadan khata`);
const RUPEE_WORDS = set(`rs rupees rupee rupay rupaye rupiya rubai roobai rubaai rupai ruppees`);

const TA_MARKERS = set(`sari seri rendu moonu onnu naalu arai kuduthaan kuduthanga evvalavu evlo
  baaki pannu anuppu paal arisi illa illai venam vendaam kadaisi podu thakkali vengayam
  uppu muttai ennai kudu sollu aama ku kku mela kekkanum yaarukku`);
const HI_MARKERS = set(`haan han theek thik do teen chaar aadha dedh diya diye kitna kitne bhejo
  chawal doodh nahi nahin pichla aakhri hatao aur ko se zyada jyada wala wali hai
  likh likho namak pyaaz anda kisse kisko maangne maangna`);

export function normalize(text) {
  let s = toLatin(String(text || '')).toLowerCase();
  s = s.replace(/₹/g, ' rs ')
    .replace(/parle[\s-]*g\b/g, 'parle')
    .replace(/(\d),(?=\d{2,3}\b)/g, '$1')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)\.(?!\d)/g, '$1 ')
    .replace(/[,;:!?|]+/g, ' , ')
    .replace(/\.(?!\d)/g, ' , ')
    .replace(/[^a-z0-9.,/\s]/g, ' ')
    .replace(/\bmore than\b/g, 'morethan');
  let toks = s.split(/\s+/).filter(Boolean);
  // ASR often hears "two kilo" as "to kilo", "four kilo" as "for kilo".
  toks = toks.map((t, i) => {
    const next = toks[i + 1];
    if (next && isUnitWord(next)) {
      if (t === 'to' || t === 'too') return '2';
      if (t === 'for') return '4';
      if (t === 'a' || t === 'an') return '1';
    }
    return t;
  });
  return toks;
}

export function detectLang(text, toks) {
  const script = scriptOf(text);
  if (script !== 'en') return script;
  let ta = 0; let hi = 0;
  for (const t of toks) { if (TA_MARKERS.has(t)) ta++; if (HI_MARKERS.has(t)) hi++; }
  if (ta > hi && ta >= 1) return 'ta';
  if (hi > ta && hi >= 1) return 'hi';
  return 'en';
}

/** Tag each token: NUM, UNIT, ITEM, HON, SEP, RS, KEY (intent/filler) or WORD. */
function tagTokens(toks, items) {
  const tagged = [];
  for (let i = 0; i < toks.length;) {
    const t = toks[i];
    if (t === ',') { tagged.push({ tag: 'SEP', t }); i++; continue; }
    const num = readNumber(toks, i);
    if (num) {
      tagged.push({ tag: 'NUM', t: toks.slice(i, num.end).join(' '), value: num.value });
      i = num.end; continue;
    }
    if (RUPEE_WORDS.has(t)) { tagged.push({ tag: 'RS', t }); i++; continue; }
    if (isUnitWord(t)) { tagged.push({ tag: 'UNIT', t, unit: UNIT_WORDS[t] }); i++; continue; }
    if (HONORIFICS.has(t)) { tagged.push({ tag: 'HON', t }); i++; continue; }
    if (SEP_WORDS.has(t)) { tagged.push({ tag: 'SEP', t }); i++; continue; }
    if (t.length >= 3 && items && itemWordScore(t, items) >= 0.86) {
      tagged.push({ tag: 'ITEM', t }); i++; continue;
    }
    tagged.push({ tag: 'WORD', t }); i++;
  }
  return tagged;
}

function isKeyword(t) {
  return CONFIRM_WORDS.has(t) || DENY_WORDS.has(t) || CANCEL_WORDS.has(t) || UNDO_VERBS.has(t) ||
    LAST_WORDS.has(t) || REMIND_WORDS.has(t) || QUERY_WORDS.has(t) || THRESHOLD_WORDS.has(t) ||
    PAY_WORDS.has(t) || CREDIT_WORDS.has(t) || FILLER.has(t) || t in METHOD_WORDS ||
    OPENING_WORDS.has(t) || CHASE_WORDS.has(t) || t === 'entry' || t === 'send' || t === 'paid';
}

/** First contiguous run of name-like tokens (WORD/HON that aren't keywords). */
function findCustomerRun(tagged, { beforeFirstQty = false } = {}) {
  const nameLike = (x) => (x.tag === 'WORD' || x.tag === 'HON') && !isKeyword(x.t);
  let limit = tagged.length;
  if (beforeFirstQty) {
    const firstQty = tagged.findIndex((x) => x.tag === 'NUM' || x.tag === 'ITEM');
    if (firstQty >= 0) limit = firstQty;
  }
  for (let i = 0; i < limit; i++) {
    if (nameLike(tagged[i]) && tagged[i].tag !== 'HON') {
      let j = i;
      while (j < limit && nameLike(tagged[j])) j++;
      return { start: i, end: j, phrase: tagged.slice(i, j).map((x) => x.t).join(' ') };
    }
  }
  // Customer named at the end: "two kilo rice Lakshmi akka ku"
  if (beforeFirstQty) {
    for (let i = tagged.length - 1; i >= 0; i--) {
      if (tagged[i].tag === 'NUM' || tagged[i].tag === 'UNIT' || tagged[i].tag === 'ITEM') break;
      const prev = tagged[i - 1];
      if (nameLike(tagged[i]) && tagged[i].tag !== 'HON' && prev &&
          (prev.t === 'for' || prev.t === 'to' || prev.t === 'ku' || prev.t === 'ko')) {
        let j = i;
        while (j < tagged.length && nameLike(tagged[j])) j++;
        return { start: i, end: j, phrase: tagged.slice(i, j).map((x) => x.t).join(' ') };
      }
    }
  }
  return null;
}

/** Split the item part of an utterance into [{name, qty, unit}] (prefix or postfix order). */
function extractItems(tagged) {
  const out = [];
  let amount = null;
  const isItemWord = (x) => (x.tag === 'WORD' || x.tag === 'ITEM') && !isKeyword(x.t);
  const first = tagged.find((x) => x.tag === 'NUM' || isItemWord(x));
  const prefix = !first || first.tag === 'NUM';

  let cur = null; // { words:[], qty, unit }
  const flush = () => {
    if (cur && cur.words.length) out.push({ name: cur.words.join(' '), qty: cur.qty, unit: cur.unit });
    else if (cur && cur.qty != null && out.length && out[out.length - 1].qty == null) {
      // trailing quantity: "paal onnu" in prefix mode
      out[out.length - 1].qty = cur.qty; out[out.length - 1].unit = cur.unit;
    } else if (cur && cur.qty != null && cur.isAmount) {
      amount = cur.qty;
    }
    cur = null;
  };

  for (let i = 0; i < tagged.length; i++) {
    const x = tagged[i];
    if (x.tag === 'NUM') {
      const prevRs = tagged[i - 1] && tagged[i - 1].tag === 'RS';
      const nextRs = tagged[i + 1] && tagged[i + 1].tag === 'RS';
      let unit = null;
      if (tagged[i + 1] && tagged[i + 1].tag === 'UNIT') { unit = tagged[i + 1].unit; i++; }
      if (prevRs || nextRs) { amount = x.value; if (nextRs) i++; continue; }
      if (prefix) {
        flush();
        cur = { words: [], qty: x.value, unit };
      } else if (cur && cur.words.length && cur.qty == null) {
        cur.qty = x.value; cur.unit = unit; flush();
      } else if (out.length && out[out.length - 1].qty == null) {
        out[out.length - 1].qty = x.value; out[out.length - 1].unit = unit;
      } else {
        flush(); cur = { words: [], qty: x.value, unit, isAmount: !unit };
      }
      continue;
    }
    if (x.tag === 'SEP') {
      if (cur && cur.words.length) { const q = cur; flush(); if (prefix) cur = null; void q; }
      continue;
    }
    if (x.tag === 'UNIT') {
      // unit without number: "kilo rice" -> 1 kilo
      if (!cur || cur.words.length) { flush(); cur = { words: [], qty: 1, unit: x.unit }; }
      else cur.unit = x.unit;
      continue;
    }
    if (isItemWord(x)) {
      if (!cur) cur = { words: [], qty: null, unit: null };
      cur.words.push(x.t);
    }
  }
  flush();
  return { items: out, amount };
}

/**
 * Parse an utterance.
 * @param {string} text  raw transcript
 * @param {{customers?: Array, items?: Array, expectYesNo?: boolean}} ctx  saved data (used to tag item words);
 *   expectYesNo while a yes/no question is open (allows a one-slip fuzzy yes)
 */
export function parseRules(text, ctx = {}) {
  const toks = normalize(text);
  const lang = detectLang(text, toks);
  const base = { intent: 'unknown', customer: null, items: [], amount: null, confidence: 0, lang, source: 'rules' };
  if (!toks.filter((t) => t !== ',').length) return base;

  const has = (words) => toks.some((t) => words.has(t));
  const tagged = tagTokens(toks, ctx.items || []);
  const nums = tagged.filter((x) => x.tag === 'NUM');
  const content = toks.filter((t) => t !== ',');

  // --- Undo -------------------------------------------------------------------
  if ((has(UNDO_VERBS) && (has(LAST_WORDS) || toks.includes('entry'))) || toks.includes('undo')) {
    return { ...base, intent: 'undo', confidence: 0.95 };
  }

  // --- Short replies: yes / no / cancel ------------------------------------------
  // Repeats count once ("sari sari sari sari"); particles ride along ("theek hai", "sari da", "yes boss").
  const nonFiller = [...new Set(content.filter((t) => !FILLER.has(t) && t !== 'please').map(replyWord))];
  const core = nonFiller.filter((t) => !REPLY_PARTICLES.has(t) && !HONORIFICS.has(t));
  // A lone "ji" / "जी" answers yes in Hindi.
  if (nonFiller.length === 1 && (nonFiller[0] === 'ji' || nonFiller[0] === 'jee')) {
    return { ...base, intent: 'confirm', confidence: 0.9 };
  }
  if (nonFiller.length && nonFiller.length <= 4 && core.length && core.length <= 3) {
    if (core.every((t) => CONFIRM_WORDS.has(t))) {
      return { ...base, intent: 'confirm', confidence: 0.95 };
    }
    if (core.every((t) => CANCEL_WORDS.has(t) || DENY_WORDS.has(t)) && core.some((t) => CANCEL_WORDS.has(t))) {
      return { ...base, intent: 'cancel', confidence: 0.95 };
    }
    if (core.every((t) => DENY_WORDS.has(t))) {
      return { ...base, intent: 'deny', confidence: 0.95 };
    }
    // Only while Munshi is waiting for a yes or no: one word that is a slip away from a yes word.
    if (ctx.expectYesNo && core.length === 1 && !nums.length && fuzzyConfirm(core[0])) {
      return { ...base, intent: 'confirm', confidence: 0.8 };
    }
  }

  // --- Collections brief ("who should I chase today") -------------------------------
  // Asked about people, not one customer: a chase word with no amount, or "who to remind" with no name.
  const asksWho = toks.some((t) => ['who', 'whom', 'yaar', 'yaaru', 'yaarukku', 'kaun', 'kisse', 'kisko', 'kis'].includes(t));
  if (has(CHASE_WORDS) && !has(PAY_WORDS) && !nums.length) {
    return { ...base, intent: 'chase', confidence: 0.9 };
  }

  // --- Reminder ---------------------------------------------------------------
  if (has(REMIND_WORDS)) {
    const run = findCustomerRun(tagged);
    const all = toks.includes('all') || toks.includes('everyone') || toks.includes('ellarukkum') || toks.includes('sabko');
    if (!run && !all && asksWho) return { ...base, intent: 'chase', confidence: 0.85 };
    return {
      ...base, intent: 'reminder', customer: run ? run.phrase : null, all,
      confidence: run || all ? 0.9 : 0.6,
    };
  }

  // --- Opening balance ----------------------------------------------------------
  if (has(OPENING_WORDS) && has(OPENING_DUE) && !has(PAY_WORDS)) {
    const run = findCustomerRun(tagged);
    const amount = nums.length ? Math.max(...nums.map((n) => n.value)) : null;
    return { ...base, intent: 'opening', customer: run ? run.phrase : null, amount, confidence: run ? 0.9 : 0.75 };
  }

  // --- Query ------------------------------------------------------------------
  const isQuery = has(QUERY_WORDS) && !has(PAY_WORDS) && !has(CREDIT_WORDS);
  if (isQuery) {
    const threshold = has(THRESHOLD_WORDS) && nums.length ? Math.max(...nums.map((n) => n.value)) : null;
    const run = threshold == null ? findCustomerRun(tagged) : null;
    return {
      ...base, intent: 'query', customer: run ? run.phrase : null, amount: threshold,
      confidence: 0.9,
    };
  }

  // --- Payment ------------------------------------------------------------------
  const method = toks.map((t) => METHOD_WORDS[t]).find(Boolean) || null;
  if (has(PAY_WORDS) || (method && nums.length && !tagged.some((x) => x.tag === 'ITEM' || x.tag === 'UNIT'))) {
    const run = findCustomerRun(tagged);
    const amount = nums.length ? Math.max(...nums.map((n) => n.value)) : null;
    let confidence = 0.9;
    if (!run) confidence = 0.75;
    if (amount == null) confidence = Math.min(confidence, 0.75);
    return { ...base, intent: 'payment', customer: run ? run.phrase : null, amount, method: method || 'cash', confidence };
  }

  // --- Credit / correction ----------------------------------------------------------
  const run = findCustomerRun(tagged, { beforeFirstQty: true });
  const rest = run ? [...tagged.slice(0, run.start), ...tagged.slice(run.end)] : tagged;
  const { items, amount } = extractItems(rest);
  const negated = has(DENY_WORDS) || toks.some((t) => ['remove', 'hatao', 'without', 'minus'].includes(t));

  if (negated && items.length && !run) {
    return { ...base, intent: 'correction', items, remove: items.every((it) => it.qty == null), confidence: 0.85 };
  }
  if (items.length || amount != null || has(CREDIT_WORDS)) {
    let confidence = 0.9;
    if (!items.length && amount == null) confidence = 0.5;
    const unexplained = rest.filter((x) => x.tag === 'WORD' && !isKeyword(x.t)).length;
    if (unexplained > 6) confidence -= 0.2;
    return {
      ...base, intent: run || has(CREDIT_WORDS) ? 'credit' : 'correction',
      customer: run ? run.phrase : null, items, amount, confidence,
    };
  }

  // A bare name or bare number (e.g. answering "Which customer?" / "Price?")
  const runWords = run ? run.phrase.split(' ').filter((w) => !HONORIFICS.has(w)) : [];
  if (run && runWords.length <= 2 && content.length <= 3) {
    return { ...base, intent: 'name', customer: run.phrase, confidence: 0.8 };
  }
  if (nums.length === 1 && content.length <= 4) {
    return { ...base, intent: 'number', amount: nums[0].value, confidence: 0.85 };
  }
  return { ...base, confidence: 0.3 };
}

export { toLatin };

/**
 * Replace the first whole-word, case-insensitive match of `from` in `text` with `to`; null if absent.
 * `from` is literal text (a heard word or contact name may hold "(" or "+"), and word edges are
 * Unicode letters, marks and digits, so Tamil and Devanagari words work too.
 */
export function replaceWord(text, from, to) {
  const lit = String(from).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${lit}(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
  return re.test(text) ? text.replace(re, () => to) : null;
}
