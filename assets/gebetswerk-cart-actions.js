/* Gebetswerk — Aktionen im Warenkorb (Drawer + /cart): Entfernen, Rückgängig,
   Austauschen beim Bearbeiten, Lieferdatum. Lädt global, da der Drawer auf jeder Seite ist.

   Shopify fasst Teppich und Extras per Cart Transform zu EINER Zeile zusammen, /cart.js
   enthält dann keine _ref mehr. Alle Zugriffe laufen deshalb über die Ansicht
   /cart?view=gw-upsell-data, die auch die Bestandteile liefert. */
(function () {
  'use strict';

  const ROUTES = window.routes || {};
  const CART_URL = ROUTES.cart_url || '/cart';
  const endpunkt = name => (ROUTES['cart_' + name + '_url'] || '/cart/' + name) + '.js';
  const wurzel = () => (window.Shopify?.routes?.root) || '/';
  const engine = () => window.GWCartUpsell;

  async function sende(url, body) {
    const antwort = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const daten = await antwort.json();
    if (!antwort.ok || daten.errors || daten.status >= 400) {
      const fehler = new Error('cart-request');
      if (typeof daten.description === 'string') fehler.kundentext = daten.description;
      throw fehler;
    }
    return daten;
  }

  /* Shopify gibt Texte in item_components HTML-codiert aus („Ali &amp; Fatima“) */
  function klartext(properties) {
    const feld = document.createElement('textarea');
    return Object.fromEntries(Object.entries(properties || {}).map(([k, v]) => {
      if (typeof v !== 'string' || !v.includes('&')) return [k, v];
      feld.innerHTML = v;
      return [k, feld.value];
    }));
  }

  async function daten() {
    const antwort = await fetch(CART_URL + '?view=gw-upsell-data', { headers: { Accept: 'text/html' } });
    if (!antwort.ok) throw new Error('cart-data');
    const d = await antwort.json();
    if (!d.cart || !Array.isArray(d.componentGroups)) throw new Error('cart-data');
    d.componentGroups.forEach(g => g.components.forEach(c => { c.properties = klartext(c.properties); }));
    return d;
  }

  const gruppe = (d, ref) => engine().getGroups(d).find(g => g.parent.properties._ref === ref) || null;

  /* Positionen einer Gruppe so, wie /cart/add.js sie braucht */
  const alsPositionen = g => [g.parent, ...g.children].map(i => ({ id: i.variant_id, quantity: i.quantity, properties: i.properties }));

  function loesche(g) {
    if (g.componentKey) return sende(endpunkt('change'), { id: g.parent.key, quantity: 0 });
    const updates = {};
    [g.parent, ...g.children].forEach(i => { updates[i.key] = 0; });
    return sende(endpunkt('update'), { updates });
  }

  /* Eine Änderung nach der anderen; der Abgleich in gebetswerk-cart-sync.js pausiert solange */
  async function gesperrt(aufgabe) {
    if (window.gwCartMutation) throw new Error('busy');
    if (window.gwSyncAddons) await window.gwSyncAddons();
    if (window.gwCartMutation) throw new Error('busy');
    window.gwCartMutation = true;
    try { return await aufgabe(); } finally { window.gwCartMutation = false; }
  }

  /* Bearbeiten: neuen Teppich hinzufügen, DANN den alten entfernen. Geht etwas schief,
     wird der neue wieder entfernt und der alte bleibt. */
  function ersetze(altRef, positionen) {
    const neuRef = positionen[0].properties._ref;
    return gesperrt(async () => {
      if (!gruppe(await daten(), altRef)) {
        const weg = new Error('ref-missing');
        weg.kundentext = 'Dieser Teppich liegt nicht mehr im Warenkorb.';
        throw weg;
      }
      try {
        await sende(endpunkt('add'), { items: positionen });
        const alt = gruppe(await daten(), altRef);
        if (alt) await loesche(alt);
      } catch (fehler) {
        const jetzt = await daten();
        const neu = gruppe(jetzt, neuRef);
        if (neu && !gruppe(jetzt, altRef)) return; // alles angekommen, nur die Antwort ging verloren
        if (neu) await loesche(neu);
        throw fehler;
      }
    });
  }

  /* ── Anzeige neu laden (ohne Seitenwechsel) ───────────────── */
  function ersetzeDrawer(dok) {
    const drawer = document.querySelector('cart-drawer');
    const quelle = dok.querySelector('#CartDrawer');
    const ziel = document.getElementById('CartDrawer');
    if (!drawer || !quelle || !ziel) return;
    const scroll = ziel.querySelector('.gw-drawer-scroll')?.scrollTop || 0;
    ziel.innerHTML = quelle.innerHTML;
    drawer.classList.toggle('is-empty', !!quelle.querySelector('.drawer__inner-empty'));
    ziel.querySelector('#CartDrawer-Overlay')?.addEventListener('click', drawer.close.bind(drawer));
    const neu = ziel.querySelector('.gw-drawer-scroll');
    if (neu) neu.scrollTop = scroll;
  }

  function ersetzeZaehler(dok) {
    const quelle = dok.querySelector('#cart-icon-bubble') || dok.querySelector('.shopify-section');
    const ziel = document.getElementById('cart-icon-bubble');
    if (quelle && ziel) ziel.innerHTML = quelle.innerHTML;
  }

  async function aktualisiere() {
    const parse = html => new DOMParser().parseFromString(html, 'text/html');
    const seite = document.getElementById('gw-cart-root');
    if (seite) {
      const antwort = await fetch(CART_URL, { headers: { Accept: 'text/html' } });
      if (!antwort.ok) throw new Error('section-refresh');
      const dok = parse(await antwort.text());
      const quelle = dok.getElementById('gw-cart-root');
      if (!quelle) throw new Error('section-refresh');
      seite.innerHTML = quelle.innerHTML;
      ersetzeDrawer(dok);
      ersetzeZaehler(dok);
      return;
    }
    const antwort = await fetch(wurzel() + '?sections=cart-drawer,cart-icon-bubble', { headers: { Accept: 'application/json' } });
    if (!antwort.ok) throw new Error('section-refresh');
    const teile = await antwort.json();
    if (teile['cart-drawer']) ersetzeDrawer(parse(teile['cart-drawer']));
    if (teile['cart-icon-bubble']) ersetzeZaehler(parse(teile['cart-icon-bubble']));
  }

  /* ── Kurze Meldung mit „Rückgängig“ ───────────────────────── */
  let meldungTimer = null;
  function meldung(text, aktion) {
    clearTimeout(meldungTimer);
    document.querySelectorAll('.gw-meldung').forEach(m => m.remove());
    const box = document.createElement('div');
    box.className = 'gw-meldung';
    box.setAttribute('role', 'status');
    const p = document.createElement('p');
    p.textContent = text;
    box.append(p);
    if (aktion) {
      const knopf = document.createElement('button');
      knopf.type = 'button';
      knopf.textContent = aktion.label;
      knopf.addEventListener('click', () => { box.remove(); aktion.los(); });
      box.append(knopf);
    }
    const drawer = document.querySelector('cart-drawer.active .drawer__inner');
    if (drawer) box.classList.add('gw-meldung--drawer');
    (drawer || document.body).append(box);
    box.querySelector('button')?.focus({ preventScroll: true });
    meldungTimer = setTimeout(() => box.remove(), 8000);
  }

  function sperreAnzeige(an) {
    document.querySelectorAll('#CartDrawer, #gw-cart-root').forEach(el => {
      el.toggleAttribute('data-gw-laedt', an);
      if (an) el.setAttribute('aria-busy', 'true'); else el.removeAttribute('aria-busy');
    });
  }

  const FEHLER = 'Das hat nicht geklappt. Bitte versuch es noch einmal.';

  async function entferne(zeile) {
    const { ref, key, name } = zeile.dataset;
    sperreAnzeige(true);
    try {
      const positionen = await gesperrt(async () => {
        const g = ref ? gruppe(await daten(), ref) : null;
        if (!g) { await sende(endpunkt('change'), { id: key, quantity: 0 }); return null; }
        await loesche(g);
        return alsPositionen(g);
      });
      await aktualisiere();
      meldung(name ? 'Teppich für ' + name + ' entfernt' : 'Teppich entfernt', positionen && {
        label: 'Rückgängig', los: () => stelleWiederHer(positionen),
      });
    } catch (e) {
      console.error('Entfernen:', e);
      await aktualisiere().catch(() => {});
      meldung(FEHLER);
    } finally {
      sperreAnzeige(false);
    }
  }

  async function stelleWiederHer(positionen) {
    sperreAnzeige(true);
    try {
      await gesperrt(() => sende(endpunkt('add'), { items: positionen }));
      await aktualisiere();
    } catch (e) {
      console.error('Rückgängig:', e);
      meldung(e.kundentext || FEHLER);
    } finally {
      sperreAnzeige(false);
    }
  }

  document.addEventListener('click', e => {
    const weg = e.target.closest('[data-gw-entfernen]');
    if (weg) {
      e.preventDefault();
      if (!window.gwCartMutation) entferne(weg.closest('[data-gw-teppich]'));
      return;
    }
    const bearbeiten = e.target.closest('[data-gw-bearbeiten]');
    if (bearbeiten) {
      try { sessionStorage.setItem('gw-bearbeiten-von', bearbeiten.closest('#gw-cart-root') ? 'seite' : 'drawer'); } catch (err) { /* egal */ }
    }
  });

  /* ── Lieferdatum im Warenkorb ───────────────────────────────
     Die Einstellungen (Tage, Uhrzeit) gehören zur Produktseite. Damit sie nur an
     einer Stelle gepflegt werden, liest der Warenkorb sie von dort und merkt sie sich. */
  const LIEFER_KEY = 'gw-lieferung-v1';
  let lieferQuelle = null;

  function lieferBox(dok) {
    const box = dok.querySelector('.gw-delivery[data-auto-express="true"]');
    return box ? { ...box.dataset } : null;
  }

  function lieferdaten(url) {
    if (lieferQuelle) return lieferQuelle;
    lieferQuelle = (async () => {
      let d = lieferBox(document);
      if (!d) { try { d = JSON.parse(sessionStorage.getItem(LIEFER_KEY)); } catch (e) { /* egal */ } }
      if (!d) {
        const antwort = await fetch(url, { headers: { Accept: 'text/html' } });
        d = lieferBox(new DOMParser().parseFromString(await antwort.text(), 'text/html'));
      }
      if (d) { try { sessionStorage.setItem(LIEFER_KEY, JSON.stringify(d)); } catch (e) { /* egal */ } }
      return d;
    })().catch(() => { lieferQuelle = null; return null; });
    return lieferQuelle;
  }

  if (!customElements.get('gw-lieferdatum')) {
    customElements.define('gw-lieferdatum', class extends HTMLElement {
      async connectedCallback() {
        const d = await lieferdaten(this.dataset.url);
        if (d && window.GW_DELIVERY_TEXT) this.textContent = window.GW_DELIVERY_TEXT({ dataset: d }, this.dataset.express === 'true');
      }
    });
  }

  /* ── Aktion pünktlich ein- und ausblenden, auch auf zwischengespeicherten Seiten ── */
  function schalteAktion() {
    const cfg = window.GW_AKTION;
    if (!cfg || !window.GWAktion) return;
    const jetzt = window.GWAktion.jetztInWien();
    const an = window.GWAktion.istAktiv(cfg, jetzt);
    document.querySelectorAll('[data-gw-aktion]').forEach(el => {
      const art = el.dataset.gwAktion;
      el.hidden = art === 'aus' ? an : art === 'liefersatz' ? !(an && jetzt <= cfg.liefersatzEnde) : !an;
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schalteAktion);
  else schalteAktion();

  window.GWCart = { daten, gruppe, ersetze, aktualisiere, meldung };
})();
