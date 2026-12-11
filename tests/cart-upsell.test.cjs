const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recommend, discountRate } = require('../assets/gebetswerk-upsell-engine.js');

function fixture({ beads = false, gift = false, symbol = false, discount = false, personalized = true } = {}) {
  const properties = { _ref: 'rug-a', ...(personalized ? { 'Name 1': 'Amina' } : {}), ...(beads ? { Gebetskette: 'Weiß' } : {}), ...(gift ? { Geschenkverpackung: 'Ja' } : {}) };
  const base = 2590 + (personalized ? 1000 : 0);
  const items = [{ key: 'rug-a', product_id: 1, variant_id: 11, variant_title: 'Weiß', quantity: 1, properties, original_line_price: base, final_line_price: base }];
  for (const [yes, price, id, product] of [[beads, 690, 21, 2], [gift, 290, 31, 3], [symbol, 390, 32, 3]]) {
    if (yes) items.push({ key: String(id), product_id: product, variant_id: id, quantity: 1, properties: { _ref: 'rug-a', _TeppichVariant: '11' }, original_line_price: price, final_line_price: price });
  }
  const original = items.reduce((sum, i) => sum + i.original_line_price, 0);
  return { threshold: 4000, currency: 'EUR', rugProductId: 1, beadsProductId: 2,
    beads: [{ id: 21, title: 'Weiß', price: 690, available: true }, { id: 22, title: 'Grau', price: 690, available: true }],
    gift: { id: 31, price: 290, available: true },
    cart: { item_count: items.length, items, total_price: discount ? Math.round(original * .9) : original, original_total_price: original, total_discount: discount ? Math.round(original * .1) : 0 },
    discounts: discount ? [{ value_type: 'percentage', value: '10.0', target_type: 'line_item', target_selection: 'all' }] : [] };
}

for (const discount of [false, true]) {
  for (const beads of [false, true]) for (const gift of [false, true]) for (const symbol of [false, true]) {
    test(`PDF combination: discount=${discount}, beads=${beads}, gift=${gift}, symbol=${symbol}`, () => {
      const data = fixture({ beads, gift, symbol, discount });
      const result = recommend(data);
      let expected = null;
      if (data.cart.total_price < 4000) {
        if (!beads) expected = discount && !gift && !symbol ? 'set' : 'beads';
        else if (!gift) expected = 'gift';
      }
      assert.equal(result?.kind || null, expected);
      if (result) assert.ok(data.cart.total_price + result.variants.reduce((sum, v) => sum + Math.floor(v.price * (100 - result.rate) / 100), 0) >= 4000);
    });
  }
}

