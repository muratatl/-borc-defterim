'use strict';
// Ekstre turu: genel (bankadan bağımsız) ayrıştırıcı ve güven göstergesi. Tüm örnekler SENTETİKTİR; hiçbir gerçek banka düzenini taklit etmez.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/parsers/common.js');
const G = require('../js/parsers/generic.js');

const TEXT = [
  'Örnek Banka A.Ş. Kredi Kartı Hesap Özeti',
  'Kart Numarası: 4000 12** **** 4321',
  'Hesap Kesim Tarihi: 05.12.2026',
  'Son Ödeme Tarihi: 15.12.2026',
  'Dönem Borcu: 1.205,39 TL',
  'Asgari Ödeme Tutarı: 221,08 TL',
  'Tarih Açıklama Tutar',
  '20.11.2026 ÖNCEKİ DÖNEM BORCU 900,00',
  '21.11.2026 HESAPTAN ÖDEME 900,00-',
  '22.11.2026 ORNEK MARKET SUBE 12 245,90',
  '24.11.2026 ORNEK ECZANE 89,50',
  '25.11.2026 ORNEK MOBILYA 2/6 Taksit 500,00',
  '27.11.2026 ORNEK GIYIM IADE 120,00 +',
  '28.11.2026 ORNEK KITAPCI ISTANBUL',
  'KADIKOY SUBESI 390,00',
  'SAYFA 1 / 2',
  '02.12.2026 ORNEK KAFE 1.000,00 0,00 99,99'
].join('\n');

test('genel ayrıştırıcı: başlık, harcama, iade, ödeme, taksit ve çok satırlı açıklama', () => {
  const r = G.parseText(TEXT);
  assert.equal(r.header.last4, '4321');
  assert.equal(r.header.cutDate, '2026-12-05');
  assert.equal(r.header.total, 1205.39);
  assert.equal(r.header.previousBalance, 900);
  assert.equal(r.confidence.totalMatch, true, 'devreden + harcama − iade − ödeme = dönem borcu');
  const byDesc = Object.fromEntries(r.rows.map(x => [x.description, x]));
  assert.deepEqual(r.rows.map(x => x.kind), ['payment', 'expense', 'expense', 'expense', 'refund', 'expense', 'expense']);
  assert.equal(byDesc['HESAPTAN ÖDEME'].amount, 900);
  assert.equal(byDesc['ORNEK MARKET SUBE 12'].amount, 245.9);
  assert.deepEqual(byDesc['ORNEK MOBILYA 2/6 Taksit'].installment, { current: 2, total: 6 });
  assert.equal(byDesc['ORNEK GIYIM IADE'].sign, 'credit');
  assert.equal(byDesc['ORNEK KITAPCI ISTANBUL KADIKOY SUBESI'].amount, 390);
  assert.ok(r.rows.every(x => typeof x.raw === 'string' && x.raw.length));
  assert.ok(!r.rows.some(x => /ÖNCEKİ DÖNEM/.test(x.description)), 'devreden bakiye işlem değildir');
});

test('genel ayrıştırıcı: yılsız ve ay adlı tarihler, sonda eksi işareti', () => {
  const r = G.parseText('Hesap Kesim Tarihi: 05.01.2027\n28.12 ORNEK MARKET 100,00\n03 Oca 2027 ORNEK IADE MAGAZA 40,00-\n31.02.2027 HATALI TARIH 10,00');
  assert.deepEqual(r.rows.map(x => [x.date, x.amount, x.kind]), [['2026-12-28', 100, 'expense'], ['2027-01-03', 40, 'refund']]);
  assert.equal(r.unparsed.length, 1, 'geçersiz tarihli satır tanınmayan olarak raporlanır');
  assert.match(r.unparsed[0], /HATALI TARIH/);
});

