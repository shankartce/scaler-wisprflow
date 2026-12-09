// Pilot sign-up rules, shared: the landing form checks them before sending and server/interest.js checks them
// again before anything is stored. Pure functions plus one fetch call with the fetch injected.

const LANGS = ['en', 'ta', 'hi'];
const ROLES = ['owner', 'staff', 'other'];

/** Trimmed text, '' for missing, or null when the value is not text at all. */
const text = (v) => (v == null ? '' : typeof v === 'string' ? v.trim() : null);

/** An Indian mobile number as 10 digits (+91 and a leading 0 are dropped), or null. */
function mobile(v) {
  if (typeof v !== 'string') return null;
  let d = v.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/**
 * @param {any} f the form fields: { shopName, area, phone, lang, role, note }
 * @returns {{ ok: boolean, field?: string, row?: { shop_name: string, area: string|null, phone: string, lang: string, role: string, note: string|null } }}
 *   ok with the row to store, or not ok with the first field that is wrong
 */
export function validateSignup(f) {
  if (!f || typeof f !== 'object') return { ok: false, field: 'shopName' };
  const shopName = text(f.shopName);
  if (shopName == null || shopName.length < 2 || shopName.length > 80) return { ok: false, field: 'shopName' };
  const area = text(f.area);
  if (area == null || area.length > 80) return { ok: false, field: 'area' };
  const phone = mobile(f.phone);
  if (!phone) return { ok: false, field: 'phone' };
  if (!LANGS.includes(f.lang)) return { ok: false, field: 'lang' };
  if (!ROLES.includes(f.role)) return { ok: false, field: 'role' };
  const note = text(f.note);
  if (note == null || note.length > 300) return { ok: false, field: 'note' };
  return { ok: true, row: { shop_name: shopName, area: area || null, phone, lang: f.lang, role: f.role, note: note || null } };
}

/**
 * Check, then POST /api/interest. Resolves { status, field }: status 0 means the request never got an answer.
 * @param {any} fields
 * @param {(url: string, init: any) => Promise<any>} fetchFn
 */
export async function sendSignup(fields, fetchFn) {
  const v = validateSignup(fields);
  if (!v.ok) return { status: 400, field: v.field };
  try {
    const res = await fetchFn('/api/interest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(fields) });
    const field = res.status === 400 ? ((await res.json().catch(() => ({}))).field || null) : null;
    return { status: res.status, field };
  } catch { return { status: 0, field: null }; }
}

const FIELD_MSG = { shopName: 'msgShopName', area: 'msgArea', phone: 'msgPhone', note: 'msgNote' };

/** The copy.js key for the message that answers a send. A honeypot 204 looks like success on purpose. */
export function messageKey({ status, field = null }) {
  if (status === 201 || status === 204) return 'msgDone';
  if (status === 400) return FIELD_MSG[/** @type {keyof typeof FIELD_MSG} */ (field)] || 'msgCheck';
  if (status === 429) return 'msgTooMany';
  if (status === 503) return 'msgSoon';
  return 'msgFailed';
}
