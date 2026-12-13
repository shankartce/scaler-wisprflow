// Spoken numbers, fractions and units in English, Tamil (romanised) and Hindi (romanised).
// Chrome's ta-IN / hi-IN recognisers return native script; translit.js converts that to
// Latin first, so everything here works on lowercase Latin tokens.

const UNITS_EN = {
  zero: 0, one: 1, won: 1, two: 2, to: null, too: null, three: 3, four: 4, for: null, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
};

const UNITS_TA = {
  onnu: 1, onru: 1, oru: 1, ondru: 1, oonu: 1, rendu: 2, randu: 2, irandu: 2, rende: 2, rend: 2,
  moonu: 3, munu: 3, moondru: 3, mundru: 3, naalu: 4, nalu: 4, naangu: 4, anju: 5, ainthu: 5,
  aindhu: 5, anji: 5, aaru: 6, aru: 6, ezhu: 7, elu: 7, yezhu: 7, ettu: 8, yettu: 8,
  ombodhu: 9, onbadhu: 9, onbathu: 9, ombadhu: 9, pathu: 10, paththu: 10, padhu: 10,
  iruvadhu: 20, iruvathu: 20, irupathu: 20, muppadhu: 30, muppathu: 30, narpadhu: 40,
  naarpadhu: 40, naarpathu: 40, aimbadhu: 50, aimbathu: 50, ambadhu: 50, ambathu: 50,
  arubadhu: 60, arupathu: 60, ezhubadhu: 70, enbadhu: 80, enbathu: 80, thonnooru: 90,
};

const UNITS_HI = {
  ek: 1, ekk: 1, do: 2, doh: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  chhe: 6, chhah: 6, che: 6, saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10, gyarah: 11,
  barah: 12, bees: 20, bis: 20, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50,
  saath: 60, sattar: 70, assi: 80, nabbe: 90,
};

// Multipliers / big numbers.
const SCALES = {
  hundred: 100, nooru: 100, nuru: 100, sau: 100,
  thousand: 1000, aayiram: 1000, ayiram: 1000, aayram: 1000, hazaar: 1000, hazar: 1000, hajar: 1000,
  lakh: 100000, lac: 100000, latcham: 100000,
};

// Tamil compound hundreds/thousands spoken as single words.
const COMPOUND = {
  irunooru: 200, munnooru: 300, naanooru: 400, ainooru: 500, aynooru: 500, arunooru: 600,
  ezhunooru: 700, ennooru: 800, thollayiram: 900, rendaayiram: 2000, rendayiram: 2000,
  moonaayiram: 3000, moovaayiram: 3000, naalaayiram: 4000, anjaayiram: 5000,
  dedhsau: 150, dhaisau: 250,
};

// Fractions (stand-alone or combined: "one and half", "rendara", "dedh").
const FRACTIONS = {
  half: 0.5, arai: 0.5, ara: 0.5, aadha: 0.5, adha: 0.5, aadhi: 0.5, adhi: 0.5, aada: 0.5,
  quarter: 0.25, kaal: 0.25, paav: 0.25, pao: 0.25, paavu: 0.25,
  mukkaal: 0.75, mukal: 0.75, mukkal: 0.75, paune: 0.75,
};

// Whole + half words.
const MIXED = {
  dedh: 1.5, dedhh: 1.5, dhai: 2.5, dhaai: 2.5, onnara: 1.5, onnarai: 1.5, oonara: 1.5,
  rendara: 2.5, rendarai: 2.5, moonara: 3.5, sava: 1.25, saade: null, derh: 1.5, dhaayi: 2.5,
};

/** Every number, fraction and multiplier word (for the native-script keyword matcher in parser.js). */
export const NUMBER_WORDS = [UNITS_EN, UNITS_TA, UNITS_HI, SCALES, COMPOUND, FRACTIONS, MIXED]
  .flatMap((t) => Object.keys(t).filter((k) => t[k] != null || k === 'saade'));

export const UNIT_WORDS = {
  kilo: 'kg', kilos: 'kg', kg: 'kg', kgs: 'kg', kilogram: 'kg', kilograms: 'kg', kilogramme: 'kg', kelo: 'kg',
  gram: 'g', grams: 'g', gm: 'g', gms: 'g', g: 'g', gramme: 'g',
  litre: 'litre', liter: 'litre', litres: 'litre', liters: 'litre', ltr: 'litre', l: 'litre', leetar: 'litre', litar: 'litre',
  ml: 'ml', millilitre: 'ml', milliliter: 'ml',
  packet: 'packet', packets: 'packet', pocket: 'packet', pockets: 'packet', pack: 'packet', packs: 'packet',
  pkt: 'packet', paaket: 'packet', paket: 'packet', pakit: 'packet', packed: 'packet', box: 'packet',
  piece: 'piece', pieces: 'piece', pcs: 'piece', pc: 'piece', nos: 'piece', number: 'piece', numbers: 'piece', peace: 'piece',
  dozen: 'dozen', darjan: 'dozen', dazan: 'dozen',
  bottle: 'piece', bottles: 'piece', bar: 'piece', bars: 'piece',
};

export function isUnitWord(tok) {
  return Object.prototype.hasOwnProperty.call(UNIT_WORDS, tok);
}

