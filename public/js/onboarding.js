// Pilot onboarding helpers: import customers from the phone's contacts (Contact Picker API) and
// load the starter Tamil Nadu item list. Starter items carry no price until the owner or field
// staff confirms one (the engine asks "Price for X?" the first time an item is used).

import { HONORIFICS } from './match.js';

const tidyName = (s) => String(s || '').replace(/\(.*?\)/g, ' ').replace(/[^\p{L}\p{M}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim();
const last10 = (tel) => String(tel || '').replace(/\D/g, '').slice(-10);

/**
 * contacts: Contact Picker output [{ name: [str], tel: [str] }].
 * Keeps the last 10 digits, dedupes by phone (or by name when there is no phone), defaults the
 * bill language to Tamil and splits a trailing honorific ("Selvi Akka" → Selvi + akka).
 */
export function importContacts(store, contacts, { lang = 'ta' } = {}) {
  let added = 0;
  let skipped = 0;
  const phones = new Set(store.state.customers.map((c) => last10(c.phone)).filter((p) => p.length === 10));
  const names = new Set(store.state.customers.map((c) => store.displayName(c).toLowerCase()));
  for (const c of contacts || []) {
    const full = tidyName((c.name || [])[0]);
    const phone = (c.tel || []).map(last10).find((p) => p.length === 10) || '';
    if (!full) { skipped++; continue; }
    const words = full.split(' ');
    let honorific = '';
    if (words.length > 1 && HONORIFICS.has(words[words.length - 1].toLowerCase())) honorific = words.pop().toLowerCase();
    const name = words.join(' ');
    const key = (honorific ? `${name} ${honorific}` : name).toLowerCase();
    if ((phone && phones.has(phone)) || (!phone && names.has(key))) { skipped++; continue; }
    store.addCustomer({ name, honorific, phone, lang });
    if (phone) phones.add(phone);
    names.add(key);
    added++;
  }
  return { added, skipped };
}

/** Add the starter items as unconfirmed (price null), skipping names the shop already has. */
export function loadStarterItems(store, list) {
  let added = 0;
  let skipped = 0;
  const have = new Set(store.state.items.map((i) => i.name.toLowerCase()));
  for (const it of list || []) {
    if (!it || !it.name || have.has(it.name.toLowerCase())) { skipped++; continue; }
    store.addItem({ name: it.name, aliases: it.aliases || [], unit: it.unit || 'packet', priceStatus: 'unconfirmed' });
    have.add(it.name.toLowerCase());
    added++;
  }
  return { added, skipped };
}

/**
 * A pilot phone adds the starter list only after it has pulled from the server once: before that it
 * cannot see items another phone of the shop already added (they have different ids, so both would sync).
 */
export function starterListReady(store, syncStatus) {
  return store.mode !== 'pilot' || Boolean(syncStatus && syncStatus.pulledAt);
}