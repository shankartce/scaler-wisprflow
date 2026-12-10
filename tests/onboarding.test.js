import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore } from '../public/js/data.js';
import { importContacts, loadStarterItems, starterListReady } from '../public/js/onboarding.js';

const pilot = () => createStore({ backend: { load: () => null, save: () => {} }, mode: 'pilot', shopId: 'S1', deviceId: 'D1' });
const starter = JSON.parse(readFileSync(new URL('../public/data/starter-items.json', import.meta.url), 'utf8'));

test('importContacts keeps the last 10 digits, splits a trailing honorific and dedupes by phone', () => {
  const store = pilot();
  store.addCustomer({ name: 'Existing', phone: '9876500000' });
  const r = importContacts(store, [
    { name: ['Selvi Akka'], tel: ['+91 98765 43210'] },
    { name: ['Selvi Akka (2)'], tel: ['098765 43210'] },
    { name: ['Old friend'], tel: ['9876500000'] },
    { name: ['Murugan'], tel: [] },
    { name: [], tel: ['9000000001'] },
  ]);
  assert.deepEqual(r, { added: 2, skipped: 3 });
  const selvi = store.state.customers.find((c) => c.name === 'Selvi');
  assert.equal(selvi.honorific, 'akka');
  assert.equal(selvi.phone, '9876543210');
  assert.equal(selvi.lang, 'ta');
  const m = store.state.customers.find((c) => c.name === 'Murugan');
  assert.equal(m.phone, '');
});

test('starter list: about 150 items, every one unpriced, with aliases and a unit', () => {
  assert.ok(starter.length >= 140 && starter.length <= 170, `got ${starter.length}`);
  for (const it of starter) {
    assert.ok(it.name && Array.isArray(it.aliases) && it.unit, JSON.stringify(it));
    assert.equal('price' in it, false, `${it.name} must not ship a price`);
  }
  assert.equal(new Set(starter.map((i) => i.name.toLowerCase())).size, starter.length, 'no duplicate names');
});

test('loadStarterItems adds unconfirmed items with price null and skips existing names', () => {
  const store = pilot();
  store.addItem({ name: 'Ponni rice', aliases: ['ponni'], unit: 'kg', price: 60 });
  const r = loadStarterItems(store, starter);
  assert.equal(r.added, starter.length - 1);
  assert.equal(r.skipped, 1);
  const unconfirmed = store.state.items.filter((i) => i.priceStatus === 'unconfirmed');
  assert.equal(unconfirmed.length, starter.length - 1);
  assert.ok(unconfirmed.every((i) => i.price === null));
  assert.equal(store.state.items.find((i) => i.name === 'Ponni rice').price, 60);
});

test('starterListReady: demo always; a pilot phone only after its first successful pull', () => {
  const demo = createStore({ backend: { load: () => null, save: () => {} } });
  assert.equal(starterListReady(demo, null), true);
  const pilot = createStore({ backend: { load: () => null, save: () => {} }, mode: 'pilot', shopId: 'S1' });
  assert.equal(starterListReady(pilot, null), false, 'no sync yet');
  assert.equal(starterListReady(pilot, { pulledAt: null }), false, 'never pulled: another phone may have added the list');
  assert.equal(starterListReady(pilot, { pulledAt: 123 }), true);
});