// Minimal Tamil and Devanagari -> Latin transliteration so the rule-based parser can
// read transcripts from Chrome's ta-IN and hi-IN recognisers ("ரெண்டு கிலோ" -> "rendu kilo").

const TA_VOWELS = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo', 'எ': 'e', 'ஏ': 'e',
  'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'o', 'ஔ': 'au',
};
const TA_SIGNS = {
  'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo', 'ெ': 'e', 'ே': 'e', 'ை': 'ai',
  'ொ': 'o', 'ோ': 'o', 'ௌ': 'au',
};
const TA_CONS = {
  'க': 'k', 'ங': 'ng', 'ச': 's', 'ஞ': 'nj', 'ட': 'd', 'ண': 'n', 'த': 'th', 'ந': 'n',
  'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r', 'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l',
  'ற': 'r', 'ன': 'n', 'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h',
};
const TA_VIRAMA = '்';

const HI_VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e',
  'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o',
};
const HI_SIGNS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai',
  'ो': 'o', 'ौ': 'au', 'ॉ': 'o',
};
const HI_CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j',
  'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't',
  'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh',
  'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's',
  'ह': 'h', 'ड़': 'r', 'ढ़': 'rh', 'क़': 'k', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'फ़': 'f',
};
const HI_VIRAMA = '्';
const HI_NUKTA = '़';
const HI_NASAL = { 'ं': 'n', 'ँ': 'n', 'ः': 'h' };

function digitsToAscii(s) {
  return s
    .replace(/[௦-௯]/g, (d) => String(d.charCodeAt(0) - 0x0BE6))
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

function translitWord(word, cons, vowels, signs, virama, isHindi) {
  let out = '';
  const chars = Array.from(word);
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    if (isHindi && chars[i + 1] === HI_NUKTA) { ch = ch + HI_NUKTA; i++; }
    if (cons[ch] !== undefined) {
      // Tamil "ட்ச" (as in லட்சுமி) sounds like "tch"
      if (!isHindi && ch === 'ட' && chars[i + 1] === virama && chars[i + 2] === 'ச') {
        out += 'tch'; i += 2;
        const sign = signs[chars[i + 1]];
        if (sign) { out += sign; i++; } else if (chars[i + 1] !== virama) out += 'a';
        continue;
      }
      out += cons[ch];
      const next = chars[i + 1];
      if (next === virama) { i++; continue; }
      if (signs[next] !== undefined) { out += signs[next]; i++; continue; }
      // inherent vowel (Hindi drops it at the end of a word)
      const atEnd = i === chars.length - 1;
      if (!(isHindi && atEnd)) out += 'a';
      continue;
    }
    if (vowels[ch] !== undefined) { out += vowels[ch]; continue; }
    if (isHindi && HI_NASAL[ch] !== undefined) { out += HI_NASAL[ch]; continue; }
    if (ch === virama || ch === HI_NUKTA) continue;
    out += ch;
  }
  return out;
}

export function hasIndicScript(s) {
  return /[஀-௿ऀ-ॿ]/.test(s);
}

export function scriptOf(s) {
  if (/[஀-௿]/.test(s)) return 'ta';
  if (/[ऀ-ॿ]/.test(s)) return 'hi';
  return 'en';
}

export function toLatin(text) {
  if (!text) return '';
  const s = digitsToAscii(text);
  if (!hasIndicScript(s)) return s;
  return s.replace(/[஀-௿]+/g, (w) => translitWord(w, TA_CONS, TA_VOWELS, TA_SIGNS, TA_VIRAMA, false))
    .replace(/[ऀ-ॿ]+/g, (w) => translitWord(w, HI_CONS, HI_VOWELS, HI_SIGNS, HI_VIRAMA, true))
    .replace(/।/g, ' ');
}
