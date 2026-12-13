// Prices screen: the shop's price list (names, prices, aliases, units) and "Add item".
// The view is pure (vm → html); bindPrices attaches the same listeners as before, scoped to `root`.

import { esc } from '../dom.js';

const UNITS = ['kg', 'litre', 'packet', 'piece'];

/**
 * @param {{ store: any, wide?: boolean }} vm  `wide` (app/layout.js): the list beside the Add item form.
 */
export function pricesView({ store, wide = false }) {
  const units = UNITS;
  const list = `
    <h2>Price list</h2>
    ${store.state.items.some((i) => i.priceStatus === 'unconfirmed') ? `<p class="note">${store.state.items.filter((i) => i.priceStatus === 'unconfirmed').length} item(s) have no price yet. Fill them here, or Munshi asks the first time each is used.</p>` : ''}
    <p class="note">Aliases are the words people actually say: Tamil, Hindi, English or brand names. Changes save instantly.</p>
    <div class="list" id="prices">${store.state.items.map((it) => `
      <div class="price-row" data-id="${esc(it.id)}">
        <input class="name" data-f="name" value="${esc(it.name)}" aria-label="Item name">
        <input data-f="price" type="number" min="0" step="0.5" value="${esc(it.price)}" placeholder="price?" aria-label="Price">
        <input class="aliases" data-f="aliases" value="${esc((it.aliases || []).join(', '))}" aria-label="Aliases" placeholder="aliases, comma separated">
        <div class="meta"><select data-f="unit" aria-label="Unit">${units.map((u) => `<option ${u === it.unit ? 'selected' : ''}>${u}</option>`).join('')}</select>
          <span class="note">${it.priceStatus === 'unconfirmed' ? `<b>price not set</b> · per ${esc(it.unit)}` : `₹${esc(it.price)} per ${esc(it.unit)}`}</span>
          <button class="btn danger small" data-del="${esc(it.id)}" aria-label="Delete ${esc(it.name)}">Delete</button></div>
      </div>`).join('')}</div>`;
  const add = `
    <h2>Add item</h2>
    <form id="additem" class="list" style="padding:14px">
      <div class="field"><label for="ni-name">Item</label><input id="ni-name" required placeholder="e.g. Kadalai paruppu"></div>
      <div class="field"><label for="ni-alias">Aliases</label><input id="ni-alias" placeholder="chana dal, bengal gram"></div>
      <div class="field"><label for="ni-unit">Unit</label><select id="ni-unit">${units.map((u) => `<option>${u}</option>`).join('')}</select></div>
      <div class="field"><label for="ni-price">Price (₹)</label><input id="ni-price" type="number" min="0" step="0.5" required></div>
      <button class="btn" type="submit">Add item</button>
    </form>`;
  return wide ? `<div class="screen-grid"><div class="col-main">${list}</div><aside class="col-side" aria-label="Add item">${add}</aside></div>` : list + add;
}

/**
 * @param {ParentNode} root
 * @param {{ store: any, rerender: () => void, confirm: (message: string) => boolean }} deps
 */
export function bindPrices(root, { store, rerender, confirm }) {
  const $ = (sel) => /** @type {any} */ (root.querySelector(sel));
  $('#prices').addEventListener('change', (e) => {
    const row = e.target.closest('.price-row');
    const f = e.target.dataset.f;
    if (!row || !f) return;
    let v = e.target.value;
    if (f === 'price') {
      const p = Number(v);
      if (p > 0) store.confirmPrice(row.dataset.id, p);
      rerender();
      return;
    }
    if (f === 'aliases') v = v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    store.updateItem(row.dataset.id, { [f]: v });
    rerender();
  });
  $('#prices').addEventListener('click', (e) => {
    const id = e.target.dataset.del;
    if (id && confirm('Delete this item?')) { store.removeItem(id); rerender(); }
  });
  $('#additem').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addItem({
      name: $('#ni-name').value.trim(),
      aliases: $('#ni-alias').value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
      unit: $('#ni-unit').value, price: $('#ni-price').value,
    });
    rerender();
  });
}