test('current Shopify prices stay authoritative until admin prices change', () => {
  const data = fixture(); data.beads.forEach(v => v.price = 490);
  assert.equal(recommend(data).cost, 490);
});
test('10% cent boundary accepts a chain at exactly 6.21 remaining', () => {
  const data = fixture({ discount: true }); data.cart.total_price = 3379;
  assert.equal(recommend(data).kind, 'beads');
  data.cart.total_price = 3378;
  assert.equal(recommend(data).kind, 'set');
});
test('without discount a 6.50 gap can be closed by a 6.90 chain', () => {
  const data = fixture(); data.cart.total_price = 3350;
  assert.equal(recommend(data).kind, 'beads');
});
test('do not duplicate an existing gift to close an impossible gap', () => {
  const data = fixture({ gift: true, discount: true }); data.cart.total_price = 3200;
  assert.equal(recommend(data), null);
});
test('no-name rug with a large gap gets progress only', () => assert.equal(recommend(fixture({ personalized: false })), null));
test('exactly 40 EUR and above never get an upsell', () => {
  const data = fixture(); data.cart.total_price = 4000;
  assert.equal(recommend(data), null);
});
test('out of stock chain colors are excluded', () => {
  const data = fixture(); data.beads[0].available = false;
  assert.equal(recommend(data).variants[0].title, 'Grau');
  data.beads[1].available = false;
  assert.equal(recommend(data), null);
});
test('a set is not offered if its gift is out of stock', () => {
  const data = fixture({ discount: true }); data.gift.available = false;
  assert.equal(recommend(data), null);
});
test('unknown and product-specific discounts never produce a free-shipping promise', () => {
  const data = fixture({ discount: true }); data.discounts[0].target_selection = 'entitled';
  assert.equal(recommend(data), null);
  data.discounts[0].target_selection = 'all'; data.discounts[0].value = 20;
  assert.equal(discountRate(data), null);
});
test('additional line discounts are rejected', () => {
  const data = fixture({ discount: true }); data.cart.items[0].final_line_price -= 100;
  assert.equal(recommend(data), null);
});
test('legacy, ambiguous references, unrelated products and other currencies are not upsold', () => {
  const data = fixture(); delete data.cart.items[0].properties._ref;
  assert.equal(recommend(data), null);
  const duplicate = fixture(); duplicate.cart.items.push({ ...duplicate.cart.items[0], key: 'other-rug' });
  assert.equal(recommend(duplicate), null);
  const unrelated = fixture(); unrelated.rugProductId = 999;
  assert.equal(recommend(unrelated), null);
  const foreign = fixture(); foreign.currency = 'USD';
  assert.equal(recommend(foreign), null);
});
test('Silber and Hellgrau prefer Grau', () => {
  for (const color of ['Silber', 'Hellgrau']) {
    const data = fixture(); data.cart.items[0].variant_title = color;
    assert.equal(recommend(data).variants[0].title, 'Grau');
  }
});
test('multiple groups preserve the target parent and do not duplicate extras', () => {
  const data = fixture({ beads: true, discount: true });
  data.cart.items.push({ key: 'rug-b', product_id: 1, variant_id: 12, variant_title: 'Silber', quantity: 1, properties: { _ref: 'rug-b' }, original_line_price: 0, final_line_price: 0 });
  const plan = recommend(data);
  assert.equal(plan.kind, 'beads');
  assert.equal(plan.parent.properties._ref, 'rug-b');
  assert.equal(plan.variants[0].title, 'Grau');
});
test('quantity, stock limits and purchase rules apply to the entire selected group', () => {
  const data = fixture(); data.cart.items[0].quantity = 2;
  data.beads.forEach(v => v.maxQuantity = 1);
  assert.equal(recommend(data), null);
  data.beads.forEach(v => v.maxQuantity = 2);
  const plan = recommend(data);
  assert.equal(plan.cost, 1380);
  data.beads.forEach(v => v.quantityRule = { min: 3 });
  assert.equal(recommend(data), null);
});

// Shopify Cart Transform hides component properties from its merged Ajax line.
test('merged Shopify bundle uses the underlying rug component reference', () => {
  const data = fixture();
  const base = structuredClone(data.cart.items[0]);
  data.cart.items[0].properties = { 'Name 1': 'Amina' };
  data.componentGroups = [{ parentKey: base.key, components: [{ ...base, key: 'component-base' }, { key: 'component-name', product_id: 3, variant_id: 30, quantity: 1, properties: { _ref: 'rug-a', _TeppichVariant: '11' } }] }];
  const plan = recommend(data);
  assert.equal(plan.kind, 'beads');
  assert.equal(plan.componentKey, 'component-base');
  assert.equal(plan.parent.properties._ref, 'rug-a');
});
test('merged bundle components prevent duplicate chain and gift recommendations', () => {
  const data = fixture({ discount: true, beads: true });
  const parent = structuredClone(data.cart.items[0]);
  const child = data.cart.items[1];
  data.cart.items = [{ ...parent, properties: { 'Name 1': 'Amina' } }];
  data.componentGroups = [{ parentKey: parent.key, components: [{ ...parent, key: 'source', properties: { _ref: 'rug-a', 'Name 1': 'Amina' } }, child] }];
  assert.equal(recommend(data).kind, 'gift');
});
