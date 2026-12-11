const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const engine = require('../assets/gebetswerk-upsell-engine.js');

function setup({ failChange = false, failAddPartway = false, stale = false } = {}) {
  const parent = { key: 'parent', product_id: 1, variant_id: 11, quantity: 1, properties: { _ref: 'a', 'Name 1': 'Amina', Schriftfarbe: 'Gold' } };
  const original = { total_price: 3590, total_discount: 0, items: [structuredClone(parent)] };
  let current = structuredClone(original);
  if (stale) current.total_price++;
  const calls = [];
  let definition;
  let failed = false;
  const sandbox = { console, Intl, globalThis: {}, HTMLElement: class {}, customElements: { define(name, klass) { definition = klass; } }, sessionStorage: { setItem() {} }, document: { querySelectorAll: () => [] } };
  const window = sandbox.window = { GWCartUpsell: engine, gwSyncAddons: async () => {}, location: { reload() {} } };
  sandbox.fetch = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push([url, body]);
    if (url === '/cart/add.js') {
      for (const [index, item] of body.items.entries()) {
        if (failAddPartway && index === 1) return { ok: false, json: async () => ({ status: 422 }) };
        current.items.push({ key: 'new-' + item.id, variant_id: item.id, product_id: item.id === 21 ? 2 : 3, ...item });
      }
    }
    if (url === '/cart/change.js') {
      if (failChange && !failed) { failed = true; return { ok: false, json: async () => ({ status: 422 }) }; }
      const item = current.items.find(i => i.key === body.id);
      if (body.properties) item.properties = body.properties;
      item.quantity = body.quantity;
      if (!body.quantity) current.items = current.items.filter(i => i.key !== body.id);
    }
    if (url === '/cart/update.js') current.items = current.items.filter(i => body.updates[i.key] !== 0);
    return { ok: true, json: async () => structuredClone(current) };
  };
  vm.runInNewContext(fs.readFileSync('assets/gebetswerk-cart-upsell.js', 'utf8'), sandbox);
  const component = new definition();
  const bead = { id: 21, title: 'Weiß', available: true, price: 690 };
  const gift = { id: 31, title: 'Geschenkverpackung', available: true, price: 290 };
  component.data = { cart: original, gift, rugProductId: 1, beadsProductId: 2 };
  component.fetchData = async () => ({ ...component.data, cart: structuredClone(current) });
  component.plan = { parent, kind: 'set' };
  component.selected = bead;
  component.isConnected = true;
  component.querySelector = () => ({ disabled: false, textContent: '' });
  component.setAttribute = component.removeAttribute = component.updateOffer = () => {};
  component.showError = message => { component.error = message; };
  component.refresh = async message => { component.refreshed = true; component.message = message; };
  return { component, current: () => current, window, calls, original };
}

test('adds real child variants and preserves all personalized parent properties', async () => {
  const s = setup(); await s.component.add();
  assert.equal(s.current().items.length, 3);
  assert.equal(s.current().items[0].properties.Schriftfarbe, 'Gold');
  assert.equal(s.current().items[0].properties.Gebetskette, 'Weiß');
  assert.equal(s.current().items[0].properties.Geschenkverpackung, 'Ja');
  for (const item of s.current().items.slice(1)) {
    assert.equal(item.properties._ref, 'a');
    assert.equal(item.properties._TeppichVariant, '11');
    assert.equal(item.properties._Für, 'Amina');
  }
  assert.equal(s.component.refreshed, true);
  assert.equal(s.window.gwCartMutation, false);
});
test('compensates a failed parent update, removing new paid extras', async () => {
  const s = setup({ failChange: true }); await s.component.add();
  assert.deepEqual(s.current(), s.original);
  assert.ok(s.component.error);
  assert.equal(s.window.gwCartMutation, false);
});
test('compensates even a partially fulfilled multi-item add', async () => {
  const s = setup({ failAddPartway: true }); await s.component.add();
  assert.deepEqual(s.current(), s.original);
  assert.ok(s.component.error);
});
test('stale cart refreshes without adding anything', async () => {
  const s = setup({ stale: true }); await s.component.add();
  assert.equal(s.calls.filter(([url]) => url.endsWith('/add.js')).length, 0);
  assert.equal(s.component.refreshed, true);
});
test('concurrent clicks cannot start a second mutation or release its lock', async () => {
  const s = setup(); s.window.gwCartMutation = true; await s.component.add();
  assert.equal(s.calls.length, 0);
  assert.equal(s.window.gwCartMutation, true);
});
