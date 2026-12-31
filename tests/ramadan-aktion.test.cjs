const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../assets/gebetswerk-aktion.js');

const cfg = {
  an: true, start: 202701150000, ende: 202702262359,
  stufen: [{ menge: 2, prozent: 15, cent: 539 }, { menge: 3, prozent: 20, cent: 718 }],
  basis: 3590, versand: 499, versandAb: 4000,
};
const preis = n => A.aufpreis(cfg, 3590 * n, n, null, true);

test('Preisliste aus dem Auftrag stimmt auf den Cent', () => {
  assert.equal(preis(1), 3590);
  assert.equal(preis(1) + A.versand(cfg, preis(1)), 4089);
  assert.equal(preis(2), 6102);
  assert.equal(preis(3), 8616);
  assert.equal(preis(4), 11488);
  for (const n of [2, 3, 4]) assert.equal(A.versand(cfg, preis(n)), 0);
});

test('Aufpreis für den nächsten Teppich, auch wenn schon welche im Warenkorb liegen', () => {
  const naechster = n => A.aufpreis(cfg, 3590, 1, { teppiche: n, summe: 3590 * n, codeProzent: 0 }, true);
  assert.equal(naechster(1), 2512);
  assert.equal(naechster(2), 2514);
  assert.equal(naechster(3), 2872);
  assert.equal(naechster(7), 2872);
  for (const n of [1, 2, 3, 4]) assert.equal(preis(n) + naechster(n), preis(n + 1));
});

test('Extras bleiben ohne Rabatt (PDF 06: 4 Teppiche mit Extras)', () => {
  const summe = 3590 + 4270 + 3980 + 4570;
  assert.equal(summe, 16410);
  assert.equal(A.aufpreis(cfg, summe, 4, null, true), 13538);
});

test('1 Teppich mit allen Extras bekommt keinen Rabatt', () => {
  assert.equal(A.aufpreis(cfg, 6950, 1, null, true), 6950);
});

test('WILLKOMMEN10 gilt bei 1 Teppich und nie zusätzlich ab 2', () => {
  assert.equal(A.gesamtRabatt(cfg, 1, 3590, true, 10), 359);
  assert.equal(A.gesamtRabatt(cfg, 2, 7180, true, 10), 1078);
  assert.equal(A.gesamtRabatt(cfg, 2, 13900, true, 10), 1390);
});

test('Aktion aus: normale Preise, Versand ab 40 €', () => {
  assert.equal(A.aufpreis(cfg, 7180, 2, null, false), 7180);
  assert.equal(A.stufe(cfg, 3, false), null);
  assert.equal(A.versand(cfg, 3999), 499);
  assert.equal(A.versand(cfg, 4000), 0);
});

test('Start und Ende auf die Minute genau in Wiener Zeit', () => {
  const um = iso => A.istAktiv(cfg, A.jetztInWien(new Date(iso)));
  assert.equal(um('2027-01-14T22:59:59Z'), false);
  assert.equal(um('2027-01-14T23:00:00Z'), true);
  assert.equal(um('2027-02-26T22:59:59Z'), true);
  assert.equal(um('2027-02-26T23:00:00Z'), false);
  assert.equal(A.istAktiv({ ...cfg, an: false }, 202702010000), false);
  assert.equal(A.istAktiv({ ...cfg, start: 0 }, 202702010000), false);
});

test('Namen: lateinisch und arabisch ja, alles andere nein', () => {
  for (const n of ['Amina', 'Ayşe', 'Doğan', 'Jäger', 'René', 'محمد', 'مُحَمَّد', 'عبد الله', 'پریسا', 'Abdul Aziz', 'e\u0301']) assert.ok(A.nameErlaubt(n), n);
  for (const n of ['Иван', 'Amina1', 'A!', "O'Neil", 'Ali😀', '٣', '李', 'a؟', '♥', 'Ⅳ٪']) assert.ok(!A.nameErlaubt(n), n);
});
