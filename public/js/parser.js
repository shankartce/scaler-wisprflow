// Rule-based transcript parser. Turns a mixed Tamil/Hindi/English utterance into the same
// JSON the LLM returns: { intent, customer, items:[{name, qty, unit}], amount, confidence }.
// Used when no GEMINI_API_KEY is set, when the LLM call fails, and for quick replies
// (sari / haan / no / prices / phone numbers) where a network round-trip is wasteful.

import { readNumber, isUnitWord, UNIT_WORDS, NUMBER_WORDS } from './numbers.js';
import { HONORIFICS, itemWordScore, levenshtein, phonetic, similarity, tokens as nameTokens } from './match.js';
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
// Words that only say "go on and do it" after a yes ("yes do it", "haan kar do", "sari pannunga"). Counted only
// while a yes/no question is open, because "do" is also Hindi for two ("do packet milk").
const YES_ACTIONS = set(`do it kar karo kardo kariye karna karde kar_do go ahead save chalo rakho rakh likho likh
  add pannunga pannidu panidunga pannu seiyungal seiyunga podunga podu`);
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
  azhichu thookku thookidu thookkidu nikal nikalo clear`);
const LAST_WORDS = set(`last previous kadaisi kadasi kadaisiya pichla pichli pichhla aakhri akhri
  recent just munnadi`);
const REMIND_WORDS = set(`remind reminder reminders whatsapp watsapp whatsup message msg bill
  anuppu anuppunga anupu bhejo bhej bhejdo`);
// Collections Copilot: "who should I chase today", "yaar kitta baaki kekkanum", "aaj kisse paise maangne hain".
const CHASE_WORDS = set(`chase chasing collect collection collections recover recovery vasool vasooli vasuli
  kekkanum kekkanam ketkanum kekka ketka maangne maangna mangna maangu maango brief`);
// End-of-day slips: "today's slips", "inniku bill anuppu", "aaj ke bill bhejo".
const SLIP_WORDS = set(`slip slips parchi parchiyan rasheedu raseedu`);
const BILL_WORDS = set(`bill bills`);
const TODAY_WORDS = set(`today todays innaiku inniki inniku innaikku aaj`);
const WHO_WORDS = set(`who whom yaar yaaru yaarukku kaun kisse kisko kis kiska kiske`);
// Money asked about in general ("who should I call for money", "kisse paise maangne"): not a payment.
const MONEY_WORDS = set(`money paise paisa paisaa panam kaasu`);
const CALL_WORDS = set(`call phone ring`);
// "Lakshmi akka account kaatu" / "open Ravi" / "Fatima ka khata dikhao": open that customer's page.
const OPEN_WORDS = set(`show open kaatu kaattu kaami dikhao dikha dikhaao dikhado paaru paarunga display`);
// "rice price 60" / "arisi vilai 60" / "chawal ka rate 60": change a price on the list (confirmed first).
const PRICE_WORDS = set(`price prices rate rates ret rait vilai vela vilaiyai daam dam bhav bhaav keemat kimat`);
const QUERY_WORDS = set(`owes owe owing baaki baki bakhi balance due dues evvalavu evlo evalo
  evvalo ethana ethanai kitna kitne kitni how who yaar yaaru kaun list total outstanding
  pending maximum highest`);
const THRESHOLD_WORDS = set(`more above over greater mela mele melae zyada jyada jada adhigam
  morethan exceed exceeds than`);
const PAY_WORDS = set(`paid pay payment pays kuduthaan kuduthan kuduthaanga kuduthanga kuduthaa
  kudutha koduthaan koduthan kuduthu kuduthar kudutthaar kuduthaar kudutharu kodutha diya diye
  di dia jama received got vaanginen vaangiten vanginen returned settled gave cleared deposited repaid
  die diye diya diyaa`);
const METHOD_WORDS = { cash: 'cash', gpay: 'UPI', upi: 'UPI', phonepe: 'UPI', paytm: 'UPI',
  online: 'UPI', card: 'card', googlepay: 'UPI' };
const CREDIT_WORDS = set(`udhaar udhar udaar udhaari udhari udar credit kadan kadhan kadana
  khata khaata khate likh likho likhdo ezhuthu eluthu ezhudhu add kanakku kanakula account
  baakila took bought taken purchased`);
const FILLER = set(`and aur um also plus for to ku kku ko ka ki ke the of please pls give gave
  kudu is has have did does send from by in on with me my mera enakku konjam kitta se ne what
  at today innaiku inniki inniku innaikku aaj now a an this that it its put write entry entries ah va la le
  um umm uh hmm then next one's sir munshi munshiji kaa kee kii much does i need should change make instead actually
  just`);
const SEP_WORDS = set(`and aur um also plus comma`);
// "old balance" / "pazhaya baaki" / "purana baki": an opening balance during shop setup.
const OPENING_WORDS = set(`old pazhaya pazhaiya palaya pazaya pazhaya purana purani puraana opening`);
const OPENING_DUE = set(`balance baaki baki bakhi due dues udhaar udhar kadan khata`);
const RUPEE_WORDS = set(`rs rupees rupee rupay rupaye rupiya rubai roobai rubaai rupai ruppees
  rupaikku rupaykku rupayku rubaikku roobaaykku`);

const TA_MARKERS = set(`sari seri rendu moonu onnu naalu arai kuduthaan kuduthanga evvalavu evlo
  baaki pannu anuppu paal arisi illa illai venam vendaam kadaisi podu thakkali vengayam
  uppu muttai ennai kudu sollu aama ku kku mela kekkanum yaarukku`);
const HI_MARKERS = set(`haan han theek thik do teen chaar aadha dedh diya diye kitna kitne bhejo
  chawal doodh nahi nahin pichla aakhri hatao aur ko se zyada jyada wala wali hai
  likh likho namak pyaaz anda kisse kisko maangne maangna`);

export function normalize(text) {
  let s = toLatin(String(text || '')).toLowerCase();
  s = s.replace(/['’]s\b/g, '')
    .replace(/₹/g, ' rs ')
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

const EN_DIGIT = set(`one two three four five six seven eight nine`);
const EN_TENS = set(`ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty
  fifty sixty seventy eighty ninety`);

/** Tag each token: NUM, UNIT, ITEM, HON, SEP, RS, KEY (intent/filler) or WORD. */
function tagTokens(toks, items) {
  const tagged = [];
  for (let i = 0; i < toks.length;) {
    const t = toks[i];
    if (t === ',') { tagged.push({ tag: 'SEP', t }); i++; continue; }
    const num = readNumber(toks, i);
    if (num) {
      // Indian English prices: "two fifty" = 250, "one twenty" = 120 (a digit word, then a tens word, no unit
      // between them, and not before kilo/litre/packet: "two fifty grams" still reads 250 g).
      const next = num.end === i + 1 && EN_DIGIT.has(t) ? readNumber(toks, num.end) : null;
      const after = next && toks[next.end];
      if (next && next.end === num.end + 1 && EN_TENS.has(toks[num.end]) &&
          !(after && isUnitWord(after) && !['g', 'ml'].includes(UNIT_WORDS[after]))) {
        tagged.push({ tag: 'NUM', t: toks.slice(i, next.end).join(' '), value: num.value * 100 + next.value });
        i = next.end; continue;
      }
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
  return OPEN_WORDS.has(t) || PRICE_WORDS.has(t) || WHO_WORDS.has(t) || MONEY_WORDS.has(t) || CALL_WORDS.has(t) || CONFIRM_WORDS.has(t) || DENY_WORDS.has(t) || CANCEL_WORDS.has(t) || UNDO_VERBS.has(t) ||
    LAST_WORDS.has(t) || REMIND_WORDS.has(t) || QUERY_WORDS.has(t) || THRESHOLD_WORDS.has(t) ||
    PAY_WORDS.has(t) || CREDIT_WORDS.has(t) || FILLER.has(t) || t in METHOD_WORDS ||
    OPENING_WORDS.has(t) || CHASE_WORDS.has(t) || SLIP_WORDS.has(t) || BILL_WORDS.has(t) || t === 'entry' || t === 'send' || t === 'paid';
}

/**
 * End a customer run at its last honorific when the words after it belong to no saved customer's name
 * ("selvi akka jeera" -> "selvi akka"); null when there is nothing to split off.
 */
function splitAtHonorific(tagged, run, customers) {
  let h = -1;
  for (let i = run.start; i < run.end - 1; i++) if (tagged[i].tag === 'HON') h = i;
  if (h < 0) return null;
  const names = customers.flatMap((c) => [c.name, ...(c.aliases || [])].flatMap((n) => nameTokens(n)));
  const tail = tagged.slice(h + 1, run.end);
  if (tail.some((x) => names.some((n) => similarity(x.t, n) >= 0.75))) return null;
  return { start: run.start, end: h + 1, phrase: tagged.slice(run.start, h + 1).map((x) => x.t).join(' ') };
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
          (prev.t === 'for' || prev.t === 'to' || prev.t === 'on' || prev.t === 'ku' || prev.t === 'ko')) {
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

  let cur = null; // { words:[], qty, unit, amount? }
  const flush = () => {
    if (cur && cur.words.length) {
      out.push({ name: cur.words.join(' '), qty: cur.qty, unit: cur.unit, ...(cur.amount != null ? { amount: cur.amount } : {}) });
    } else if (cur && cur.amount != null) {
      amount = cur.amount; // a bare rupee amount: the whole entry ("Lakshmi akka 200 rupees")
    } else if (cur && cur.qty != null && out.length && out[out.length - 1].qty == null) {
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
      if (prevRs || nextRs) {
        // A rupee amount next to an item with no quantity is what that item cost: "20 rupees tomato",
        // "tomato 20 rupees", "bees rupaye ka jeera". Otherwise it is the entry's amount.
        if (nextRs) i++;
        const last = out[out.length - 1];
        if (cur && cur.words.length && cur.qty == null && cur.amount == null) { cur.amount = x.value; flush(); }
        else if (!prefix && !cur && last && last.qty == null && last.amount == null) last.amount = x.value;
        else { flush(); cur = { words: [], qty: null, unit: null, amount: x.value }; }
        continue;
      }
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

// ---------------------------------------------------------------- native-script keywords
// Chrome's ta-IN / hi-IN recognisers return native script, and transliteration spells words as written, not as
// spoken: Hindi script keeps vowels that speech drops ("कितना" -> "kitanaa" for kitna, "पिछली" -> "pichhalee"),
// and Tamil script writes voiced and voiceless consonants alike ("பாக்கெட்" -> "paakked" for packet, "லிட்டர்" ->
// "liddar"). Each unknown token is mapped to a known keyword with the same sound key, but only when every candidate
// means the same thing, and never a token that looks like a customer or item name.

/** Sound key: phonetic(), then voiced -> voiceless (Tamil script does not mark voicing). */
const soundKey = (w) => phonetic(w).replace(/g/g, 'k').replace(/d/g, 't').replace(/b/g, 'p').replace(/j/g, 's');
/** Consonant skeleton of the sound key (vowels the script added or dropped don't count), repeats collapsed. */
const consonants = (w) => {
  const k = soundKey(w);
  return k ? (k[0] + k.slice(1).replace(/[aeiou]/g, '')).replace(/(.)\1+/g, '$1') : '';
};

/** @type {{ meaning: Map<string, string>, exact: Map<string, string[]>, skel: Map<string, string[]> } | null} */
let vocab = null;
/** word -> what it means (the sets it belongs to, or its unit / number), so spelling variants can be grouped. */
function buildVocab() {
  /** @type {Map<string, string>} */
  const meaning = new Map();
  /** @type {Record<string, Set<string>>} */
  const sets = { CONFIRM_WORDS, DENY_WORDS, CANCEL_WORDS, UNDO_VERBS, LAST_WORDS, REMIND_WORDS, CHASE_WORDS,
    QUERY_WORDS, THRESHOLD_WORDS, PAY_WORDS, CREDIT_WORDS, OPENING_WORDS, OPENING_DUE, RUPEE_WORDS, HONORIFICS,
    WHO_WORDS, MONEY_WORDS, OPEN_WORDS, PRICE_WORDS };
  const add = (/** @type {string} */ w, /** @type {string} */ m) => {
    if (w.length >= 2) meaning.set(w, meaning.has(w) ? `${meaning.get(w)}|${m}` : m);
  };
  for (const [name, words] of Object.entries(sets)) for (const w of words) add(w, name);
  for (const w of ['entry', 'all', 'everyone']) add(w, w);
  for (const [w, u] of Object.entries(UNIT_WORDS)) add(w, `unit:${u}`);
  for (const w of NUMBER_WORDS) { const r = readNumber([w], 0); add(w, `num:${r ? r.value : w}`); }
  /** @type {Map<string, string[]>} */ const exact = new Map();
  /** @type {Map<string, string[]>} */ const skel = new Map();
  const push = (/** @type {Map<string, string[]>} */ m, /** @type {string} */ k, /** @type {string} */ w) => {
    const list = m.get(k); if (list) list.push(w); else m.set(k, [w]);
  };
  for (const w of meaning.keys()) {
    const k = soundKey(w); if (k.length >= 3) push(exact, k, w);
    const c = consonants(w); if (w.length >= 3 && c.length >= 2) push(skel, c, w);
  }
  return { meaning, exact, skel };
}

/**
 * The keyword the closest candidates agree on, or null when they mean different things.
 * @param {string[] | undefined} cands
 * @param {Map<string, string>} meaning
 * @param {string} t  the heard token
 */
function agreed(cands, meaning, t) {
  if (!cands || !cands.length) return null;
  // Closest by sound key, then by plain phonetic form (keeps voicing), then by spelling.
  const k = soundKey(t); const ph = phonetic(t);
  const dist = cands.map((w) => levenshtein(k, soundKey(w)) * 10000 + levenshtein(ph, phonetic(w)) * 100 + levenshtein(t, w));
  const min = Math.min(...dist);
  const best = cands.filter((_, i) => dist[i] === min);
  // Never a jump: at most one sound-key edit per three letters ("kitanaa" -> kitna, not "kisase" -> kgs).
  if (levenshtein(k, soundKey(best[0])) > Math.max(1, Math.floor(k.length / 3))) return null;
  const m = meaning.get(best[0]);
  return best.every((w) => meaning.get(w) === m) ? best[0] : null;
}

// Tamil case endings glued to a name, honorific or number: "akkaavukku" -> "akkaa ku",
// "rendaayiraththukku" -> "rendaayiram ku".
const TA_CASE = /(ththukku|vukku|ukku|kku|kitta|odu)$/;

/**
 * Rewrite native-script tokens into the parser's vocabulary. Latin input never comes here.
 * @param {string[]} toks
 * @param {{ customers?: any[], items?: any[] }} ctx
 */
function canonicalNative(toks, ctx) {
  vocab ||= buildVocab();
  const { meaning, exact, skel } = vocab;
  const names = [...new Set((ctx.customers || []).flatMap((c) => [c.name, ...(c.aliases || [])].flatMap((n) => nameTokens(n))))]
    .filter((n) => !HONORIFICS.has(n));
  const isName = (/** @type {string} */ t) => names.some((n) => similarity(t, n) >= 0.75);
  const isItem = (/** @type {string} */ t) => itemWordScore(t, ctx.items || []) >= 0.8;
  const known = (/** @type {string} */ t) => meaning.has(t) || /^[\d.,/]+$/.test(t) || FILLER.has(t);
  /** @type {string[]} */
  const out = [];
  for (const t of toks) {
    if (known(t) || t.length < 3) { out.push(t); continue; }
    const stem = t.replace(TA_CASE, '');
    if (stem !== t && stem.length >= 3) {
      const base = [stem, `${stem}m`].find((x) => meaning.has(x) || isName(x));
      if (base) { out.push(base, 'ku'); continue; }
    }
    if (isName(t) || isItem(t)) { out.push(t); continue; }
    const hit = agreed(exact.get(soundKey(t)), meaning, t) || (t.length >= 4 ? agreed(skel.get(consonants(t)), meaning, t) : null);
    out.push(hit || t);
  }
  return out;
}

/**
 * Parse an utterance.
 * @param {string} text  raw transcript
 * @param {{customers?: Array, items?: Array, expectYesNo?: boolean}} ctx  saved data (used to tag item words);
 *   expectYesNo while a yes/no question is open (allows a one-slip fuzzy yes)
 */
export function parseRules(text, ctx = {}) {
  const toks0 = normalize(text);
  const toks = scriptOf(text) === 'en' ? toks0 : canonicalNative(toks0, ctx);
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
    // Only while Munshi is waiting for a yes or no: a yes word plus "do it" / "kar do" / "go ahead".
    if (ctx.expectYesNo && core.some((t) => CONFIRM_WORDS.has(t)) &&
        core.every((t) => CONFIRM_WORDS.has(t) || YES_ACTIONS.has(t)) &&
        nums.every((n) => n.t === 'do')) {
      return { ...base, intent: 'confirm', confidence: 0.9 };
    }
    // Only while Munshi is waiting for a yes or no: one word that is a slip away from a yes word.
    if (ctx.expectYesNo && core.length === 1 && !nums.length && fuzzyConfirm(core[0])) {
      return { ...base, intent: 'confirm', confidence: 0.8 };
    }
  }

  // --- Collections brief ("who should I chase today") -------------------------------
  // Asked about people, not one customer: a chase word with no amount, or "who to remind" with no name.
  const asksWho = has(WHO_WORDS);
  // Hindi "do" (two) is also English "do": "who do I need to collect from" has no amount in it.
  const amounts = nums.filter((n) => n.t !== 'do');
  if (has(CHASE_WORDS) && !has(PAY_WORDS) && !amounts.length) {
    return { ...base, intent: 'chase', confidence: 0.9 };
  }
  // "who should I call for money today" / "kisse paise maangne": people to collect from, not one customer.
  if (asksWho && (has(MONEY_WORDS) || has(CALL_WORDS)) && !has(PAY_WORDS) && !amounts.length && !findCustomerRun(tagged)) {
    return { ...base, intent: 'chase', confidence: 0.85 };
  }

  // --- Today's slips (one per customer served today) ------------------------------------
  if ((has(SLIP_WORDS) || (has(BILL_WORDS) && has(TODAY_WORDS))) && !has(PAY_WORDS) && !amounts.length && !findCustomerRun(tagged)) {
    return { ...base, intent: 'slips', confidence: 0.9 };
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

  // --- The day's rates in one go ("today rate tomato 40, onion 35") ---------------------------
  if (has(PRICE_WORDS) && nums.length >= 2 && !has(PAY_WORDS) && !has(QUERY_WORDS) && !tagged.some((x) => x.tag === 'UNIT')) {
    const pairs = [];
    let words = [];
    let ok = true;
    for (const x of tagged) {
      if (x.tag === 'NUM') {
        if (!words.length || words.length > 3) { ok = false; break; }
        pairs.push({ name: words.join(' '), qty: null, unit: null, amount: x.value });
        words = [];
      } else if ((x.tag === 'ITEM' || x.tag === 'WORD') && !isKeyword(x.t)) words.push(x.t);
    }
    if (ok && pairs.length >= 2 && !words.length) return { ...base, intent: 'price', items: pairs, amount: null, confidence: 0.9 };
  }

  // --- Change a price ("rice price 60") ------------------------------------------------
  if (has(PRICE_WORDS) && nums.length === 1 && !has(PAY_WORDS) && !has(QUERY_WORDS)) {
    const words = tagged.filter((x) => (x.tag === 'ITEM' || x.tag === 'WORD') && !isKeyword(x.t)).map((x) => x.t);
    if (words.length && words.length <= 4) {
      return { ...base, intent: 'price', items: [{ name: words.join(' '), qty: null, unit: null }], amount: nums[0].value, confidence: 0.9 };
    }
  }

  // --- Open a customer's page ("Lakshmi akka account kaatu") ------------------------------
  if (has(OPEN_WORDS) && !nums.length && !has(QUERY_WORDS) && !has(PAY_WORDS) && !tagged.some((x) => x.tag === 'UNIT')) {
    const run = findCustomerRun(tagged);
    if (run) return { ...base, intent: 'open', customer: run.phrase, confidence: 0.9 };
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
  let run = findCustomerRun(tagged, { beforeFirstQty: true });
  let rest = run ? [...tagged.slice(0, run.start), ...tagged.slice(run.end)] : tagged;
  let { items, amount } = extractItems(rest);
  // "Selvi akka jeera 30 rupees": an unknown item right after the honorific ran into the name. When nothing else
  // was bought and the words after the honorific are no known customer's, they are the item.
  if (run && !items.length && amount != null) {
    const split = splitAtHonorific(tagged, run, ctx.customers || []);
    if (split) {
      run = split;
      rest = [...tagged.slice(0, run.start), ...tagged.slice(run.end)];
      ({ items, amount } = extractItems(rest));
    }
  }
  const negated = has(DENY_WORDS) || toks.some((t) => ['remove', 'hatao', 'without', 'minus'].includes(t));

  if (negated && items.length && !run) {
    return { ...base, intent: 'correction', items, remove: items.every((it) => it.qty == null && it.amount == null), confidence: 0.85 };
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
