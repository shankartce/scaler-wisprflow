// POST /api/interest: a pilot sign-up from the landing page, stored in the `interest` table with the service role
// (the table has no insert policy, so browsers cannot write to it directly). Same rules as the landing form
// (public/js/landing/signup.js). Sign-up bodies, phone numbers included, are never logged.

import { validateSignup } from '../public/js/landing/signup.js';

/**
 * @param {{ supabase: any, limiter: { hit: (key: string) => boolean } }} deps
 * @returns {(body: any, ip: string) => Promise<{ status: number, json: any }>}
 */
export function createInterestHandler({ supabase, limiter }) {
  return async function submit(body, ip) {
    if (!body || typeof body !== 'object') return { status: 400, json: { error: 'invalid', field: 'shopName' } };
    // A bot filled the hidden field: answer like a success and keep nothing.
    if (body.website) return { status: 204, json: null };
    if (!supabase) return { status: 503, json: { error: 'sign-ups are not open yet' } };
    const v = validateSignup(body);
    if (!v.ok) return { status: 400, json: { error: 'invalid', field: v.field } };
    if (!limiter.hit(ip)) return { status: 429, json: { error: 'too many sign-ups from this network, try later' } };
    try {
      await supabase.rest('interest', { method: 'POST', body: v.row, prefer: 'return=minimal' });
    } catch {
      return { status: 502, json: { error: 'could not save the sign-up' } };
    }
    return { status: 201, json: { ok: true } };
  };
}