test('tablo ayrıştırıcı: başlık satırı, borç/alacak sütunları, sayısal hücreler', () => {
  const m = [
    ['Örnek dışa aktarım'],
    ['İşlem Tarihi', 'Açıklama', 'Borç', 'Alacak', 'Taksit'],
    ['2026-11-22', 'ORNEK MARKET', 245.9, '', ''],
    ['24.11.2026', 'ORNEK ECZANE', '89,50', '', ''],
    ['25.11.2026', 'ORNEK MOBILYA', '500,00', '', '2/6'],
    ['26.11.2026', 'ORNEK GIYIM', '', '120,00', ''],
    ['', '', '', '', ''],
    ['bozuk', 'ORNEK', 'x', '', '']
  ];
  const r = G.parseMatrix(m);
  assert.deepEqual(r.rows.map(x => [x.date, x.description, x.amount, x.kind]), [
    ['2026-11-22', 'ORNEK MARKET', 245.9, 'expense'], ['2026-11-24', 'ORNEK ECZANE', 89.5, 'expense'],
    ['2026-11-25', 'ORNEK MOBILYA', 500, 'expense'], ['2026-11-26', 'ORNEK GIYIM', 120, 'refund']]);
  assert.deepEqual(r.rows[2].installment, { current: 2, total: 6 });
  assert.equal(r.unparsed.length, 1);
});

test('tablo ayrıştırıcı: tek tutar sütununda eksi iade sayılır; açıklamadaki "24/7" taksit sanılmaz', () => {
  const r = G.parseMatrix([['Tarih', 'İşlem', 'Tutar'], ['01.12.2026', 'ORNEK 24/7 MARKET', '-15,00'], ['02.12.2026', 'ORNEK 24/7 MARKET', '30,00']]);
  assert.deepEqual(r.rows.map(x => [x.amount, x.kind, x.installment]), [[15, 'refund', null], [30, 'expense', null]]);
});

test('güven: toplam eşleşirse yüksek, eşleşmezse fark ve uyarı, tanınmayan satır çoksa düşük', () => {
  const ok = G.parseText('Dönem Borcu: 335,40\n22.11.2026 A 245,90\n24.11.2026 B 89,50');
  assert.equal(ok.confidence.level, 'high');
  assert.equal(ok.confidence.totalMatch, true);
  const off = G.parseText('Dönem Borcu: 400,00\n22.11.2026 A 245,90\n24.11.2026 B 89,50');
  assert.equal(off.confidence.totalMatch, false);
  assert.equal(off.confidence.difference, 64.6);
  assert.notEqual(off.confidence.level, 'high');
  const bad = G.parseText('22.11.2026 A 245,90\n24.11.2026 B ??\n25.11.2026 C ??\n26.11.2026 D ??');
  assert.equal(bad.confidence.level, 'low');
  assert.equal(bad.confidence.unparsed, 3);
  assert.equal(G.parseText('hiçbir şey yok').confidence.level, 'low');
});

test('güven: devreden bakiye yoksa harcama − iade toplamı ekstre toplamıyla karşılaştırılır; dönem dışı tarih uyarılır', () => {
  const r = G.parseText('Hesap Kesim Tarihi: 05.12.2026\nDönem Borcu: 125,90\n22.11.2026 A 245,90\n24.11.2026 B IADE 120,00-\n20.03.2027 C 0,01');
  assert.equal(r.confidence.outOfPeriod, 1);
  assert.notEqual(r.confidence.level, 'high');
});

test('birden çok tutar sütunlu satırda son tutar alınır (genel kural)', () => {
  const r = G.parseText('02.12.2026 ORNEK KAFE 1.000,00 0,00 99,99');
  assert.equal(r.rows[0].amount, 99.99);
  assert.equal(r.rows[0].description, 'ORNEK KAFE 1.000,00 0,00');
});

test('parseStatement: kayıtlı doğrulanmış banka modülü yoksa genel okuma kullanılır ve "kontrol et" işaretlenir', () => {
  const r = G.parseStatement({ text: TEXT });
  assert.equal(r.parser, 'generic');
  assert.equal(r.bankSupported, false);
  assert.deepEqual(P.supportedBanks(), []);
});

test('parseStatement: banka modülü hata verirse genel okumaya düşer', () => {
  P.registerBank({ id: 'test-bozuk', name: 'Test', verified: false, detect: t => /TESTBANK/.test(t), parse: () => { throw new Error('x'); } });
  const r = G.parseStatement({ text: 'TESTBANK\n22.11.2026 ORNEK 10,00' });
  assert.equal(r.parser, 'generic');
  assert.equal(r.rows.length, 1);
  P.banks.splice(P.banks.findIndex(b => b.id === 'test-bozuk'), 1);
});
