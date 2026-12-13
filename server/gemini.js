// Gemini helpers: transcript → structured JSON. The model never does price maths.

export const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
export const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
/** The model that hears audio clips (/api/transcribe-parse); defaults to GEMINI_MODEL. */
export const GEMINI_AUDIO_MODEL = (process.env.GEMINI_AUDIO_MODEL || GEMINI_MODEL).trim();
/**
 * No "thinking" on the voice path: a parse is a short extraction, and thinking adds seconds at the counter.
 * Only Flash models accept a zero budget (Pro rejects it), so other models keep their default.
 * @param {string} model
 */
export const thinkingFor = (model) => (/flash/i.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {});
export const LLM_TIMEOUT_MS = 6000;
export const LLM_ON = GEMINI_API_KEY.length > 0 && !/your-gemini-api-key/i.test(GEMINI_API_KEY);

export const INTENTS = ['credit', 'payment', 'opening', 'query', 'undo', 'reminder', 'chase', 'slips', 'confirm', 'deny', 'cancel', 'correction', 'name', 'number', 'unknown'];
export const UNITS = ['kg', 'g', 'litre', 'ml', 'packet', 'piece', 'dozen'];

export function buildPrompt(transcript, customers, items) {
  const cust = (customers || []).slice(0, 200).map((c) => c.honorific ? `${c.name} (${c.honorific})` : c.name).join('; ');
  const its = (items || []).slice(0, 300).map((i) => `${i.name} [${(i.aliases || []).join(', ')}] per ${i.unit}`).join('; ');
  return `You parse what an Indian kirana (grocery) shop owner says into JSON for a credit (udhaar) book.
The owner mixes Tamil, Hindi and English (Tanglish/Hinglish), uses brand names and honorifics
(akka, anna, bhaiya, didi), and says numbers in any of the three languages:
onnu/oru/ek=1, rendu/do=2, moonu/teen=3, naalu/chaar=4, anju/paanch=5, arai/aadha/half=0.5,
kaal/paav/quarter=0.25, dedh=1.5, dhai=2.5, "saade teen"=3.5, nooru/sau=100, aayiram/hazaar=1000.
The transcript comes from speech recognition and may be misheard ("Lechumi" for Lakshmi,
"to kilo" for two kilo) or written in Tamil/Devanagari script.

Saved customers: ${cust || 'none'}
Saved items (name [aliases] per unit): ${its || 'none'}

Return ONLY a JSON object with these keys:
{"intent": one of ${INTENTS.join('|')},
 "customer": the customer's name as spoken, corrected to the saved spelling if clearly the same person, keep the honorific if spoken, else null,
 "items": [{"name": saved item name if it matches an alias, otherwise the spoken item name, "qty": number or null, "unit": one of ${UNITS.join('|')} or null, "amount": the rupees the owner SAID for this item when it is bought by value ("20 rupees jeera", "bees rupaye ka tamatar"), else null; never computed}],
 "amount": number or null (payment amount; the threshold for "who owes more than N"; a rupee amount for credit given without items),
 "method": "cash" | "UPI" | "card" | null,
 "all": true if a reminder is for everyone, else false,
 "remove": true if the owner asks to remove the listed items from the pending entry,
 "confidence": 0 to 1}

Intent guide: credit = items/amount given on credit ("udhaar", "kadan", "likh do", or just items for a customer);
opening = an old balance from before Munshi ("old balance", "pazhaya baaki", "purana baki"), amount = that balance;
payment = customer paid ("paid", "kuduthaan", "diya", "jama"); query = balances ("evvalavu baaki", "kitna baaki",
"who owes more than 2000"); undo = cancel/delete the last entry ("last entry delete pannu");
reminder = send WhatsApp reminder/bill to a named customer or to all;
slips = send today's slips/bills to everyone served today, no customer named ("today's slips", "inniku bill anuppu", "aaj ke bill bhejo");
chase = who to collect money from today ("who should I chase today", "yaar kitta baaki kekkanum", "aaj kisse paise maangne hain"); confirm = yes/sari/haan/ok; deny = no/illa/nahi;
cancel = abandon; correction = changes to the pending entry without a customer ("milk two", "no, rice 3 kilo");
name = only a customer name; number = only a number. Never calculate prices or totals.
Use confidence below 0.7 when the sentence is unclear or not about the shop.

Transcript: ${JSON.stringify(String(transcript).slice(0, 500))}`;
}

export function sanitize(out) {
  const o = typeof out === 'object' && out ? out : {};
  const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    intent: INTENTS.includes(o.intent) ? o.intent : 'unknown',
    customer: typeof o.customer === 'string' && o.customer.trim() ? o.customer.trim() : null,
    items: Array.isArray(o.items) ? o.items.slice(0, 30).map((i) => ({
      name: String((i && i.name) || '').trim(),
      qty: num(i && i.qty),
      unit: i && UNITS.includes(i.unit) ? i.unit : null,
      // The rupees said for an item bought by value; kept only with no quantity, so it is never a computed total.
      ...(num(i && i.amount) > 0 && num(i && i.qty) == null ? { amount: num(i.amount) } : {}),
    })).filter((i) => i.name) : [],
    amount: num(o.amount),
    method: ['cash', 'UPI', 'card'].includes(o.method) ? o.method : null,
    all: Boolean(o.all),
    remove: Boolean(o.remove),
    confidence: Math.max(0, Math.min(1, num(o.confidence) ?? 0.5)),
    source: 'gemini',
  };
}

export async function callGemini(transcript, customers, items) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: buildPrompt(transcript, customers, items) }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 512, ...thinkingFor(GEMINI_MODEL) },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const json = JSON.parse(text.replace(/^```(?:json)?|```$/g, '').trim());
    return sanitize(json);
  } finally {
    clearTimeout(timer);
  }
}

const AUDIO_EXTRA = `
The attached audio clip IS the owner's command (ignore the "Transcript" line above).
Also return "transcript": what the owner said, written in Latin script (Tanglish/Hinglish, e.g.
"Lakshmi akka rendu kilo ponni arisi udhaar"), not in Tamil or Devanagari script.`;

/**
 * Transcribe and parse one short audio clip in a single Gemini call (used when the browser's own
 * recognition gives a low-confidence parse). Same shape as sanitize() plus `transcript`.
 */
export async function callGeminiAudio({
  audioBase64, mimeType, customers, items,
  apiKey = GEMINI_API_KEY, model = GEMINI_AUDIO_MODEL, fetch = globalThis.fetch, timeoutMs = LLM_TIMEOUT_MS,
}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [
            { inline_data: { mime_type: String(mimeType || 'audio/webm').split(';')[0].trim(), data: audioBase64 } },
            { text: buildPrompt('(see the attached audio)', customers, items) + AUDIO_EXTRA },
          ],
        }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 768, ...thinkingFor(model) },
      }),
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const json = JSON.parse(text.replace(/^```(?:json)?|```$/g, '').trim());
    const transcript = typeof json.transcript === 'string' ? json.transcript.trim().slice(0, 500) : '';
    return { ...sanitize(json), transcript, source: 'gemini-audio' };
  } finally {
    clearTimeout(timer);
  }
}
