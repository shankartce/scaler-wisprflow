// Shop sign-in with a shop code + 4-digit PIN.
// The PIN never reaches Supabase: the server turns it into a password with a secret pepper,
// so a leaked Supabase password hash cannot be brute-forced over the 10,000 possible PINs.
import { createHmac } from 'node:crypto';

const CODE_RE = /^[A-Za-z0-9]{3,12}$/;
const PIN_RE = /^\d{4}$/;

export function shopEmail(code) {
  return `${String(code).toLowerCase()}@shops.bolkhata.app`;
}

export function shopPassword(code, pin, pepper) {
  return createHmac('sha256', String(pepper)).update(`${String(code).toLowerCase()}:${pin}`).digest('hex');
}

export function validShopCredentials(code, pin) {
  return CODE_RE.test(String(code ?? '')) && PIN_RE.test(String(pin ?? ''));
}

/** Fixed-window attempt counter per key (shop code). hit() returns false once the key is over the limit. */
export function createLimiter({ max = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      const rec = hits.get(key);
      if (!rec || t - rec.start > windowMs) { hits.set(key, { start: t, count: 1 }); return true; }
      rec.count++;
      return rec.count <= max;
    },
  };
}

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
/**
 * PIN guessing limits, counted on failed sign-ins only. A 4-digit PIN has 10,000 values, so a shop code
 * allows at most 10 wrong PINs a day (half the PINs would take over a year), plus 5 in any 15 minutes.
 * One IP gets 20 wrong PINs an hour across all codes.
 */
export const LOGIN_LIMITS = { codeShort: { max: 5, ms: 15 * MIN }, codeDay: { max: 10, ms: DAY }, ip: { max: 20, ms: 60 * MIN } };

/** In-memory failure log (tests and local runs). Forgets entries older than a day. */
export function memoryFailures({ now = Date.now } = {}) {
  let list = [];
  return {
    async recent(kind, key, since) {
      return list.filter((f) => f.kind === kind && f.key === key && f.at >= since).map((f) => f.at);
    },
    async add(kind, key, at) {
      list = list.filter((f) => f.at >= now() - DAY);
      list.push({ kind, key, at });
    },
  };
}

/** Failure log in Supabase (table login_failures, service role), so restarts and sleeps don't reset it. */
export function supabaseFailures(supabase) {
  return {
    async recent(kind, key, since) {
      const rows = await supabase.rest(
        `login_failures?select=at&kind=eq.${kind}&key=eq.${encodeURIComponent(key)}&at=gte.${since}&limit=100`,
      );
      return (rows || []).map((r) => Number(r.at));
    },
    async add(kind, key, at) {
      await supabase.rest('login_failures', { method: 'POST', body: { kind, key, at }, prefer: 'return=minimal' });
    },
  };
}

export function createLoginHandler({ supabase, pepper, now = Date.now, failures = memoryFailures({ now }) }) {
  async function locked(code, ip, t) {
    const L = LOGIN_LIMITS;
    const [byCode, byIp] = await Promise.all([failures.recent('code', code, t - L.codeDay.ms), failures.recent('ip', ip, t - L.ip.ms)]);
    return byCode.length >= L.codeDay.max
      || byCode.filter((at) => at >= t - L.codeShort.ms).length >= L.codeShort.max
      || byIp.length >= L.ip.max;
  }

  return async function login(body, ip = 'unknown') {
    const { code, pin } = body || {};
    if (!validShopCredentials(code, pin)) return { status: 400, json: { error: 'bad-request' } };
    if (!supabase || !pepper) return { status: 503, json: { error: 'sign-in not configured' } };
    const key = String(code).toLowerCase();
    const t = now();
    try {
      if (await locked(key, ip, t)) return { status: 429, json: { error: 'locked' } };
    } catch {
      return { status: 503, json: { error: 'unavailable' } }; // can't check the limits: don't allow a guess
    }
    try {
      const s = await supabase.passwordGrant(shopEmail(code), shopPassword(code, pin, pepper));
      const shopId = s.user && s.user.app_metadata && s.user.app_metadata.shop_id;
      if (!shopId) return { status: 403, json: { error: 'not-a-shop' } };
      return {
        status: 200,
        json: { access_token: s.access_token, refresh_token: s.refresh_token, expires_in: s.expires_in, shop_id: shopId },
      };
    } catch (err) {
      if (err.status === 400 || err.status === 401) {
        await Promise.all([failures.add('code', key, t), failures.add('ip', ip, t)]).catch(() => {});
        return { status: 401, json: { error: 'wrong-pin' } };
      }
      return { status: 502, json: { error: 'auth-failed' } };
    }
  };
}
