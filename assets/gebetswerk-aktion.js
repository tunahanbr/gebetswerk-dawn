/* Gebetswerk — Preis- und Datumslogik für mehrere Teppiche und die Ramadan-Aktion.
   Reine Funktionen ohne DOM, alle Beträge in Cent. Der echte Rabatt kommt immer
   von Shopify; hier wird nur berechnet, was die Kasse später abzieht.
   Tests: tests/ramadan-aktion.test.cjs */
(function (root) {
  'use strict';

  const MAX_TEPPICHE = 10;

  /* Aktuelle Uhrzeit in Wien als Zahl JJJJMMTTHHMM (wie in gw-aktion-wert.liquid) */
  function jetztInWien(datum) {
    const teile = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Vienna', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(datum || new Date()).forEach(t => { teile[t.type] = t.value; });
    return Number(teile.year + teile.month + teile.day + teile.hour + teile.minute);
  }

  function istAktiv(cfg, jetzt) {
    if (!cfg || !cfg.an || !cfg.start || !cfg.ende) return false;
    const t = jetzt || jetztInWien();
    return t >= cfg.start && t <= cfg.ende;
  }

  /* Höchste erreichte Rabattstufe für n Teppiche, sonst null */
  function stufe(cfg, n, aktiv) {
    if (!aktiv) return null;
    return cfg.stufen.reduce((beste, s) => (n >= s.menge && (!beste || s.menge > beste.menge) ? s : beste), null);
  }

  function rabatt(cfg, n, aktiv) {
    const s = stufe(cfg, n, aktiv);
    return s ? s.cent * n : 0;
  }

  /* Rabatt, den Shopify für den ganzen Warenkorb abzieht: Aktion ODER Code
     (z. B. WILLKOMMEN10), nie beides – es gilt der höhere. */
  function gesamtRabatt(cfg, n, summe, aktiv, codeProzent) {
    return Math.max(rabatt(cfg, n, aktiv), Math.round(summe * (codeProzent || 0) / 100));
  }

  /* Was kosten k weitere Teppiche (Listenpreis zusammen `summe`), wenn schon
     `korb` = { teppiche, summe, codeProzent } im Warenkorb liegt? */
  function aufpreis(cfg, summe, k, korb, aktiv) {
    const da = korb || { teppiche: 0, summe: 0, codeProzent: 0 };
    const vorher = gesamtRabatt(cfg, da.teppiche, da.summe, aktiv, da.codeProzent);
    const nachher = gesamtRabatt(cfg, da.teppiche + k, da.summe + summe, aktiv, da.codeProzent);
    return summe - (nachher - vorher);
  }

  function versand(cfg, summe) {
    return summe >= cfg.versandAb ? 0 : cfg.versand;
  }

  /* Erlaubt: lateinische und arabische Buchstaben (inkl. ş, ğ, ä, é), Vokalzeichen,
     Leerzeichen. Keine Ziffern, Satzzeichen, Emojis oder andere Schriften. */
  const NAME_OK = /^(?:(?=\p{L})[\p{Script=Latin}\p{Script=Arabic}]|[\p{M}\u0640\u200c\u200d ])+$/u;
  function nameErlaubt(name) {
    return NAME_OK.test(name);
  }

  const api = { MAX_TEPPICHE, jetztInWien, istAktiv, stufe, rabatt, gesamtRabatt, aufpreis, versand, nameErlaubt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GWAktion = api;
})(typeof window !== 'undefined' ? window : globalThis);
