/* Direct, explicitly confirmed extras for a single personalized rug group. */
(function () {
  'use strict';
  const engine = window.GWCartUpsell;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cartUrl = (window.routes?.cart_url || '/cart');
  const endpoint = name => (window.routes?.['cart_' + name + '_url'] || '/cart/' + name) + '.js';
  let sequence = 0;
  async function request(url, body) {
    const response = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) } : { headers: { Accept: 'application/json' } });
    const result = await response.json();
    if (!response.ok || result.errors || result.status >= 400) throw new Error('cart-request');
    return result;
  }
  const fingerprint = cart => JSON.stringify([cart.total_price, cart.total_discount, cart.items.map(i => [i.key, i.quantity, i.properties])]);

  class GWCartUpsell extends HTMLElement {
    connectedCallback() {
      if (this.initialized) return;
      this.initialized = true;
      this.uid = 'gw-upsell-' + (++sequence);
      try {
        this.data = JSON.parse(this.querySelector('[data-upsell-data]').textContent);
        this.zeile = this.dataset.modus === 'zeile';
        this.plan = this.zeile ? engine.chainOffer(this.data) : engine.recommend(this.data);
        this.money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: this.data.currency });
        if (this.plan) this.zeile ? this.renderZeile() : this.renderOffer();
        const message = sessionStorage.getItem('gw-upsell-message');
        if (message) { sessionStorage.removeItem('gw-upsell-message'); this.showError(message); }
      } catch (error) {
        // The server-rendered progress and checkout remain usable without recommendations.
        console.warn('Gebetswerk: Zusatzempfehlung konnte nicht geladen werden.', error);
      }
    }
    format(cents) { return this.money.format(cents / 100); }
    renderZeile() {
      this.selected = this.plan.variants[0];
      const host = this.querySelector('[data-upsell-offer]');
      host.hidden = false;
      host.innerHTML = `<div class="gw-angebot"><div>
        <p class="gw-angebot__titel">Gebetskette für ${escape(this.format(this.plan.cost))}</p>
        <p class="gw-angebot__text">${this.plan.gratis ? 'Damit ist der Versand gratis' : 'Passend in ' + escape(this.selected.title)}</p>
      </div><button type="button" class="gw-angebot__knopf" data-upsell-add aria-label="Gebetskette in ${escape(this.selected.title)} dazu">Dazu</button></div>`;
      host.querySelector('[data-upsell-add]').addEventListener('click', () => this.add());
    }
    renderOffer() {
      const p = this.plan;
      const qty = p.parent.quantity;
      const isGift = p.kind === 'gift';
      const variants = this.data.beads || [];
      const preferred = engine.matchingVariant(variants.filter(v => engine.purchasable(v, qty)), p.parent.variant_title);
      this.selected = !isGift && preferred?.id === p.variants[0].id ? preferred : null;
      const title = { beads: 'Passende Gebetskette', set: 'Gebetskette & Geschenkschleife', gift: 'Mit Geschenkschleife verpacken' }[p.kind];
      const host = this.querySelector('[data-upsell-offer]');
      host.hidden = false;
      host.innerHTML = `<div class="gw-upsell__card">
        <div class="gw-upsell__top"><div class="gw-upsell__image" data-offer-image></div><div class="gw-upsell__info">
          <h3>${title}</h3><p class="gw-upsell__for">Für ${escape(p.parent.properties['Name 1'] || p.parent.product_title)} · ${escape(p.parent.variant_title)}${qty > 1 ? ' · ' + qty + ' Stück' : ''}</p>
          <p class="gw-upsell__price" data-offer-price></p>
          ${isGift ? '' : '<p class="gw-upsell__color" data-offer-color></p>'}
        </div></div>
        ${isGift ? '' : `<details class="gw-upsell__colors"${this.selected ? '' : ' open'}><summary>Farbe ${this.selected ? 'ändern' : 'auswählen'}</summary><fieldset><legend class="visually-hidden">Farbe der Gebetskette</legend><div class="gw-upsell__swatches">${variants.map(v => {
          const available = engine.purchasable(v, qty);
          return `<label class="gw-upsell__swatch${available ? '' : ' is-unavailable'}"><input type="radio" name="${this.uid}-color" value="${v.id}"${this.selected?.id === v.id ? ' checked' : ''}${available ? '' : ' disabled'}><span>${v.image ? `<img src="${escape(v.image)}" alt="" width="48" height="48">` : '<span class="gw-upsell__swatch-placeholder" aria-hidden="true">○</span>'}<span>${escape(v.title)}${available ? '' : ' – nicht verfügbar'}</span></span></label>`;
        }).join('')}</div></fieldset></details>`}
        <p class="gw-upsell__benefit" data-offer-benefit></p>
        <button type="button" class="gw-upsell__add" data-upsell-add></button>
      </div>`;
      host.addEventListener('change', event => {
        if (!event.target.matches('input[type="radio"]')) return;
        this.selected = variants.find(v => String(v.id) === event.target.value);
        host.querySelector('summary').textContent = 'Farbe ändern';
        this.updateOffer();
      });
      host.querySelector('[data-upsell-add]').addEventListener('click', () => this.add());
      this.updateOffer();
    }
    updateOffer() {
      if (this.zeile) {
        const button = this.querySelector('[data-upsell-add]');
        if (button) { button.disabled = false; button.textContent = 'Dazu'; }
        return;
      }
      const p = this.plan;
      const bead = this.selected;
      const variants = p.kind === 'gift' ? [this.data.gift] : [bead, ...(p.kind === 'set' ? [this.data.gift] : [])];
      const complete = variants.every(Boolean);
      const shown = complete ? variants : p.variants;
      const cost = shown.reduce((sum, v) => sum + v.price * p.parent.quantity, 0);
      const net = shown.reduce((sum, v) => sum + Math.floor(v.price * p.parent.quantity * (100 - p.rate) / 100), 0);
      const image = this.querySelector('[data-offer-image]');
      image.innerHTML = bead?.image ? `<img src="${escape(bead.image)}" alt="Gebetskette ${escape(bead.title)}" width="64" height="64" loading="lazy">` : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3Zm0 0h4a3 3 0 1 0-3-3l-1 3Z"/></svg>';
      this.querySelector('[data-offer-price]').textContent = '+ ' + this.format(p.rate ? net : cost) + (p.rate ? ' inkl. 10 % Rabatt' : '') + (p.parent.quantity > 1 ? ' gesamt' : '');
      const color = this.querySelector('[data-offer-color]');
      if (color) color.textContent = bead ? 'Farbe: ' + bead.title : 'Bitte wähle deine Kettenfarbe.';
      this.querySelector('[data-offer-benefit]').textContent = net >= this.data.threshold - this.data.cart.total_price ? 'Mit dieser Ergänzung erreichst du kostenlosen Versand.' : 'Diese Ergänzung bringt dich dem kostenlosen Versand näher.';
      const button = this.querySelector('[data-upsell-add]');
      button.disabled = !complete;
      button.textContent = complete ? ({ beads: 'Gebetskette hinzufügen', set: 'Kette & Schleife hinzufügen', gift: 'Geschenkschleife hinzufügen' }[p.kind]) : 'Zuerst Farbe auswählen';
    }
    showError(message) {
      const error = this.querySelector('[data-upsell-error]');
      error.hidden = false;
      error.textContent = message;
    }
    async refresh(message) {
      if (window.GWCart) {
        await window.GWCart.aktualisiere();
        if (message) window.GWCart.meldung(message);
        return;
      }
      if (this.dataset.context === 'page' || document.querySelector('gw-cart-upsell[data-context="page"]')) {
        if (message) sessionStorage.setItem('gw-upsell-message', message);
        window.location.reload();
        return;
      }
      const drawer = document.querySelector('cart-drawer');
      const ids = drawer.getSectionsToRender().map(s => s.id);
      const sections = await request(cartUrl.replace(/cart$/, '') + '?sections=' + encodeURIComponent(ids.join(',')));
      if (ids.some(id => !sections[id])) throw new Error('section-refresh');
      drawer.renderContents({ sections });
      if (message) drawer.querySelector('gw-cart-upsell')?.showError(message);
    }
    async fetchData() {
      // Shopify's /cart route ignores alternate Liquid views when Accept is JSON.
      const response = await fetch(cartUrl + '?view=gw-upsell-data', { headers: { Accept: 'text/html' } });
      if (!response.ok) throw new Error('cart-data');
      const data = await response.json();
      if (!data.cart || !Array.isArray(data.componentGroups)) throw new Error('cart-data');
      return data;
    }
    async add() {
      if (window.gwCartMutation || this.busy) return;
      this.busy = true;
      const button = this.querySelector('[data-upsell-add]');
      button.disabled = true;
      button.textContent = this.zeile ? '…' : 'Wird hinzugefügt …';
      this.setAttribute('aria-busy', 'true');
      let before;
      let beforeData;
      let ownsLock = false;
      let attempted = false;
      let added = false;
      try {
        await window.gwSyncAddons?.();
        if (window.gwCartMutation) throw new Error('busy');
        window.gwCartMutation = true;
        ownsLock = true;
        this.cartControls = [...document.querySelectorAll('.gw-teppich__links, .gw-angebot__knopf, .gw-discount-form, .gw-discount-remove, .cart__ctas, .gw-cart-checkout-btn')].map(element => [element, element.inert]);
        this.cartControls.forEach(([element]) => { element.inert = true; });
        beforeData = await this.fetchData();
        before = beforeData.cart;
        if (fingerprint(before) !== fingerprint(this.data.cart)) {
          await this.refresh('Dein Warenkorb hat sich geändert. Bitte prüfe die aktualisierte Empfehlung.');
          return;
        }
        const parent = before.items.find(i => i.key === this.plan.parent.key);
        if (!parent) throw new Error('stale');
        const group = engine.getGroups(beforeData).find(g => g.parent.key === parent.key);
        if (!group || group.parent.properties._ref !== this.plan.parent.properties._ref) throw new Error('stale');
        const source = group.parent;
        const ref = source.properties._ref;
        const props = { _ref: ref, _TeppichVariant: String(parent.variant_id) };
        const label = [source.properties['Name 1'], source.properties['Name 2']].filter(Boolean).join(' & ');
        if (label) props._Für = label;
        const variants = this.plan.kind === 'gift' ? [this.data.gift] : [this.selected, ...(this.plan.kind === 'set' ? [this.data.gift] : [])];
        if (!variants.every(v => engine.purchasable(v, source.quantity))) throw new Error('unavailable');
        const properties = { ...source.properties };
        if (this.plan.kind !== 'gift') properties.Gebetskette = this.selected.title;
        if (this.plan.kind !== 'beads') properties.Geschenkverpackung = 'Ja';
        attempted = true;
        await request(endpoint('add'), { items: variants.map(v => ({ id: v.id, quantity: source.quantity, properties: props })) });
        await request(endpoint('change'), { id: group.componentKey || parent.key, quantity: source.quantity, properties });
        added = true;
        await this.refresh();
      } catch (error) {
        let message = added ? 'Die Extras wurden hinzugefügt. Bitte lade den Warenkorb neu, um die aktuelle Summe zu sehen.' : 'Das Extra konnte nicht hinzugefügt werden. Bitte versuche es erneut.';
        if (attempted && !added && before) {
          try {
            // Compensate even a partially fulfilled multi-item add; keep the original group intact.
            const currentData = await this.fetchData();
            const ref = this.plan.parent.properties._ref;
            const oldGroup = engine.getGroups(beforeData).find(g => g.parent.properties._ref === ref);
            const currentGroup = engine.getGroups(currentData).find(g => g.parent.properties._ref === ref);
            if (!oldGroup || !currentGroup) throw new Error('group-missing');
            for (const child of currentGroup.children) {
              const quantity = oldGroup.children.find(old => old.key === child.key)?.quantity || 0;
              if (child.quantity !== quantity) await request(endpoint('change'), { id: child.key, quantity });
            }
            // Component keys survive merges; merged presentation keys do not.
            const restored = engine.getGroups(await this.fetchData()).find(g => g.parent.properties._ref === ref);
            if (!restored) throw new Error('group-missing');
            await request(endpoint('change'), { id: restored.componentKey || restored.parent.key, quantity: oldGroup.parent.quantity, properties: oldGroup.parent.properties });
          } catch (rollbackError) {
            message = 'Die Ergänzung konnte nicht vollständig abgeschlossen werden. Bitte lade den Warenkorb neu und prüfe deine Extras vor dem Bezahlen.';
          }
        }
        this.showError(message);
      } finally {
        if (ownsLock) {
          window.gwCartMutation = false;
          this.cartControls?.forEach(([element, inert]) => { element.inert = inert; });
        }
        this.busy = false;
        this.removeAttribute('aria-busy');
        if (this.isConnected) this.updateOffer();
      }
    }
  }
  customElements.define('gw-cart-upsell', GWCartUpsell);
})();
