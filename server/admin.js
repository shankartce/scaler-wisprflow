// Staff-only admin API: create a pilot shop (a shops row plus its sign-in account).
// Staff are Supabase users with app_metadata.role = 'staff', created by hand once (see supabase/README.md).
// The PIN never leaves this server: the shop's password is HMAC(pepper, code:pin).

import { shopEmail, shopPassword, validShopCredentials } from './auth.js';

const LANGS = ['ta', 'hi', 'en'];
const optText = (v) => v == null || (typeof v === 'string' && v.trim().length <= 80);

export function createAdminHandler({ supabase, pepper }) {
  return async function createShop(token, body) {
    if (!supabase || !pepper) return { status: 503, json: { error: 'admin not configured' } };
    const user = token ? await supabase.getUser(token) : null;
    if (!user || !user.app_metadata || user.app_metadata.role !== 'staff') return { status: 403, json: { error: 'staff only' } };

    const b = body || {};
    const lang = b.lang || 'ta';
    if (!validShopCredentials(b.code, b.pin) || !optText(b.name) || !optText(b.ownerName) || !LANGS.includes(lang)) {
      return { status: 400, json: { error: 'code is 3-12 letters/digits, PIN 4 digits, lang ta|hi|en, names up to 80 characters' } };
    }
    const code = String(b.code).toLowerCase();

    let shop;
    try {
      const rows = await supabase.rest('shops', {
        method: 'POST',
        body: { code, name: b.name ? b.name.trim() : null, owner_name: b.ownerName ? b.ownerName.trim() : null, lang },
        prefer: 'return=representation',
      });
      shop = Array.isArray(rows) ? rows[0] : rows;
    } catch (err) {
      if (err.status === 409 || (err.body && err.body.code === '23505')) return { status: 409, json: { error: 'shop code already exists' } };
      return { status: 502, json: { error: 'could not create shop' } };
    }

    try {
      await supabase.adminCreateUser({
        email: shopEmail(code),
        password: shopPassword(code, b.pin, pepper),
        app_metadata: { shop_id: shop.id, role: 'shop' },
      });
    } catch (err) {
      // Don't leave a shop nobody can sign in to.
      try { await supabase.rest(`shops?id=eq.${encodeURIComponent(shop.id)}`, { method: 'DELETE' }); } catch { /* best effort */ }
      if (err.status === 422) return { status: 409, json: { error: 'a sign-in for this shop code already exists' } };
      return { status: 502, json: { error: 'could not create the shop sign-in' } };
    }
    return { status: 201, json: { shop_id: shop.id, code } };
  };
}