function simpleValue(tok) {
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  if (/^\d+\/\d+$/.test(tok)) { const [a, b] = tok.split('/'); return Number(a) / Number(b); }
  for (const table of [UNITS_EN, UNITS_TA, UNITS_HI]) {
    if (Object.prototype.hasOwnProperty.call(table, tok) && table[tok] != null) return table[tok];
  }
  if (Object.prototype.hasOwnProperty.call(COMPOUND, tok)) return COMPOUND[tok];
  return null;
}

export function isNumberWord(tok) {
  return simpleValue(tok) != null || tok in SCALES || tok in FRACTIONS ||
    (tok in MIXED && MIXED[tok] != null) || tok === 'saade' || tok === 'a' || tok === 'an';
}

/**
 * Read a number starting at tokens[i].
 * Returns { value, end } where end is the index after the number, or null.
 * Handles: "500", "two thousand five hundred", "rendu", "arai", "one and half",
 * "dedh", "saade teen", "half kilo" (value 0.5), "aadha".
 */
export function readNumber(tokens, i) {
  let j = i;
  let total = 0;
  let current = 0;
  let any = false;

  const tok = tokens[j];
  if (tok == null) return null;

  // A whole-and-a-half may be multiplied: "saade teen sau" = 350, "dedh hazaar" = 1500.
  const scaled = (value, end) => (tokens[end] in SCALES ? { value: value * SCALES[tokens[end]], end: end + 1 } : { value, end });
  // Hindi "saade teen" = 3.5
  if (tok === 'saade' && tokens[j + 1] != null) {
    const v = simpleValue(tokens[j + 1]);
    if (v != null) return scaled(v + 0.5, j + 2);
  }
  if (tok in MIXED && MIXED[tok] != null) {
    return scaled(MIXED[tok], j + 1);
  }
  if (tok in FRACTIONS) {
    return { value: FRACTIONS[tok], end: j + 1 };
  }

  while (j < tokens.length) {
    const t = tokens[j];
    const v = simpleValue(t);
    if (v != null) {
      // "two" after "twenty" -> add; a bare digit string after another number -> stop
      if (any && current !== 0 && current % 10 === 0 && current < 100 && v < 10) {
        current += v;
      } else if (any && current !== 0) {
        break;
      } else {
        current += v;
      }
      any = true;
      j++;
      continue;
    }
    // A bare multiplier is one of it: "hazaar rupaye" = 1000, "aayiram" = 1000, "sau" = 100.
    if (t in SCALES) {
      const scale = SCALES[t];
      if (!any) current = 1;
      if (scale >= 1000) { total += current * scale; current = 0; }
      else { current = current * scale; }
      any = true;
      j++;
      continue;
    }
    if (t === 'and' && any && tokens[j + 1] && (tokens[j + 1] in FRACTIONS || tokens[j + 1] === 'a')) {
      // "one and half", "one and a half"
      let k = j + 1;
      if (tokens[k] === 'a') k++;
      if (tokens[k] in FRACTIONS) { current += FRACTIONS[tokens[k]]; j = k + 1; }
      break;
    }
    if (any && t in FRACTIONS && FRACTIONS[t] === 0.5 && current > 0 && current < 100) {
      // "rendu arai" = 2.5
      current += 0.5;
      j++;
      break;
    }
    break;
  }
  if (!any) return null;
  return { value: total + current, end: j };
}

/** Extract a run of digits (for phone numbers): "nine eight seven 6 5..." -> "98765..." */
export function extractDigits(tokens) {
  let out = '';
  const DOUBLE = { double: 2, triple: 3 };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d+$/.test(t)) { out += t; continue; }
    if (t in DOUBLE && tokens[i + 1] != null) {
      const v = simpleValue(tokens[i + 1]);
      if (v != null && v < 10) { out += String(v).repeat(DOUBLE[t]); i++; continue; }
    }
    if (t === 'oh' || t === 'o') { out += '0'; continue; }
    const v = simpleValue(t);
    if (v != null && v < 10 && Number.isInteger(v)) out += String(v);
  }
  return out;
}

/** Format a quantity for speech/display: 0.5 -> "half", 1.5 -> "1.5". */
export function formatQty(q) {
  if (q === 0.5) return 'half';
  if (q === 0.25) return 'quarter';
  if (q === 0.75) return 'three-quarter';
  return Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100);
}

const UNIT_LABEL = { kg: 'kilo', g: 'gram', litre: 'litre', ml: 'ml', packet: 'packet', piece: 'piece', dozen: 'dozen' };

export function unitLabel(unit, qty = 1) {
  const label = UNIT_LABEL[unit] || unit || '';
  if (!label) return '';
  if (qty > 1 && (unit === 'packet' || unit === 'piece' || unit === 'litre')) return label + 's';
  return label;
}

/** "2 kilo Ponni rice"; a line bought by rupee value has no quantity and shows only its name ("Jeera"). */
export function lineLabel(l) {
  if (l.qty == null) return String(l.name);
  return `${formatQty(l.qty)} ${unitLabel(l.unit, l.qty)} ${l.name}`.replace(/\s+/g, ' ');
}

/** Indian-format rupees: 186500 -> "₹1,86,500". */
export function rupees(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-₹' : '₹') + Math.abs(v).toLocaleString('en-IN');
}
