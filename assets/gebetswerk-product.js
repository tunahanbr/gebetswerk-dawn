/* Gebetswerk — Produktseite
   Shopify Cart API: /cart/add.js. Name, Symbol, Kette & Co. sind eigene Positionen;
   alles, was zu einem Teppich gehört, trägt dieselbe Property "_ref".

   Mehrere Teppiche: Das Formular zeigt immer genau EINEN Teppich. Alle Teppiche liegen
   als Momentaufnahmen in `teppiche`; beim Wechseln wird die eine gesichert und die andere
   ins Formular geladen. Preise und Aktionszeitraum rechnet assets/gebetswerk-aktion.js. */
(function () {
  'use strict';

  /* ── Data from Liquid ─────────────────────────────────────── */
  const ROUTES         = window.routes            || {};
  const CART_ADD_URL   = (ROUTES.cart_add_url || '/cart/add') + '.js';
  const CART_JS_URL    = (ROUTES.cart_url || '/cart') + '.js';
  const VARIANTS       = window.GW_VARIANTS       || [];
  const PRICES         = window.GW_PRICES         || { name1: 1000, name2: 1000, symbol: 390 };
  const ADDON_VARIANTS = window.GW_ADDON_VARIANTS || { name1: 0, name2: 0, symbol: 0 };
  const SYMBOLS        = window.GW_SYMBOLS        || [
    { id: 'none', label: 'Keins', icon: '—' },
    { id: 'moon', label: 'Halbmond', icon: '☾' },
    { id: 'heart', label: 'Herz', icon: '♥' },
    { id: 'infinity', label: 'Unendlich', icon: '∞' },
  ];
  /* U+FE0E Variation Selector-15: erzwingt Text- statt Emoji-Darstellung (☾ ♥ ∞) auf Mobile */
  const VS_TEXT    = String.fromCharCode(0xFE0E);
  const SYM_ICONS  = Object.fromEntries(SYMBOLS.map(s => [s.id, s.icon]));
  const SYM_LABELS = Object.fromEntries(SYMBOLS.map(s => [s.id, s.label]));
  const STRINGS = Object.assign({
    atc:     'In den Warenkorb',
    soldOut: 'Ausverkauft',
    added:   '✓ Im Warenkorb',
    buyNow:  'Jetzt kaufen',
    urgency: 'Nur noch [Anzahl] Stück verfügbar',
  }, window.GW_STRINGS || {});

  const A       = window.GWAktion;
  const AKTION  = window.GW_AKTION || { an: false, stufen: [], basis: 0, versand: 499, versandAb: 4000 };
  const STUFEN  = [...AKTION.stufen].sort((a, b) => a.menge - b.menge);
  const POS_LABELS = { above: 'Über dem Namen', below: 'Unter dem Namen', left: 'Links', right: 'Rechts', between: 'Zwischen den Namen' };
  const FELD_LABELS = { Geschenkverpackung: 'Geschenkschleife' };
  const ENTWURF_KEY = 'gw-teppiche-v1';

  const nameMax = el => (el && el.maxLength > 0 ? el.maxLength : 11);

  /* ── State ────────────────────────────────────────────────── */
  const state = {
    variantId:    VARIANTS[0]?.id || null,
    variantPrice: VARIANTS[0]?.price || 0,
    available:    VARIANTS[0] ? VARIANTS[0].available !== false : true,
    personalize:  true,
    twoNames:     false,
    name1:        '',
    name2:        '',
    thread:       'gold',
    threadHex:    '#c9a24a',
    threadLabel:  'Gold',
    symbol:       'none',
    symbolPos:    'left',
    loading:      false,
  };

  /* ── Dynamic Addon State ──────────────────────────────────── */
  // Key → { fieldKey, value, surchargeCents, variantId, separateLineItem }
  const addonMap = new Map();

  /* ── Mehrere Teppiche ─────────────────────────────────────── */
  let teppiche  = [];      // Momentaufnahmen, die ersten `anzahl` gelten
  let anzahl    = 1;
  let aktiv     = 0;       // Teppich im Formular
  let offen     = 0;       // aufgeklappte Zeile in „Deine Bestellung“ (-1 = keine)
  let standard  = null;    // leeres Formular
  let bearbeite = null;    // { ref } beim Bearbeiten eines Teppichs aus dem Warenkorb
  let laedtForm = false;   // true, während eine Momentaufnahme ins Formular geladen wird
  let korb      = { teppiche: 0, summe: 0, codeProzent: 0 };

  const kopie = o => JSON.parse(JSON.stringify(o));
  /* Ohne laufende Aktion zeigt die Seite die normale Produktseite: ein Teppich mit
     Menge − 1 +, ohne Auswahlliste. Steht beim Laden fest, damit nichts mittendrin umspringt. */
  const NORMAL = !(A && A.istAktiv(AKTION));
  const aktionAktiv = () => !NORMAL && A.istAktiv(AKTION);
  const teppichWort = n => n + (n === 1 ? ' Teppich' : ' Teppiche');

  /* ── Helpers ──────────────────────────────────────────────── */
  const $ = id => document.getElementById(id);
  const moneyFormatter = new Intl.NumberFormat(window.GW_MONEY?.locale || 'de-AT', {
    style: 'currency',
    currency: window.GW_MONEY?.currency || 'EUR',
  });
  const fmt = cents => moneyFormatter.format(cents / 100);

  /* Formular → Momentaufnahme */
  function momentaufnahme() {
    const addons = {};
    addonMap.forEach((a, key) => { addons[key] = a.value || ''; });
    return {
      variantId: state.variantId, personalize: state.personalize,
      name1: state.name1, twoNames: state.twoNames, name2: state.name2,
      thread: state.thread, symbol: state.symbol, symbolPos: state.symbolPos,
      addons, menge: (teppiche[aktiv] && teppiche[aktiv].menge) || 1,
    };
  }

  const alle = sel => Array.from(document.querySelectorAll(sel));
  const swatchFuer = id => alle('.gw-color-swatch[data-variant-id]').find(b => Number(b.dataset.variantId) === Number(id));
  const threadFuer = id => alle('[data-thread]').find(b => b.dataset.thread === id);
  const farbeVon   = t => swatchFuer(t.variantId)?.dataset.colorName || '';
  const varianteVon = t => VARIANTS.find(v => v.id === t.variantId);
  const lieferbar  = t => varianteVon(t)?.available !== false;

  /* Zu welchem Bedienelement gehört ein Add-on-Wert? */
  function addonElement(key, wert) {
    const id = key.slice(key.indexOf('-') + 1);
    if (key.startsWith('text-')) return alle('[data-addon="text"]').find(e => e.dataset.block === id);
    if (key.startsWith('cb-'))   return alle('[data-addon="checkbox"]').find(e => e.dataset.block === id);
    if (key.startsWith('choice-')) {
      return alle('[data-addon="choice-btn"]').find(e => e.dataset.gid === id && (e.dataset.val || '') === wert)
        || alle('[data-addon="choice-select"]').filter(e => e.dataset.gid === id).flatMap(e => Array.from(e.options)).find(o => o.value === wert);
    }
    return alle('[data-addon="product-card"]').find(e => e.dataset.block === id && (e.dataset.val || '') === wert)
      || alle('[data-addon="product-radio"]').find(e => e.dataset.block === id && e.value === wert)
      || alle('[data-addon="product-select"]').filter(e => e.dataset.block === id).flatMap(e => Array.from(e.options)).find(o => o.value === wert);
  }

  /* Gewählte Add-ons eines Teppichs mit aktuellen Preisen aus der Seite */
  function addonsVon(t) {
    const liste = [];
    Object.entries(t.addons).forEach(([key, wert]) => {
      const basis = addonMap.get(key);
      const el = wert && basis ? addonElement(key, wert) : null;
      if (!el) return;
      const variantId = parseInt(el.dataset.variant) || 0;
      liste.push({
        key, fieldKey: basis.fieldKey, value: wert, variantId,
        surchargeCents: parseInt(el.dataset.surcharge ?? el.dataset.price) || 0,
        separateLineItem: key.startsWith('prod-') ? basis.separateLineItem : variantId > 0,
      });
    });
    return liste;
  }

  /* Listenpreis eines Teppichs mit allen Extras, ohne Rabatt */
  function teppichCents(t) {
    let cent = varianteVon(t)?.price || 0;
    if (t.personalize) {
      cent += PRICES.name1;
      if (t.twoNames) cent += PRICES.name2;
      if (t.symbol !== 'none') cent += PRICES.symbol || 0;
    }
    addonsVon(t).forEach(a => { cent += a.surchargeCents; });
    return cent;
  }

  const sichtbare = () => teppiche.slice(0, anzahl);
  const basisCents = () => state.variantPrice + PRICES.name1;

  /* Alle Zahlen für die Anzeige an einer Stelle */
  function rechne() {
    const an = aktionAktiv();
    const liste = sichtbare();
    const summe = liste.reduce((s, t) => s + teppichCents(t) * (t.menge || 1), 0);
    const n0 = korb.teppiche;
    if (NORMAL) return { an: false, liste, summe, n0, preis: summe, stufe: null };
    if (bearbeite) {
      const st = A.stufe(AKTION, n0, an);
      return { an, liste, summe, n0, preis: summe - (st ? st.cent * (liste[0].menge || 1) : 0), stufe: st };
    }
    return {
      an, liste, summe, n0,
      preis: A.aufpreis(AKTION, summe, liste.length, korb, an),
      stufe: A.stufe(AKTION, n0 + liste.length, an),
    };
  }

  /* Preis für den nächsten Teppich (mit Name, ohne Extras) */
  function naechsterPreis(z) {
    const da = { teppiche: z.n0 + z.liste.length, summe: korb.summe + z.summe, codeProzent: korb.codeProzent };
    return A.aufpreis(AKTION, basisCents(), 1, da, z.an);
  }

  /* ── Validation ───────────────────────────────────────────── */
  const TEXT_NAME_FEHLT = 'Bitte trag hier den Namen ein.';
  const TEXT_NAME_NORMAL = {
    'gw-name1-input': 'Bitte gib einen Namen ein — oder deaktiviere die Personalisierung.',
    'gw-name2-input': 'Bitte gib den zweiten Namen ein — oder deaktiviere die Option.',
  };
  const TEXT_BUCHSTABEN = 'Möglich sind nur lateinische und arabische Buchstaben.';

  function entferneFeldFehler(input) {
    input.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
    input.closest('.gw-form-field')?.querySelector('.gw-form-error')?.remove();
  }

  function zeigeFeldFehler(inputId, msg, springen) {
    const input = $(inputId);
    if (!input) { showCartError(msg); return; }
    entferneFeldFehler(input);
    input.classList.add('is-error');
    input.setAttribute('aria-invalid', 'true');
    const err = document.createElement('p');
    err.className = 'gw-form-error';
    err.setAttribute('role', 'alert');
    err.textContent = msg;
    (input.closest('.gw-form-input-wrap') || input).insertAdjacentElement('afterend', err);
    if (!springen) return;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const nameFehlt = t => t.personalize && (!t.name1.trim() || (t.twoNames && !t.name2.trim()));

  /* Erster Fehler eines Teppichs: { feld, text } oder null */
  function fehlerVon(t) {
    if (!lieferbar(t)) return { feld: '', text: 'Die Farbe ' + farbeVon(t) + ' ist gerade ausverkauft. Bitte wähle eine andere.' };
    if (t.personalize) {
      const namen = [['gw-name1-input', t.name1]].concat(t.twoNames ? [['gw-name2-input', t.name2]] : []);
      for (const [feld, wert] of namen) {
        if (!wert.trim()) return { feld, text: NORMAL ? TEXT_NAME_NORMAL[feld] : TEXT_NAME_FEHLT };
        if (!NORMAL && !A.nameErlaubt(wert.trim())) return { feld, text: TEXT_BUCHSTABEN };
      }
    }
    for (const input of alle('[data-addon="text"][data-required="true"]')) {
      if (!(t.addons['text-' + input.dataset.block] || '').trim()) return { feld: input.id, text: 'Bitte füll dieses Feld aus.' };
    }
    return null;
  }

  /* Prüft Teppiche der Reihe nach und springt zum ersten mit Fehler */
  function pruefe(indizes) {
    for (const i of indizes) {
      const fehler = fehlerVon(teppiche[i]);
      if (!fehler) continue;
      if (i !== aktiv) wechsle(i);
      if (fehler.feld) zeigeFeldFehler(fehler.feld, fehler.text, true);
      else showCartError(fehler.text);
      return false;
    }
    return true;
  }

  /* ── Inline-Fehler statt alert() ──────────────────────────── */
  let cartErrorTimer = null;
  function showCartError(msg) {
    const actions = document.querySelector('.gw-product__actions');
    if (!actions) { alert(msg); return; }
    let err = document.getElementById('gw-cart-error');
    if (!err) {
      err = document.createElement('p');
      err.id = 'gw-cart-error';
      err.className = 'gw-cart-error';
      err.setAttribute('role', 'alert');
      actions.insertAdjacentElement('afterend', err);
    }
    err.textContent = msg;
    clearTimeout(cartErrorTimer);
    cartErrorTimer = setTimeout(() => err.remove(), 6000);
  }

  /* ── Cart Bubble ──────────────────────────────────────────── */
  function updateCartBubble(count) {
    const link = document.getElementById('cart-icon-bubble');
    if (!link) return;
    let bubble = link.querySelector('.cart-count-bubble');
    if (count <= 0) {
      if (bubble) bubble.remove();
      return;
    }
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.className = 'cart-count-bubble';
      link.appendChild(bubble);
    }
    const n = count < 100 ? count : '';
    bubble.innerHTML = `<span aria-hidden="true">${n}</span><span class="visually-hidden">${count} im Warenkorb</span>`;
  }

  function neueRef() {
    return 'gw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /* Alle Warenkorb-Positionen eines Teppichs mit gemeinsamer _ref */
  function positionenVon(t) {
    const ref = neueRef();
    const menge = t.menge || 1;
    const name1 = t.name1.trim();
    const name2 = t.twoNames ? t.name2.trim() : '';
    const addons = addonsVon(t);

    const props = {};
    if (t.personalize && name1) {
      props['Name 1'] = name1;
      if (name2) props['Name 2'] = name2;
      props['Schriftfarbe'] = threadFuer(t.thread)?.dataset.label || t.thread;
      if (t.symbol !== 'none') {
        props['Symbol'] = SYM_LABELS[t.symbol] || t.symbol;
        props['Symbolposition'] = POS_LABELS[t.symbolPos] || t.symbolPos;
      }
    }
    addons.forEach(a => { if (a.fieldKey) props[a.fieldKey] = a.value; });
    props['_ref'] = ref;

    const items = [{ id: t.variantId, quantity: menge, properties: props }];
    const fuer = t.personalize ? [name1, name2].filter(Boolean).join(' & ') : '';
    const extra = (id, mehr) => {
      const p = Object.assign({ '_ref': ref, '_TeppichVariant': String(t.variantId) }, mehr);
      if (fuer) p['_Für'] = fuer;
      items.push({ id, quantity: menge, properties: p });
    };
    if (t.personalize && ADDON_VARIANTS.name1) {
      extra(ADDON_VARIANTS.name1, { '_Name': name1 });
      if (name2 && ADDON_VARIANTS.name2) extra(ADDON_VARIANTS.name2, { '_Name': name2 });
    }
    if (t.personalize && t.symbol !== 'none' && ADDON_VARIANTS.symbol) extra(ADDON_VARIANTS.symbol);
    addons.forEach(a => { if (a.separateLineItem && a.variantId) extra(a.variantId); });
    return items;
  }

  /* ── Cart API ─────────────────────────────────────────────── */
  function endLoading() {
    state.loading = false;
    setButtonLoading(false);
    resetButtonText();
  }

  /* Legt alle Teppiche gemeinsam in den Warenkorb, jeden mit eigener _ref */
  async function addToCart(openDrawer) {
    if (state.loading || !state.variantId) return false;
    if (!pruefe(teppiche.slice(0, anzahl).map((_, i) => i))) return false;
    state.loading = true;
    setButtonLoading(true);

    const items = sichtbare().flatMap(positionenVon);
    /* Funktioniert in beiden Cart-Modi: Drawer ODER Notification-Popup.
       Vorher wurde nur cart-drawer gesucht — im Notification-Modus (Standard
       dieses Themes) gab es deshalb auf Mobil keine Rückmeldung. */
    const cartUI = document.querySelector('cart-drawer') || document.querySelector('cart-notification');
    const wantRender = openDrawer !== false && cartUI && typeof cartUI.getSectionsToRender === 'function';
    const addPayload = { items };
    if (wantRender) {
      addPayload.sections = cartUI.getSectionsToRender().map(section => section.id);
      addPayload.sections_url = window.location.pathname;
    }

    try {
      const res = await fetch(CART_ADD_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(addPayload),
      });

      if (!res.ok) {
        const err = await res.json();
        showCartError(err.description || 'Fehler beim Hinzufügen. Bitte erneut versuchen.');
        endLoading();
        return false;
      }

      const parsedState = await res.json();
      if (wantRender && typeof cartUI.renderContents === 'function' && parsedState.sections) {
        /* Das Notification-Popup braucht den Key der Hauptzeile (Multi-Item-Add
           liefert keinen Top-Level-Key) — sonst bleibt die Produktvorschau leer. */
        if (cartUI.tagName === 'CART-NOTIFICATION' && !parsedState.key) {
          const firstItem = Array.isArray(parsedState.items) ? parsedState.items[0] : null;
          if (firstItem) parsedState.key = firstItem.key;
        }
        cartUI.renderContents(parsedState);

        /* renderContents ersetzt nur das innere HTML von #CartDrawer, lässt aber
           die is-empty-Klasse auf <cart-drawer> stehen. Dadurch bleibt das
           Items-Layout im Leer-Zustand hängen (CSS: cart-drawer.is-empty
           .drawer__inner { display:grid } + .drawer__header { display:none }) und
           der Warenkorb wirkt leer, bis man die Seite neu lädt. Nach dem
           Hinzufügen ist der Warenkorb nie leer → Klasse entfernen. */
        if (cartUI.tagName === 'CART-DRAWER') {
          cartUI.classList.remove('is-empty');
          cartUI.querySelector('cart-drawer-items')?.classList.remove('is-empty');
        }
      }

      if (!wantRender && window.GWCart) await window.GWCart.aktualisiere().catch(() => {});
      const cartRes = await fetch(CART_JS_URL).then(r => r.json());

      /* Update cart bubble — inject element if cart was empty before */
      const realCount = cartRes.items
        .filter(i => !(i.properties && i.properties['_TeppichVariant']))
        .reduce((sum, i) => sum + i.quantity, 0);
      updateCartBubble(realCount);

      /* Alles liegt im Warenkorb → Formular leeren, nur die Farbe bleibt */
      leereFormular();

      /* Erfolg auf BEIDEN Buttons (Haupt + Sticky-Mobil) anzeigen. Buttons bleiben
         währenddessen disabled (verhindert Doppel-Hinzufügen), danach sauber zurücksetzen. */
      const successBtns = [$('gw-atc-btn'), $('gw-sticky-atc-btn')].filter(Boolean);
      successBtns.forEach(b => { b.textContent = STRINGS.added; b.classList.add('is-success'); });
      setTimeout(() => {
        successBtns.forEach(b => b.classList.remove('is-success'));
        endLoading();
      }, 2000);
      return true;

    } catch (e) {
      console.error('Cart error:', e);
      showCartError('Netzwerkfehler. Bitte erneut versuchen.');
      endLoading();
      return false;
    }
  }

  /* ── Jetzt kaufen → Cart API + /checkout ─────────────────────── */
  async function buyNow() {
    if (state.loading || !state.variantId) return;
    if (!pruefe(teppiche.slice(0, anzahl).map((_, i) => i))) return;
    state.loading = true;
    const btn = $('gw-buy-now-btn');
    if (btn) { btn.disabled = true; btn.querySelector('svg')?.remove(); btn.textContent = 'Wird vorbereitet…'; }

    try {
      const res = await fetch(CART_ADD_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ items: sichtbare().flatMap(positionenVon) }),
      });
      if (!res.ok) {
        const err = await res.json();
        showCartError(err.description || 'Fehler beim Hinzufügen. Bitte erneut versuchen.');
        return;
      }
      vergissEntwurf();
      window.location.href = '/checkout';
    } catch (e) {
      console.error('Buy Now error:', e);
      showCartError('Netzwerkfehler. Bitte erneut versuchen.');
    } finally {
      state.loading = false;
      if (btn) { btn.disabled = false; btn.textContent = STRINGS.buyNow; }
    }
  }

  function setButtonLoading(loading) {
    const btns = [$('gw-atc-btn'), $('gw-sticky-atc-btn')];
    btns.forEach(btn => {
      if (!btn) return;
      btn.disabled = loading;
      if (loading) btn.textContent = bearbeite ? 'Wird gespeichert…' : 'Wird hinzugefügt…';
    });
  }

  /* Beschriftung der Kauf-Buttons je nach Schritt */
  function resetButtonText(z) {
    if (state.loading) return;
    z = z || rechne();
    const letzter = aktiv >= anzahl - 1;
    let lang, kurz;
    if (bearbeite)               lang = kurz = 'Änderungen speichern';
    else if (!state.available)   lang = kurz = STRINGS.soldOut;
    else if (!letzter)           lang = kurz = 'Weiter zu Teppich ' + (aktiv + 2);
    else { lang = STRINGS.atc + ' · ' + fmt(z.preis); kurz = STRINGS.atc; }
    [[$('gw-atc-btn'), lang], [$('gw-sticky-atc-btn'), kurz]].forEach(([btn, text]) => {
      if (!btn) return;
      btn.disabled = !state.available;
      btn.textContent = text;
    });
  }

  /* Großer Button: weiter, in den Warenkorb oder Änderungen speichern */
  function hauptaktion() {
    if (state.loading) return;
    if (bearbeite) { speichereAenderung(); return; }
    if (aktiv < anzahl - 1) {
      if (pruefe([aktiv])) wechsle(aktiv + 1, true);
      return;
    }
    addToCart();
  }

  /* ── Teppiche wechseln, hinzufügen, entfernen ─────────────── */
  function ladeInsFormular(t) {
    laedtForm = true;
    const swatch = swatchFuer(t.variantId) || swatchFuer(standard.variantId);
    if (swatch && Number(swatch.dataset.variantId) !== state.variantId) selectVariant(swatch);

    const persTog = $('gw-personalize-toggle');
    if (persTog) { persTog.checked = t.personalize; persTog.dispatchEvent(new Event('change')); }
    state.personalize = t.personalize;

    const twoTog = $('gw-twonames-toggle');
    if (twoTog) { twoTog.checked = t.twoNames; twoTog.dispatchEvent(new Event('change')); }
    [['gw-name1', 'name1'], ['gw-name2', 'name2']].forEach(([id, feld]) => {
      const input = $(id + '-input');
      state[feld] = t[feld];
      if (!input) return;
      input.value = t[feld];
      entferneFeldFehler(input);
      const zaehler = $(id + '-count');
      if (zaehler) zaehler.textContent = t[feld].length + '/' + nameMax(input);
    });

    threadFuer(t.thread)?.click();
    alle('[data-symbol]').find(b => b.dataset.symbol === t.symbol)?.click();
    alle('[data-sympos]').find(b => b.dataset.sympos === t.symbolPos)?.click();
    addonMap.forEach((_, key) => setzeAddon(key, t.addons[key] || ''));
    laedtForm = false;
  }

  function setzeAddon(key, wert) {
    if (key.startsWith('text-')) {
      const input = addonElement(key);
      if (input && input.value !== wert) { input.value = wert; input.dispatchEvent(new Event('input')); }
      return;
    }
    if (key.startsWith('cb-')) {
      const cb = addonElement(key);
      if (cb && cb.checked !== !!wert) { cb.checked = !!wert; cb.dispatchEvent(new Event('change')); }
      return;
    }
    let el = addonElement(key, wert);
    if (!el || el.disabled) el = addonElement(key, ''); // inzwischen ausverkauft → „Keine“
    if (!el) return;
    if (el.tagName === 'OPTION') {
      const sel = el.closest('select');
      if (sel.value !== el.value) { sel.value = el.value; sel.dispatchEvent(new Event('change')); }
    } else if (el.tagName === 'INPUT') {
      if (!el.checked) { el.checked = true; el.dispatchEvent(new Event('change')); }
    } else if (!el.classList.contains('is-active')) el.click();
  }

  function springeZumFormular() {
    const ziel = $('gw-teppich-nav-titel');
    if (!ziel || $('gw-teppich-nav').hidden) return;
    ziel.focus({ preventScroll: true });
    ziel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function wechsle(i, springen) {
    if (i !== aktiv) {
      teppiche[aktiv] = momentaufnahme();
      aktiv = i;
      ladeInsFormular(teppiche[i]);
    }
    offen = i;
    render();
    if (springen) springeZumFormular();
  }

  /* Weniger Teppiche: die Eingaben der abgewählten bleiben gemerkt und kommen
     zurück, wenn man die Anzahl wieder erhöht. */
  function setzeAnzahl(n) {
    n = Math.min(Math.max(1, n), A.MAX_TEPPICHE);
    teppiche[aktiv] = momentaufnahme();
    while (teppiche.length < n) teppiche.push(kopie(standard));
    anzahl = n;
    if (aktiv > n - 1) wechsle(n - 1);
    else render();
  }

  function nochEinTeppich() {
    if (anzahl >= A.MAX_TEPPICHE) return;
    setzeAnzahl(anzahl + 1);
    wechsle(anzahl - 1, true);
  }

  function entferneTeppich(i) {
    if (anzahl < 2) return;
    teppiche[aktiv] = momentaufnahme();
    teppiche.splice(i, 1);
    anzahl -= 1;
    aktiv = Math.min(i, anzahl - 1);
    offen = aktiv;
    ladeInsFormular(teppiche[aktiv]);
    render();
    if (anzahl > 1) springeZumFormular();
    else $('gw-name1-input')?.focus({ preventScroll: true });
  }

  function leereFormular() {
    const leer = kopie(standard);
    leer.variantId = state.variantId;
    teppiche = [leer];
    anzahl = 1; aktiv = 0; offen = 0;
    vergissEntwurf();
    ladeInsFormular(leer);
    render();
  }

  /* ── Entwurf: übersteht Neuladen und den Weg zum Warenkorb ── */
  const urlVariante = () => new URLSearchParams(window.location.search).get('variant') || '';

  function merkeEntwurf() {
    if (bearbeite || NORMAL) return;
    try {
      sessionStorage.setItem(ENTWURF_KEY, JSON.stringify({ teppiche, anzahl, aktiv, variante: urlVariante() }));
    } catch (e) { /* privater Modus: dann ohne Merken */ }
  }
  function vergissEntwurf() {
    try { sessionStorage.removeItem(ENTWURF_KEY); } catch (e) { /* egal */ }
  }
  function ladeEntwurf() {
    teppiche = [momentaufnahme()];
    anzahl = 1; aktiv = 0; offen = 0;
    if (NORMAL) return;
    let e = null;
    try { e = JSON.parse(sessionStorage.getItem(ENTWURF_KEY)); } catch (err) { /* egal */ }
    if (!e || !Array.isArray(e.teppiche) || !e.teppiche.length) return;
    teppiche = e.teppiche.map(t => Object.assign(kopie(standard), t));
    teppiche.forEach(t => { if (!varianteVon(t)) t.variantId = standard.variantId; });
    anzahl = Math.min(Math.max(1, e.anzahl || 1), teppiche.length, A.MAX_TEPPICHE);
    aktiv = Math.min(Math.max(0, e.aktiv || 0), anzahl - 1);
    offen = aktiv;
    /* Neuer Link mit Farbe (z. B. aus der Kollektion) gewinnt gegen den Entwurf */
    if (urlVariante() && urlVariante() !== e.variante && VARIANTS.some(v => String(v.id) === urlVariante())) {
      teppiche[aktiv].variantId = Number(urlVariante());
    }
    ladeInsFormular(teppiche[aktiv]);
  }

  /* ── Anzeige ──────────────────────────────────────────────── */
  function updatePrice() { render(); }

  function setze(el, text) { if (el && el.textContent !== text) el.textContent = text; }
  function zeige(el, sichtbar) { if (el) el.hidden = !sichtbar; }

  function render() {
    if (laedtForm || !standard) return;
    teppiche[aktiv] = momentaufnahme();
    merkeEntwurf();
    const z = rechne();
    renderPreis(z);
    renderAuswahl(z);
    renderNavigation(z);
    updateOrderSummary(z);
    renderNamenCheck(z);
    renderAktionen(z);
    resetButtonText(z);
  }

  function renderPreis(z) {
    const weiterer = !NORMAL && !bearbeite && z.n0 > 0;
    setze($('gw-price'), fmt(z.preis));
    const alt = $('gw-price-original');
    if (alt) {
      const vergleich = z.liste.length === 1 ? parseInt(swatchFuer(state.variantId)?.dataset.variantCompare) || 0 : 0;
      if (z.preis < z.summe) { alt.textContent = fmt(z.summe); alt.hidden = false; }
      else if (vergleich > state.variantPrice) { alt.textContent = fmt(vergleich + z.summe - state.variantPrice); alt.hidden = false; }
      else alt.hidden = true;
    }
    const fuer = $('gw-price-fuer');
    if (fuer) {
      fuer.textContent = z.liste.length > 1 ? 'für ' + teppichWort(z.liste.length) : 'für deinen ' + (z.n0 + 1) + '. Teppich';
      fuer.hidden = !!bearbeite || !(z.liste.length > 1 || weiterer);
    }
    const titel = $('gw-sticky-title');
    if (titel) {
      titel.textContent = bearbeite ? 'Teppich bearbeiten'
        : NORMAL ? titel.dataset.produkt
        : weiterer && z.liste.length === 1 ? 'Dein ' + (z.n0 + 1) + '. Teppich'
        : teppichWort(z.liste.length) + (z.stufe ? ', −' + z.stufe.prozent + ' %' : '');
    }
    setze($('gw-sticky-price'), fmt(z.preis));
  }

  function renderAuswahl(z) {
    const box = $('gw-auswahl');
    const satz = $('gw-auswahl-satz');
    if (!box) return;
    if (NORMAL) { [box, satz, $('gw-weiterer')].forEach(el => zeige(el, false)); return; }
    const weiterer = !bearbeite && z.n0 > 0;
    const n = z.liste.length;
    zeige(box, !bearbeite && !weiterer);
    zeige($('gw-weiterer'), weiterer);
    const basis = basisCents();

    /* Zeilen: 1, Stufe 1, Stufe 2 – die passende Zeile zeigt die echte Anzahl */
    const grenzen = [1].concat(STUFEN.map(s => s.menge));
    const gewaehlt = grenzen.reduce((idx, g, i) => (n >= g ? i : idx), 0);
    setze(box.querySelector('[data-auswahl-titel]'), (z.an ? 'Ramadan-Aktion: ' : '') + 'Wie viele möchtest du?');
    zeige(box.querySelector('[data-auswahl-ende]'), z.an);
    box.querySelectorAll('[data-auswahl-zeile]').forEach((zeile, i) => {
      const menge = i === gewaehlt ? n : grenzen[i];
      const preis = A.aufpreis(AKTION, basis * menge, menge, null, z.an);
      const versand = A.versand(AKTION, preis);
      const versandText = versand ? '+ ' + fmt(versand) + ' Versand' : 'Versand gratis';
      zeile.classList.toggle('is-active', i === gewaehlt);
      const radio = zeile.querySelector('input');
      radio.value = menge;
      radio.checked = i === gewaehlt;
      setze(zeile.querySelector('[data-zeile-name]'), teppichWort(menge));
      setze(zeile.querySelector('[data-zeile-info]'), menge === 1 ? versandText : fmt(Math.round(preis / menge)) + ' pro Teppich, ' + versandText);
      setze(zeile.querySelector('[data-zeile-preis]'), fmt(preis));
      const alt = zeile.querySelector('[data-zeile-alt]');
      setze(alt.querySelector('s'), fmt(basis * menge));
      zeige(alt, preis < basis * menge);
      zeige(zeile.querySelector('[data-zeile-prozent]'), z.an);
      const schild = zeile.querySelector('[data-zeile-schild]');
      if (!z.an) { schild.hidden = true; zeile.classList.remove('is-empfohlen'); }
    });

    const naechster = naechsterPreis(z);
    const eigene = 'Jeder bekommt seinen eigenen Namen.';
    let text = '';
    if (weiterer) {
      const kopf = $('gw-weiterer');
      setze(kopf.querySelector('[data-weiterer-titel]'), n === 1 ? 'Dein ' + (z.n0 + 1) + '. Teppich' : 'Deine Teppiche ' + (z.n0 + 1) + ' bis ' + (z.n0 + n));
      setze(kopf.querySelector('[data-weiterer-preis]'), fmt(z.preis));
      const alt = kopf.querySelector('[data-weiterer-alt]');
      setze(alt, fmt(z.summe));
      zeige(alt, z.preis < z.summe);
      text = z.stufe ? 'Mit ' + teppichWort(z.n0 + n) + 'n bekommst du −' + z.stufe.prozent + ' % auf jeden.' : 'Jeder Teppich bekommt seinen eigenen Namen.';
    } else if (z.an) {
      const letzteStufe = STUFEN.length ? STUFEN[STUFEN.length - 1].menge : 1;
      if (z.preis < z.summe) {
        text = 'Du sparst ' + fmt(z.summe - z.preis) + '. ' + (n < letzteStufe
          ? 'Der ' + (n + 1) + '. Teppich kostet dich nur ' + fmt(naechster) + '.'
          : 'Jeder weitere Teppich kostet ' + fmt(naechster) + '.');
      } else if (naechster < basis) {
        text = 'Der ' + (n + 1) + '. Teppich kostet dich nur ' + fmt(naechster) + ' statt ' + fmt(basis) + '. ' + eigene;
      } else text = eigene;
    } else {
      text = A.versand(AKTION, basis) && !A.versand(AKTION, basis * 2) && n === 1 ? 'Ab 2 Teppichen ist der Versand gratis. ' + eigene : eigene;
    }
    setze(satz, text);
    zeige(satz, !bearbeite);
  }

  function renderNavigation(z) {
    const nav = $('gw-teppich-nav');
    if (!nav) return;
    setze($('gw-qty-val'), String(z.liste[0].menge || 1));
    const n = z.liste.length;
    zeige(nav, !bearbeite && n > 1);
    if (nav.hidden) return;
    setze($('gw-teppich-nav-titel'), 'Teppich ' + (aktiv + 1) + ' von ' + n);
    setze($('gw-teppich-entfernen'), 'Teppich ' + (aktiv + 1) + ' entfernen');
    zeige($('gw-teppich-plus'), n < A.MAX_TEPPICHE);
    const tabs = $('gw-teppich-tabs');
    while (tabs.children.length > n) tabs.lastElementChild.remove();
    while (tabs.children.length < n) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-teppich-nav__tab';
      tabs.appendChild(btn);
    }
    z.liste.forEach((t, i) => {
      const btn = tabs.children[i];
      const name = t.personalize ? t.name1.trim() : '';
      btn.replaceChildren();
      if (name) btn.textContent = name;
      else {
        const wort = document.createElement('span');
        wort.className = 'gw-nur-desktop-inline';
        wort.textContent = 'Teppich ';
        btn.append(wort, String(i + 1));
      }
      btn.setAttribute('aria-label', 'Teppich ' + (i + 1) + (name ? ': ' + name : ''));
      btn.setAttribute('aria-pressed', i === aktiv ? 'true' : 'false');
      btn.classList.toggle('is-active', i === aktiv);
    });
  }

  const namenVon = t => (t.personalize ? [t.name1.trim(), t.twoNames ? t.name2.trim() : ''].filter(Boolean) : []);

  function renderNamenCheck(z) {
    const el = $('gw-namen-check');
    if (!el) return;
    const namen = z.liste.flatMap(namenVon);
    const fertig = namen.length > 0 && aktiv === anzahl - 1 && z.liste.every(t => !nameFehlt(t) && namenVon(t).every(A.nameErlaubt));
    zeige(el, fertig && !NORMAL);
    if (!fertig || NORMAL) return;
    const stark = document.createElement('strong');
    stark.textContent = namen.join(', ');
    el.replaceChildren((namen.length === 1 ? 'Stimmt der Name?' : 'Stimmen die Namen?') + ' Wir sticken genau so: ', stark);
  }

  function renderAktionen(z) {
    const letzter = aktiv >= anzahl - 1;
    const weiterer = !bearbeite && z.n0 > 0;
    const dazu = $('gw-reset-btn');
    if (dazu && NORMAL) dazu.hidden = !!bearbeite;
    else if (dazu) {
      dazu.hidden = !!bearbeite || weiterer || !letzter || anzahl >= A.MAX_TEPPICHE;
      setze($('gw-reset-text'), (z.liste.length + 1) + '. Teppich für ' + fmt(naechsterPreis(z)) + ' dazu');
    }
    zeige($('gw-buy-now-btn'), !bearbeite);
    zeige($('gw-abbrechen-btn'), !!bearbeite);
    const note = $('gw-atc-note');
    if (note) {
      const korbPreis = korb.summe - A.gesamtRabatt(AKTION, korb.teppiche, korb.summe, z.an, korb.codeProzent);
      setze(note, !NORMAL && !A.versand(AKTION, korbPreis + z.preis) ? 'Gratis Versand' : note.dataset.standard);
      note.hidden = !!bearbeite;
    }
  }

  /* ── Gallery (Swipe-Carousel) ─────────────────────────────── */
  /* Aktualisiert das erste Slide-Bild (= gewählte Farbe) und scrollt nach vorn */
  function setVariantImage(src) {
    const img = $('gw-gallery-variant-img');
    if (img && src) {
      if (/[?&]width=\d+/.test(src)) {
        const widths = [400, 600, 800, 1200, 1600];
        img.srcset = widths
          .map(w => src.replace(/([?&])width=\d+/, '$1width=' + w) + ' ' + w + 'w')
          .join(', ');
      } else {
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
      }
      img.src = src;
    }
    const vp = $('gw-gallery-viewport');
    if (vp) vp.scrollTo({ left: 0, behavior: 'smooth' });
  }

  function initGallery() {
    const viewport = $('gw-gallery-viewport');
    const dotsWrap = $('gw-gallery-dots');
    const prev = $('gw-gallery-prev');
    const next = $('gw-gallery-next');
    if (!viewport) return;
    const slides = Array.from(viewport.children);
    const single = slides.length <= 1;
    if (single) {
      if (dotsWrap) dotsWrap.style.display = 'none';
      [prev, next].forEach(b => { if (b) b.style.display = 'none'; });
    }

    if (dotsWrap && !single) {
      dotsWrap.replaceChildren();
      slides.forEach((_, i) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = 'gw-gallery__dot' + (i === 0 ? ' is-active' : '');
        dot.setAttribute('aria-label', 'Bild ' + (i + 1));
        dot.addEventListener('click', () => {
          viewport.scrollTo({ left: i * viewport.clientWidth, behavior: 'smooth' });
        });
        dotsWrap.appendChild(dot);
      });
    }

    function updateControls() {
      const idx = Math.round(viewport.scrollLeft / viewport.clientWidth);
      const max = viewport.scrollWidth - viewport.clientWidth - 1;
      dotsWrap?.querySelectorAll('.gw-gallery__dot').forEach((d, i) => d.classList.toggle('is-active', i === idx));
      if (prev) prev.disabled = viewport.scrollLeft <= 1;
      if (next) next.disabled = viewport.scrollLeft >= max;
    }

    prev?.addEventListener('click', () => viewport.scrollBy({ left: -viewport.clientWidth, behavior: 'smooth' }));
    next?.addEventListener('click', () => viewport.scrollBy({ left: viewport.clientWidth, behavior: 'smooth' }));

    /* Punkte + Pfeile beim Wischen/Scrollen mitführen */
    viewport.addEventListener('scroll', updateControls, { passive: true });
    if (!single) updateControls();
  }

  /* ── Variant switching ────────────────────────────────────── */
  function selectVariant(btn) {
    const id    = parseInt(btn.dataset.variantId);
    const price = parseInt(btn.dataset.variantPrice);
    const name  = btn.dataset.colorName;
    const img   = btn.dataset.variantImg;

    state.variantId    = id;
    state.variantPrice = price;
    state.available    = btn.dataset.variantAvailable === 'true';

    /* Ausverkauft-Zustand: Seite ausgrauen (Bild, Badge, Optionen) */
    const page = document.getElementById('gw-product-page');
    if (page) page.classList.toggle('is-soldout', !state.available);
    const soldBadge = $('gw-soldout-badge');
    if (soldBadge) soldBadge.textContent = state.available ? '' : STRINGS.soldOut;

    /* Update form input */
    const input = $('gw-variant-id');
    if (input) input.value = id;

    /* Update color name label */
    const label = $('gw-color-label');
    if (label) label.textContent = name;

    /* Update gallery — erstes Slide zeigt die gewählte Farbe */
    if (img) { setVariantImage(img); }

    /* Update active swatch */
    document.querySelectorAll('.gw-color-swatch[data-variant-id]').forEach(b => {
      const active = parseInt(b.dataset.variantId) === id;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    /* Update urgency indicator */
    updateUrgencyFromVariant(btn);

    updatePrice();
  }

  function updateUrgencyFromVariant(btn) {
    const urgency = $('gw-urgency');
    const textEl  = $('gw-urgency-text');
    if (!urgency || !textEl) return;
    const inv       = parseInt(btn.dataset.variantInventory) || 0;
    const available = btn.dataset.variantAvailable === 'true';
    const threshold = parseInt(urgency.dataset.threshold) || 10;
    if (!available) {
      textEl.textContent = STRINGS.soldOut;
      urgency.hidden = false;
    } else if (inv > 0 && inv <= threshold) {
      textEl.textContent = STRINGS.urgency.replace('[Anzahl]', inv);
      urgency.hidden = false;
    } else {
      urgency.hidden = true;
    }
  }

  /* ── Sticky CTA ───────────────────────────────────────────── */
  function initStickyAtc() {
    const stickyBar = $('gw-sticky-atc');
    const atcSection = document.querySelector('.gw-product__actions');
    if (!stickyBar || !atcSection) return;

    const observer = new IntersectionObserver(entries => {
      stickyBar.hidden = entries[0].isIntersecting;
    }, { threshold: 0.1 });
    observer.observe(atcSection);

    const stickyBtn = $('gw-sticky-atc-btn');
    if (stickyBtn) stickyBtn.addEventListener('click', hauptaktion);
  }

  /* ── Deine Bestellung ─────────────────────────────────────── */
  function updateOrderSummary(z) {
    const summary = $('gw-order-summary');
    const list    = $('gw-order-summary-list');
    const mehrere = $('gw-order-summary-teppiche');
    if (!summary || !list || !mehrere) return;

    const viele = z.liste.length > 1;
    zeige(list, !viele);
    zeige(mehrere, viele);
    setze($('gw-order-summary-anzahl'), viele ? teppichWort(z.liste.length) : '');
    if (viele) { summary.hidden = false; renderBestellung(z, mehrere); return; }

    const lines = [];
    const colorLabel = farbeVon(z.liste[0]);
    if (colorLabel) lines.push('Farbe: ' + colorLabel);
    if (state.personalize && state.name1) {
      lines.push('Name 1: ' + state.name1);
      if (state.twoNames && state.name2) lines.push('Name 2: ' + state.name2);
      lines.push('Schrift: ' + state.threadLabel);
      if (state.symbol !== 'none') {
        lines.push('Symbol: ' + (SYM_LABELS[state.symbol] || state.symbol) + ' ' + (SYM_ICONS[state.symbol] ? SYM_ICONS[state.symbol] + VS_TEXT : ''));
        lines.push('Position: ' + (POS_LABELS[state.symbolPos] || state.symbolPos));
      }
    }
    addonMap.forEach(a => { if (a.fieldKey && a.value) lines.push(a.fieldKey + ': ' + a.value); });

    summary.hidden = lines.length === 0;
    list.replaceChildren();
    lines.forEach(line => {
      const li = document.createElement('li');
      li.textContent = line;
      list.appendChild(li);
    });
  }

  function neu(tag, klasse, text) {
    const el = document.createElement(tag);
    if (klasse) el.className = klasse;
    if (text != null) el.textContent = text;
    return el;
  }

  function betragsZeile(links, rechts, klasse) {
    const zeile = neu('p', 'gw-bestellung__zeile' + (klasse ? ' ' + klasse : ''));
    zeile.append(neu('span', '', links), neu('span', '', rechts || ''));
    return zeile;
  }

  /* Ab 2 Teppichen: eine aufklappbare Zeile je Teppich, höchstens eine offen */
  function renderBestellung(z, ziel) {
    const fokus = ziel.contains(document.activeElement) ? document.activeElement.id : '';
    ziel.replaceChildren();
    z.liste.forEach((t, i) => {
      const auf = i === offen;
      const namen = namenVon(t);
      const block = neu('div', 'gw-bestellung__teppich');
      const kopf = neu('button', 'gw-bestellung__kopf');
      kopf.type = 'button';
      kopf.id = 'gw-bestellung-kopf-' + i;
      kopf.setAttribute('aria-expanded', auf ? 'true' : 'false');
      kopf.setAttribute('aria-controls', 'gw-bestellung-details-' + i);
      const bild = swatchFuer(t.variantId)?.querySelector('img');
      if (bild) {
        const mini = neu('img', 'gw-bestellung__farbe');
        mini.src = bild.currentSrc || bild.src;
        mini.alt = farbeVon(t);
        mini.width = 20; mini.height = 20;
        kopf.append(mini);
      }
      const titel = neu('span', 'gw-bestellung__titel');
      titel.append(neu('strong', '', 'Teppich ' + (i + 1)));
      if (nameFehlt(t)) titel.append(' ', neu('span', 'gw-bestellung__fehlt', 'Name fehlt noch'));
      else titel.append(' · ' + (namen.join(' & ') || 'ohne Namen'));
      kopf.append(titel, neu('span', 'gw-bestellung__preis', fmt(teppichCents(t))), neu('span', 'gw-bestellung__pfeil'));
      kopf.addEventListener('click', () => { offen = auf ? -1 : i; render(); });
      block.append(kopf);

      const details = neu('div', 'gw-bestellung__details');
      details.id = 'gw-bestellung-details-' + i;
      details.hidden = !auf;
      details.append(betragsZeile('Farbe: ' + farbeVon(t), fmt(varianteVon(t)?.price || 0)));
      if (t.personalize) {
        if (t.name1.trim()) details.append(betragsZeile('Name: ' + t.name1.trim(), fmt(PRICES.name1)));
        if (t.twoNames && t.name2.trim()) details.append(betragsZeile('2. Name: ' + t.name2.trim(), fmt(PRICES.name2)));
        details.append(betragsZeile('Schriftfarbe: ' + (threadFuer(t.thread)?.dataset.label || t.thread)));
        if (t.symbol !== 'none') {
          details.append(betragsZeile('Symbol: ' + (SYM_LABELS[t.symbol] || t.symbol) + ', ' + (POS_LABELS[t.symbolPos] || t.symbolPos), fmt(PRICES.symbol)));
        }
      }
      addonsVon(t).forEach(a => {
        const label = FELD_LABELS[a.fieldKey] || a.fieldKey;
        details.append(betragsZeile(a.value === 'Ja' ? label : label + ': ' + a.value, a.surchargeCents ? fmt(a.surchargeCents) : ''));
      });
      const knopf = neu('button', 'gw-textlink', 'Bearbeiten');
      knopf.type = 'button';
      knopf.setAttribute('aria-label', 'Teppich ' + (i + 1) + ' bearbeiten');
      knopf.addEventListener('click', () => wechsle(i, true));
      details.append(knopf);
      block.append(details);
      ziel.append(block);
    });

    const korbPreis = korb.summe - A.gesamtRabatt(AKTION, korb.teppiche, korb.summe, z.an, korb.codeProzent);
    const versand = A.versand(AKTION, korbPreis + z.preis);
    const summen = neu('div', 'gw-bestellung__summen');
    if (z.preis < z.summe) {
      summen.append(betragsZeile(z.stufe ? 'Ramadan-Rabatt ' + z.stufe.prozent + ' %' : 'Rabatt', '−' + fmt(z.summe - z.preis), 'is-rabatt'));
    }
    summen.append(betragsZeile('Versand', versand ? fmt(versand) : 'gratis'));
    summen.append(betragsZeile('Gesamt', fmt(z.preis + versand), 'is-gesamt'));
    ziel.append(summen);
    if (fokus) document.getElementById(fokus)?.focus({ preventScroll: true });
  }

  /* ── Warenkorb-Stand (für „Dein 2. Teppich“) ──────────────── */
  function leseKorb() {
    const el = document.querySelector('[data-gw-korb]');
    try { korb = Object.assign({ teppiche: 0, summe: 0, codeProzent: 0 }, JSON.parse(el.textContent)); }
    catch (e) { korb = { teppiche: 0, summe: 0, codeProzent: 0 }; }
  }

  function beobachteKorb() {
    const drawer = document.querySelector('cart-drawer');
    if (!drawer || drawer.gwBeobachtet) return;
    drawer.gwBeobachtet = true;
    let alt = JSON.stringify(korb);
    new MutationObserver(() => {
      leseKorb();
      if (JSON.stringify(korb) === alt) return;
      alt = JSON.stringify(korb);
      render();
    }).observe(drawer, { childList: true, subtree: true });
  }

  /* ── Teppich aus dem Warenkorb bearbeiten (?bearbeiten=<_ref>) ── */
  function entferneUrlParameter(...namen) {
    const url = new URL(window.location.href);
    namen.forEach(n => url.searchParams.delete(n));
    window.history.replaceState(window.history.state, '', url);
  }

  function ausWarenkorb(gruppe) {
    const p = gruppe.parent.properties;
    const t = kopie(standard);
    t.menge = gruppe.parent.quantity;
    t.variantId = gruppe.parent.variant_id;
    t.personalize = !!p['Name 1'];
    t.name1 = p['Name 1'] || '';
    t.name2 = p['Name 2'] || '';
    t.twoNames = !!p['Name 2'];
    t.thread = alle('[data-thread]').find(b => b.dataset.label === p.Schriftfarbe)?.dataset.thread || t.thread;
    t.symbol = Object.keys(SYM_LABELS).find(id => SYM_LABELS[id] === p.Symbol) || 'none';
    t.symbolPos = Object.keys(POS_LABELS).find(id => POS_LABELS[id] === p.Symbolposition) || 'left';
    addonMap.forEach((a, key) => { t.addons[key] = p[a.fieldKey] || ''; });
    return t;
  }

  async function starteBearbeiten(ref) {
    const formular = $('gw-product-form');
    formular?.setAttribute('aria-busy', 'true');
    try {
      const daten = await window.GWCart.daten();
      const gruppe = window.GWCart.gruppe(daten, ref);
      if (!gruppe) { entferneUrlParameter('bearbeiten'); return; }
      bearbeite = { ref };
      const t = ausWarenkorb(gruppe);
      teppiche = [t];
      anzahl = 1; aktiv = 0; offen = 0;
      ladeInsFormular(t);
      const wer = namenVon(t).join(' & ');
      const hinweis = $('gw-bearbeiten-hinweis');
      if (hinweis) {
        hinweis.replaceChildren(wer ? 'Du bearbeitest den Teppich für ' : 'Du bearbeitest deinen Teppich in ', neu('strong', '', wer || farbeVon(t)));
        hinweis.hidden = false;
      }
      render();
      const ziel = t.personalize ? $('gw-name1-input') : $('gw-personalize-toggle');
      ziel?.focus({ preventScroll: true });
      ziel?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) {
      console.error('Bearbeiten:', e);
      entferneUrlParameter('bearbeiten');
      showCartError('Der Teppich konnte nicht geladen werden. Bitte öffne den Warenkorb und versuch es noch einmal.');
    } finally {
      formular?.removeAttribute('aria-busy');
    }
  }

  function zurueckZumWarenkorb() {
    let von = '';
    try { von = sessionStorage.getItem('gw-bearbeiten-von') || ''; sessionStorage.removeItem('gw-bearbeiten-von'); } catch (e) { /* egal */ }
    const drawer = document.querySelector('cart-drawer');
    if (von === 'seite' || !drawer) { window.location.href = ROUTES.cart_url || '/cart'; return; }
    bearbeite = null;
    zeige($('gw-bearbeiten-hinweis'), false);
    entferneUrlParameter('bearbeiten');
    leseKorb();
    teppiche = []; aktiv = 0;
    ladeInsFormular(standard);
    ladeEntwurf();
    render();
    drawer.open();
  }

  async function speichereAenderung() {
    if (state.loading || !pruefe([0])) return;
    state.loading = true;
    setButtonLoading(true);
    const abbrechen = $('gw-abbrechen-btn');
    if (abbrechen) abbrechen.disabled = true;
    try {
      /* Erst den geänderten Teppich hinzufügen, dann den alten entfernen */
      await window.GWCart.ersetze(bearbeite.ref, positionenVon(momentaufnahme()));
      await window.GWCart.aktualisiere().catch(() => {});
      state.loading = false;
      setButtonLoading(false);
      zurueckZumWarenkorb();
    } catch (e) {
      console.error('Änderung speichern:', e);
      state.loading = false;
      setButtonLoading(false);
      resetButtonText();
      showCartError(e.kundentext || 'Die Änderung konnte nicht gespeichert werden. Dein Teppich liegt unverändert im Warenkorb. Bitte versuch es noch einmal.');
    } finally {
      if (abbrechen) abbrechen.disabled = false;
    }
  }

  /* ── Init ─────────────────────────────────────────────────── */
  /* ── Dynamic Addon Initialization ────────────────────────── */
  function initAddons() {
    /* opt_text */
    document.querySelectorAll('[data-addon="text"]').forEach(input => {
      const key = 'text-' + input.dataset.block;
      const base = parseInt(input.dataset.surcharge) || 0;
      const vid = parseInt(input.dataset.variant) || 0;
      addonMap.set(key, { fieldKey: input.dataset.fkey, value: '', surchargeCents: 0, variantId: vid, separateLineItem: vid > 0 });
      input.addEventListener('input', () => {
        if (input.maxLength > 0) input.value = input.value.slice(0, input.maxLength);
        const a = addonMap.get(key);
        a.value = input.value;
        a.surchargeCents = input.value.length > 0 ? base : 0;
        const counter = document.querySelector('[data-counter="' + input.dataset.block + '"]');
        if (counter) counter.textContent = input.value.length + '/' + (input.maxLength > 0 ? input.maxLength : '∞' + VS_TEXT);
        updatePrice();
      });
    });

    /* opt_checkbox */
    document.querySelectorAll('[data-addon="checkbox"]').forEach(cb => {
      const key = 'cb-' + cb.dataset.block;
      const surcharge = parseInt(cb.dataset.surcharge) || 0;
      const vid = parseInt(cb.dataset.variant) || 0;
      addonMap.set(key, { fieldKey: cb.dataset.fkey, value: cb.checked ? 'Ja' : '', surchargeCents: cb.checked ? surcharge : 0, variantId: vid, separateLineItem: vid > 0 });
      cb.addEventListener('change', () => {
        const a = addonMap.get(key);
        a.value = cb.checked ? 'Ja' : '';
        a.surchargeCents = cb.checked ? surcharge : 0;
        updatePrice();
      });
    });

    /* opt_choice → dropdown */
    document.querySelectorAll('[data-addon="choice-select"]').forEach(sel => {
      const gid = sel.dataset.gid;
      const key = 'choice-' + gid;
      const fkey = sel.closest('[data-addon="choice-group"]')?.dataset.fkey || gid;
      const update = () => {
        const opt = sel.options[sel.selectedIndex];
        addonMap.set(key, { fieldKey: fkey, value: opt?.value || '', surchargeCents: parseInt(opt?.dataset.surcharge) || 0, variantId: parseInt(opt?.dataset.variant) || 0, separateLineItem: parseInt(opt?.dataset.variant) > 0 });
        updatePrice();
      };
      update(); sel.addEventListener('change', update);
    });

    /* opt_choice → buttons / swatches / images */
    document.querySelectorAll('[data-addon="choice-btn"]').forEach(btn => {
      const gid = btn.dataset.gid;
      const key = 'choice-' + gid;
      const fkey = btn.closest('[data-addon="choice-group"]')?.dataset.fkey || gid;
      if (btn.classList.contains('is-active')) {
        addonMap.set(key, { fieldKey: fkey, value: btn.dataset.val || '', surchargeCents: parseInt(btn.dataset.surcharge) || 0, variantId: parseInt(btn.dataset.variant) || 0, separateLineItem: parseInt(btn.dataset.variant) > 0 });
      }
      btn.addEventListener('click', () => {
        btn.closest('[data-addon="choice-group"]')?.querySelectorAll('[data-addon="choice-btn"]').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        addonMap.set(key, { fieldKey: fkey, value: btn.dataset.val || '', surchargeCents: parseInt(btn.dataset.surcharge) || 0, variantId: parseInt(btn.dataset.variant) > 0 ? parseInt(btn.dataset.variant) : 0, separateLineItem: parseInt(btn.dataset.variant) > 0 });
        updatePrice();
      });
    });

    /* opt_product → image_grid cards */
    document.querySelectorAll('[data-addon="product-card"]').forEach(btn => {
      const blockId = btn.dataset.block;
      const key = 'prod-' + blockId;
      const sep = btn.dataset.separate === 'true';
      if (btn.classList.contains('is-active')) {
        addonMap.set(key, { fieldKey: btn.dataset.fkey, value: btn.dataset.val || '', surchargeCents: parseInt(btn.dataset.price) || 0, variantId: parseInt(btn.dataset.variant) || 0, separateLineItem: sep });
      }
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-addon="product-card"][data-block="' + blockId + '"]').forEach(b => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        addonMap.set(key, { fieldKey: btn.dataset.fkey, value: btn.dataset.val || '', surchargeCents: parseInt(btn.dataset.price) || 0, variantId: parseInt(btn.dataset.variant) || 0, separateLineItem: sep });
        updatePrice();
      });
    });

    /* opt_product → dropdown */
    document.querySelectorAll('[data-addon="product-select"]').forEach(sel => {
      const key = 'prod-' + sel.dataset.block;
      const sep = sel.dataset.separate === 'true';
      const update = () => {
        let opt = sel.options[sel.selectedIndex];
        /* Ausverkaufte (disabled) Option nie übernehmen — auf erste verfügbare ausweichen */
        if (opt?.disabled) {
          opt = Array.from(sel.options).find(o => !o.disabled) || null;
          if (opt) sel.value = opt.value;
        }
        addonMap.set(key, { fieldKey: sel.dataset.fkey, value: opt?.value || '', surchargeCents: parseInt(opt?.dataset.price) || 0, variantId: parseInt(opt?.dataset.variant) || 0, separateLineItem: sep });
        updatePrice();
      };
      update(); sel.addEventListener('change', update);
    });

    /* opt_product → radio list */
    document.querySelectorAll('[data-addon="product-radio"]').forEach(radio => {
      const key = 'prod-' + radio.dataset.block;
      const sep = radio.dataset.separate === 'true';
      if (radio.checked) addonMap.set(key, { fieldKey: radio.dataset.fkey, value: radio.value || '', surchargeCents: parseInt(radio.dataset.price) || 0, variantId: parseInt(radio.dataset.variant) || 0, separateLineItem: sep });
      radio.addEventListener('change', () => {
        addonMap.set(key, { fieldKey: radio.dataset.fkey, value: radio.value || '', surchargeCents: parseInt(radio.dataset.price) || 0, variantId: parseInt(radio.dataset.variant) || 0, separateLineItem: sep });
        updatePrice();
      });
    });
  }

  function init() {

    /* Info-Tooltips (?) — Tap öffnet/schließt, Tap außerhalb schließt */
    document.addEventListener('click', e => {
      const btn = e.target.closest('.gw-info-tip__btn');
      document.querySelectorAll('.gw-info-tip.is-open').forEach(tip => {
        if (!btn || tip !== btn.parentElement) {
          tip.classList.remove('is-open');
          tip.querySelector('.gw-info-tip__btn')?.setAttribute('aria-expanded', 'false');
        }
      });
      if (btn) {
        e.preventDefault();
        const tip = btn.parentElement;
        const open = tip.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
    });

    /* ATC button → Cart API */
    const atcBtn = $('gw-atc-btn');
    if (atcBtn) atcBtn.addEventListener('click', hauptaktion);

    /* Buy Now → Cart API + /checkout */
    const buyNowBtn = $('gw-buy-now-btn');
    if (buyNowBtn) buyNowBtn.addEventListener('click', buyNow);

    /* Anzahl, Plus, Entfernen, Tabs */
    $('gw-auswahl')?.addEventListener('change', e => {
      if (e.target.name === 'gw-anzahl') setzeAnzahl(parseInt(e.target.value) || 1);
    });
    $('gw-teppich-plus')?.addEventListener('click', nochEinTeppich);
    $('gw-reset-btn')?.addEventListener('click', async () => {
      if (!NORMAL) { if (!state.loading && pruefe([aktiv])) nochEinTeppich(); return; }
      /* Normale Seite: Teppich in den Warenkorb, Formular leeren, zurück zum Namensfeld */
      if (!await addToCart(false)) return;
      const feld = $('gw-name1-input');
      feld?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      feld?.focus({ preventScroll: true });
    });
    /* Menge (nur auf der normalen Seite sichtbar) */
    const aendereMenge = d => { if (state.loading) return; teppiche[aktiv].menge = Math.max(1, (teppiche[aktiv].menge || 1) + d); render(); };
    $('gw-qty-minus')?.addEventListener('click', () => aendereMenge(-1));
    $('gw-qty-plus')?.addEventListener('click', () => aendereMenge(1));
    $('gw-teppich-entfernen')?.addEventListener('click', () => entferneTeppich(aktiv));
    $('gw-teppich-tabs')?.addEventListener('click', e => {
      const i = Array.from(e.currentTarget.children).indexOf(e.target.closest('.gw-teppich-nav__tab'));
      if (i >= 0) wechsle(i);
    });
    $('gw-abbrechen-btn')?.addEventListener('click', () => { if (!state.loading) zurueckZumWarenkorb(); });

    /* Personalization toggle */
    const persTog = $('gw-personalize-toggle');
    const persFields = $('gw-personalize-fields');
    if (persTog) {
      persTog.checked = state.personalize;
      persTog.addEventListener('change', e => {
        state.personalize = e.target.checked;
        if (persFields) persFields.hidden = !state.personalize;
        updatePrice();
      });
    }
    if (persFields) persFields.hidden = !state.personalize;

    /* Name 1 */
    $('gw-name1-input')?.addEventListener('input', e => {
      const max = nameMax(e.target);
      state.name1 = e.target.value = e.target.value.slice(0, max);
      const c = $('gw-name1-count'); if (c) c.textContent = state.name1.length + '/' + max;
      if (!NORMAL && state.name1.trim() && !A.nameErlaubt(state.name1.trim())) zeigeFeldFehler(e.target.id, TEXT_BUCHSTABEN);
      else entferneFeldFehler(e.target);
      updatePrice();
    });

    /* Two names toggle */
    const twoTog = $('gw-twonames-toggle');
    const name2Sec = $('gw-name2-section');
    twoTog?.addEventListener('change', e => {
      state.twoNames = e.target.checked;
      if (name2Sec) name2Sec.hidden = !state.twoNames;
      const betweenBtn = $('gw-sympos-between');
      if (betweenBtn) betweenBtn.hidden = !state.twoNames;
      if (!state.twoNames && state.symbolPos === 'between') {
        state.symbolPos = 'left';
        document.querySelectorAll('[data-sympos]').forEach(b => b.classList.remove('is-active'));
        const leftBtn = document.querySelector('[data-sympos="left"]');
        if (leftBtn) leftBtn.classList.add('is-active');
      }
      updatePrice();
    });
    if (name2Sec) name2Sec.hidden = true;

    /* Name 2 */
    $('gw-name2-input')?.addEventListener('input', e => {
      const max = nameMax(e.target);
      state.name2 = e.target.value = e.target.value.slice(0, max);
      const c = $('gw-name2-count'); if (c) c.textContent = state.name2.length + '/' + max;
      if (!NORMAL && state.name2.trim() && !A.nameErlaubt(state.name2.trim())) zeigeFeldFehler(e.target.id, TEXT_BUCHSTABEN);
      else entferneFeldFehler(e.target);
      updatePrice();
    });

    /* Thread colors */
    document.querySelectorAll('[data-thread]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.thread      = btn.dataset.thread;
        state.threadHex   = btn.dataset.hex;
        state.threadLabel = btn.dataset.label || btn.dataset.thread;
        document.querySelectorAll('[data-thread]').forEach(b => { b.classList.remove('is-active'); b.setAttribute('aria-pressed', 'false'); });
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
        updateThreadLabel();
        updateSymbols(); updatePrice();
      });
    });
    /* State + Label initial mit dem aktiven Swatch synchronisieren */
    const activeThread = document.querySelector('[data-thread].is-active') || document.querySelector('[data-thread]');
    if (activeThread) {
      state.thread      = activeThread.dataset.thread;
      state.threadHex   = activeThread.dataset.hex;
      state.threadLabel = activeThread.dataset.label || activeThread.dataset.thread;
      updateThreadLabel();
    }

    /* Symbols */
    document.querySelectorAll('[data-symbol]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.symbol = btn.dataset.symbol;
        document.querySelectorAll('[data-symbol]').forEach(b => { b.classList.remove('is-active'); b.setAttribute('aria-pressed', 'false'); });
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
        const posSection = $('gw-sympos-section');
        if (posSection) posSection.hidden = state.symbol === 'none';
        const priceTag = $('gw-symbol-price-tag');
        if (priceTag) priceTag.hidden = state.symbol === 'none';
        if (state.symbol === 'none' && state.symbolPos === 'between') {
          state.symbolPos = 'left';
        }
        updatePrice();
      });
    });

    /* Symbol position */
    document.querySelectorAll('[data-sympos]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.symbolPos = btn.dataset.sympos;
        document.querySelectorAll('[data-sympos]').forEach(b => { b.classList.remove('is-active'); b.setAttribute('aria-pressed', 'false'); });
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
        updatePrice();
      });
    });

    /* Dynamische Addons (opt_text, opt_checkbox, opt_choice, opt_product) */
    initAddons();

    /* Color variants */
    document.querySelectorAll('.gw-color-swatch[data-variant-id]').forEach(btn => {
      btn.addEventListener('click', () => selectVariant(btn));
      btn.addEventListener('mouseenter', () => {
        const label = $('gw-color-label');
        if (label) label.textContent = btn.dataset.colorName;
      });
      btn.addEventListener('mouseleave', () => {
        const label = $('gw-color-label');
        const active = document.querySelector('.gw-color-swatch[data-variant-id].is-active');
        if (label && active) label.textContent = active.dataset.colorName;
      });
    });

    /* Gallery (Swipe-Carousel + Dots) */
    initGallery();

    /* Init */
    if (VARIANTS[0]) {
      const urlVariantId = new URLSearchParams(window.location.search).get('variant');
      let initBtn = urlVariantId
        ? document.querySelector('.gw-color-swatch[data-variant-id="' + urlVariantId + '"]')
        : null;
      if (!initBtn) initBtn = document.querySelector('.gw-color-swatch[data-variant-id].is-active');
      if (!initBtn) initBtn = document.querySelector('.gw-color-swatch[data-variant-id]');
      if (initBtn) selectVariant(initBtn);
      else { state.variantPrice = VARIANTS[0].price; }
    }
    /* Leeres Formular merken, dann Warenkorb-Stand und Entwurf laden */
    teppiche = []; aktiv = 0; bearbeite = null;
    standard = momentaufnahme();
    standard.variantId = VARIANTS[0] ? (VARIANTS.find(v => v.available) || VARIANTS[0]).id : standard.variantId;
    leseKorb();
    beobachteKorb();
    ladeEntwurf();
    updateSymbols();
    initStickyAtc();
    render();

    const ref = new URLSearchParams(window.location.search).get('bearbeiten');
    if (ref) starteBearbeiten(ref);
  }

  function updateSymbols() {
    /* Nur (nahezu) Weiß wäre auf dem weißen Button unsichtbar → dunkle Kontur dazuschalten.
       Schwelle 230 fasst Weiß (#ffffff/#f5f1e6 ≈ 241–255), lässt aber Silber/Beige (≈ 200) aus. */
    const hex = (state.threadHex || '').replace('#', '');
    let isWhite = false;
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      isWhite = (0.299 * r + 0.587 * g + 0.114 * b) > 230;
    }
    document.querySelectorAll('[data-symbol] .gw-symbol-btn__icon').forEach(el => {
      el.style.color = state.threadHex;
      el.classList.toggle('gw-symbol-icon--outlined', isWhite);
    });
  }

  /* Zeigt die gewählte Schriftfarbe (Name + Farbpunkt) rechts neben dem Label */
  function updateThreadLabel() {
    const label = $('gw-thread-label');
    if (!label) return;
    label.textContent = state.threadLabel || '';
    const dot = $('gw-thread-label-dot');
    if (dot) dot.style.background = state.threadHex || 'transparent';
  }

  /* Zurück-Taste: Warenkorb kann sich geändert haben. Eingaben stehen im Entwurf. */
  window.addEventListener('pageshow', e => { if (e.persisted) window.location.reload(); });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* Re-init after Shopify Theme Editor / Hot Reload replaces the section HTML */
  document.addEventListener('shopify:section:load', init);
})();
