/* Shared, integer-cent recommendation logic. No discount is created by the theme. */
(function (root) {
  'use strict';
  const isAddon = item => item.properties?._TeppichVariant != null;
  function discountRate(data) {
    if (!data.cart.total_discount) return 0;
    const discounts = data.discounts || [];
    // Only the agreed, cart-wide 10% offer can safely predict new-item prices.
    if (discounts.length !== 1) return null;
    const d = discounts[0];
    if (d.value_type !== 'percentage' || Number(d.value) !== 10 || d.target_selection !== 'all' || d.target_type !== 'line_item') return null;
    const expected = data.cart.original_total_price * 0.1;
    if (Math.abs(data.cart.total_discount - expected) > data.cart.items.length) return null;
    if (data.cart.items.some(item => item.original_line_price !== item.final_line_price)) return null;
    return 10;
  }
  function purchasable(variant, qty) {
    const rule = variant?.quantityRule || {};
    return !!variant?.available && variant.price > 0 && qty >= (rule.min || 1) &&
      qty % (rule.increment || 1) === 0 && (!rule.max || qty <= rule.max) &&
      (variant.maxQuantity == null || qty <= variant.maxQuantity);
  }
  function matchingVariant(variants, color) {
    const mapping = { 'Hellgrau': 'Grau', 'Silber': 'Grau' };
    return variants.find(v => v.title === (mapping[color] || color)) || null;
  }
  function getGroups(data) {
    const parents = data.cart.items.filter(i => !isAddon(i) && i.product_id === data.rugProductId);
    const groups = parents.map(item => {
      const components = data.componentGroups?.find(g => g.parentKey === item.key)?.components || [];
      const sources = components.filter(c => c.variant_id === item.variant_id && c.product_id === item.product_id && !isAddon(c));
      if (components.length && sources.length !== 1) return null;
      const source = sources[0] || item;
      const parent = { ...item, quantity: source.quantity, properties: source.properties || {} };
      const ref = parent.properties._ref;
      if (!ref) return null;
      const children = (components.length ? components : data.cart.items).filter(i => isAddon(i) && i.properties?._ref === ref);
      return { parent, children, componentKey: sources[0]?.key || null,
        beads: !!parent.properties.Gebetskette || children.some(i => i.product_id === data.beadsProductId),
        gift: !!parent.properties.Geschenkverpackung || children.some(i => i.variant_id === data.gift?.id) };
    }).filter(Boolean);
    return groups.filter(g => groups.filter(other => other.parent.properties._ref === g.parent.properties._ref).length === 1);
  }
  function recommend(data) {
    const cart = data.cart;
    if (data.currency !== 'EUR' || !cart.item_count || cart.total_price >= data.threshold) return null;
    const rate = discountRate(data);
    if (rate == null) return null;
    const groups = getGroups(data);
    const parents = cart.items.filter(i => !isAddon(i) && i.product_id === data.rugProductId);
    const missing = data.threshold - cart.total_price;
    const candidates = [];
    const add = (group, kind, variants) => {
      const qty = group.parent.quantity;
      if (!variants.length || !variants.every(v => purchasable(v, qty))) return;
      const cost = variants.reduce((sum, v) => sum + v.price * qty, 0);
      // Conservative per-line rounding: never over-promise a threshold by a cent.
      const gain = variants.reduce((sum, v) => sum + Math.floor(v.price * qty * (100 - rate) / 100), 0);
      if (gain >= missing) candidates.push({ ...group, kind, variants, cost, rate });
    };
    for (const group of groups.filter(g => !g.beads)) {
      const available = (data.beads || []).filter(v => purchasable(v, group.parent.quantity));
      const preferred = matchingVariant(available, group.parent.variant_title);
      const ordered = preferred ? [preferred, ...available.filter(v => v !== preferred)] : available;
      for (const bead of ordered) {
        add(group, 'beads', [bead]);
        if (!group.gift) add(group, 'set', [bead, data.gift]);
      }
    }
    if (parents.length && parents.every(p => groups.find(g => g.parent.key === p.key)?.beads)) {
      groups.filter(g => !g.gift).forEach(group => add(group, 'gift', [data.gift]));
    }
    // Prefer a chain alone; within a type choose the least expensive qualifying group.
    candidates.sort((a, b) => (a.kind === 'set') - (b.kind === 'set') || a.cost - b.cost);
    return candidates[0] || null;
  }
  /* Schlichte Zeile während der Ramadan-Aktion: nur bei genau 1 Teppich ohne Kette,
     Farbe passend zum Teppich. `gratis` nur, wenn der Versand damit wirklich frei wird. */
  function chainOffer(data) {
    if (data.currency !== 'EUR') return null;
    const parents = data.cart.items.filter(i => !isAddon(i) && i.product_id === data.rugProductId);
    const groups = getGroups(data);
    if (parents.length !== 1 || groups.length !== 1) return null;
    const group = groups[0];
    if (group.beads || group.parent.quantity !== 1) return null;
    const bead = matchingVariant((data.beads || []).filter(v => purchasable(v, 1)), group.parent.variant_title);
    if (!bead) return null;
    const rate = discountRate(data);
    const missing = data.threshold - data.cart.total_price;
    const gratis = rate != null && missing > 0 && Math.floor(bead.price * (100 - rate) / 100) >= missing;
    return { ...group, kind: 'beads', variants: [bead], cost: bead.price, rate: rate || 0, gratis };
  }
  const api = { recommend, chainOffer, discountRate, purchasable, matchingVariant, isAddon, getGroups };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GWCartUpsell = api;
})(typeof window !== 'undefined' ? window : globalThis);
