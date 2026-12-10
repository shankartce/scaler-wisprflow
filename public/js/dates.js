// Spoken dates for opening balances ("since when has this been owed?"), in English, Tamil and
// Hindi: "12 November", "12/11", "3 maasam munnaadi", "20 din pehle", "two weeks ago".
// Dates are IST calendar days; the returned timestamp is 12:00 IST that day.

import { normalize } from './parser.js';
import { readNumber } from './numbers.js';
import { toLatin } from './translit.js';

const IST_MS = 330 * 60000;
const DAY_MS = 86400000;

const MONTHS = {
  jan: 0, janavari: 0, janvari: 0, feb: 1, pibravari: 1, febravari: 1, mar: 2, maarch: 2, apr: 3, epral: 3, epril: 3,
  may: 4, mey: 4, mei: 4, jun: 5, joon: 5, jul: 6, julai: 6, aug: 7, agast: 7, ogast: 7, sep: 8, sept: 8, sebtambar: 8,
  septambar: 8, oct: 9, aktobar: 9, aktopar: 9, nov: 10, navambar: 10, navamber: 10, dec: 11, disambar: 11, tisambar: 11,
};
const UNIT_DAYS = {
  day: 'd', days: 'd', naal: 'd', naatkal: 'd', din: 'd', dino: 'd', dinon: 'd',
  week: 'w', weeks: 'w', vaaram: 'w', varam: 'w', hafta: 'w', hafte: 'w', haftey: 'w', hafton: 'w',
  month: 'm', months: 'm', maasam: 'm', masam: 'm', maadham: 'm', madham: 'm', mahina: 'm', mahine: 'm', mahino: 'm', mahinon: 'm',
  year: 'y', years: 'y', varusham: 'y', varudam: 'y', saal: 'y',
};
const AGO = new Set(['ago', 'back', 'before', 'munnaadi', 'munnadi', 'munnaala', 'munnale', 'mundhi', 'pehle', 'pahle', 'pehele']);
const TODAY = new Set(['today', 'innaiku', 'inniki', 'indru', 'aaj', 'now']);
const YESTERDAY = new Set(['yesterday', 'nethu', 'netru', 'nethiku', 'kal']);

/** IST calendar date "YYYY-MM-DD" of a timestamp. */
export function istDate(ts) {
  return new Date(ts + IST_MS).toISOString().slice(0, 10);
}

/** 12:00 IST on the given IST calendar day, or null if the day does not exist. */
function istNoon(y, m, d) {
  if (!(m >= 0 && m <= 11 && d >= 1 && d <= 31)) return null;
  const ts = Date.UTC(y, m, d, 6, 30);
  const back = new Date(ts);
  if (back.getUTCMonth() !== m || back.getUTCDate() !== d) return null; // 31/2 etc.
  return ts;
}

/** A day and month without a year: this year, or last year if that would be in the future. */
function dayMonth(d, m, year, now) {
  const today = new Date(now + IST_MS);
  if (year != null) return istNoon(year, m, d);
  const y = today.getUTCFullYear();
  const ts = istNoon(y, m, d);
  if (ts == null) return null;
  return istDate(ts) > istDate(now) ? istNoon(y - 1, m, d) : ts;
}

function monthOf(tok) {
  if (tok in MONTHS) return MONTHS[tok];
  const k = tok.slice(0, 3);
  return tok.length >= 3 && k in MONTHS && /^[a-z]+$/.test(tok) && ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].includes(k)
    ? MONTHS[k] : null;
}

/** Parse a spoken or typed date. Returns a ms timestamp (12:00 IST) or null (also for a day after today). */
export function parseSpokenDate(text, now = Date.now()) {
  const ts = parseAnyDate(text, now);
  return ts != null && istDate(ts) > istDate(now) ? null : ts;
}

/** True when the text is a real date, but after today (so parseSpokenDate refused it). */
export function isFutureDate(text, now = Date.now()) {
  const ts = parseAnyDate(text, now);
  return ts != null && istDate(ts) > istDate(now);
}

function parseAnyDate(text, now) {
  const raw = toLatin(String(text || '')).toLowerCase().trim();
  if (!raw) return null;

  const numeric = raw.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
  if (numeric) {
    const year = numeric[3] ? (numeric[3].length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3])) : null;
    return dayMonth(Number(numeric[1]), Number(numeric[2]) - 1, year, now);
  }

  const toks = normalize(raw.replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, '$1'));
  if (toks.some((t) => TODAY.has(t))) return istNoon(...ymd(now));
  if (toks.some((t) => YESTERDAY.has(t))) return istNoon(...ymd(now - DAY_MS));

  // "<n> <unit> ago"
  const unitAt = toks.findIndex((t) => t in UNIT_DAYS);
  if (unitAt >= 0 && toks.some((t) => AGO.has(t))) {
    let n = 1;
    for (let i = 0; i < unitAt; i++) {
      const r = readNumber(toks, i);
      if (r && r.end === unitAt) { n = r.value; break; }
    }
    const [y, m, d] = ymd(now);
    const unit = UNIT_DAYS[toks[unitAt]];
    if (unit === 'd') return istNoon(...ymd(now - n * DAY_MS));
    if (unit === 'w') return istNoon(...ymd(now - n * 7 * DAY_MS));
    const months = unit === 'm' ? n : n * 12;
    const target = new Date(Date.UTC(y, m - Math.round(months), 1));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    return istNoon(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, lastDay));
  }

  // "12 November" / "November 12" (optionally with a year)
  const mAt = toks.findIndex((t) => monthOf(t) != null);
  if (mAt >= 0) {
    const nums = toks.map((t) => (/^\d+$/.test(t) ? Number(t) : null));
    const day = nums[mAt - 1] ?? nums[mAt + 1];
    if (day == null) return null;
    const year = nums.find((v) => v != null && v >= 2000 && v <= 2100) ?? null;
    return dayMonth(day, monthOf(toks[mAt]), year, now);
  }
  return null;
}

function ymd(ts) {
  const d = new Date(ts + IST_MS);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

/** "12 November" (plus the year when it is not this year), in the reply language. */
export function formatSpokenDate(ts, lang = 'en', now = Date.now()) {
  const locale = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' }[lang] || 'en-IN';
  const sameYear = ymd(ts)[0] === ymd(now)[0];
  return new Date(ts).toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Asia/Kolkata' });
}
