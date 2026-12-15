'use strict';
// Ekstre turu: ortak ayrıştırma yardımcıları (Türkçe tarih, tutar, taksit, kuruş yuvarlama, banka adı, bozuk metin).
// Saf fonksiyonlar; ağ ve tarayıcı gerekmez. Örnekler sentetiktir.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/parsers/common.js');

test('Türkçe tarih biçimleri ve varyantları', () => {
  assert.equal(P.parseDate('05.12.2026'), '2026-12-05');
  assert.equal(P.parseDate('5/12/2026'), '2026-12-05');
  assert.equal(P.parseDate('05-12-26'), '2026-12-05');
  assert.equal(P.parseDate('2026-12-05'), '2026-12-05');
  assert.equal(P.parseDate('05 Aralık 2026'), '2026-12-05');
  assert.equal(P.parseDate('5 ARA 2026'), '2026-12-05');
  assert.equal(P.parseDate('05 Şubat 2027'), '2027-02-05');
  assert.equal(P.parseDate('05 Subat 2027'), '2027-02-05');
});

test('geçersiz tarihler reddedilir', () => {
  for (const s of ['31.02.2026', '00.12.2026', '12.13.2026', '', 'abc', '2026-02-30']) assert.equal(P.parseDate(s), '', s);
});

test('yılı yazmayan tarih, kesim tarihine göre yıl alır (aralık kesimli ekstrede ocak değil önceki yıl)', () => {
  assert.equal(P.parseDate('28.11', { refDate: '2026-12-05' }), '2026-11-28');
  assert.equal(P.parseDate('03.12', { refDate: '2026-12-05' }), '2026-12-03');
  assert.equal(P.parseDate('28.12', { refDate: '2027-01-05' }), '2026-12-28');
  assert.equal(P.parseDate('28.11'), '', 'referans yoksa tahmin edilmez');
});

test('Türkçe tutar: binlik nokta, ondalık virgül, işaretler', () => {
  assert.deepEqual(P.parseAmount('1.234,56'), { value: 1234.56, sign: 'debit' });
  assert.deepEqual(P.parseAmount('1.234,56 TL'), { value: 1234.56, sign: 'debit' });
  assert.deepEqual(P.parseAmount('₺ 89,50'), { value: 89.5, sign: 'debit' });
  assert.deepEqual(P.parseAmount('-250,00'), { value: 250, sign: 'credit' });
  assert.deepEqual(P.parseAmount('250,00-'), { value: 250, sign: 'credit' });
  assert.deepEqual(P.parseAmount('250,00 +'), { value: 250, sign: 'credit' });
  assert.deepEqual(P.parseAmount('(75,10)'), { value: 75.1, sign: 'credit' });
  assert.deepEqual(P.parseAmount('−12,30'), { value: 12.3, sign: 'credit' });
  assert.deepEqual(P.parseAmount('12.500'), { value: 12500, sign: 'debit' });
  assert.deepEqual(P.parseAmount('1,234.56'), { value: 1234.56, sign: 'debit' });
  assert.deepEqual(P.parseAmount(-40.5), { value: 40.5, sign: 'credit' });
  assert.deepEqual(P.parseAmount(19.999), { value: 20, sign: 'debit' });
  for (const s of ['', 'abc', '0,00', null]) assert.equal(P.parseAmount(s), null, String(s));
});

test('kuruş yuvarlama', () => {
  assert.equal(P.roundKurus(1.005), 1.01);
  assert.equal(P.roundKurus(0.1 + 0.2), 0.3);
  assert.equal(P.roundKurus(-2.675), -2.68);
});

test('taksit: "1/3", "2/6 Taksit", "3 Taksit", "Taksit 4/12"; yanlış eşleşme yok', () => {
  assert.deepEqual(P.parseInstallment('ORNEK MAGAZA 1/3'), { current: 1, total: 3 });
  assert.deepEqual(P.parseInstallment('ORNEK MAGAZA 2/6 Taksit'), { current: 2, total: 6 });
  assert.deepEqual(P.parseInstallment('ORNEK MAGAZA (Taksit 4/12)'), { current: 4, total: 12 });
  assert.deepEqual(P.parseInstallment('ORNEK MAGAZA 3 Taksit'), { current: null, total: 3 });
  assert.deepEqual(P.parseInstallment('ORNEK MAGAZA 5. Taksit'), { current: 5, total: null });
  assert.deepEqual(P.parseInstallment('ORNEK 6/2 taksit'), { current: 2, total: 6 }, 'kaçıncı toplamdan büyükse yer değiştirir');
  for (const s of ['MIGROS 24/7 MARKET', 'KAT 3/1 SOKAK NO 5', 'ORNEK MAGAZA', '05/12 ODEME', 'TAKSITSIZ 1/0']) assert.equal(P.parseInstallment(s), null, s);
});

test('banka adı algılama yalnızca görünen ad içindir', () => {
  assert.equal(P.detectBankName('... Akbank T.A.Ş. hesap özeti ...'), 'Akbank');
  assert.equal(P.detectBankName('Garanti BBVA kredi kartı'), 'Garanti BBVA');
  assert.equal(P.detectBankName('rastgele metin'), '');
});

test('bozuk metin sezgisi Türkçe karakterli normal metni bozuk saymaz', () => {
  const tr = 'Hesap Kesim Tarihi 05.12.2026 Son Ödeme Tarihi 15.12.2026 İşlem Açıklaması Ğüşıöç ÇĞİÖŞÜ ödemeniz için teşekkürler. '.repeat(5);
  assert.equal(P.isGarbled(tr), false);
  assert.equal(P.isGarbled('Ã–deme Ã‡ekim ÅžÄ°RKET Ã¼rÃ¼n Ã§Ä±kÄ±ÅŸ '.repeat(10)), true);
  assert.equal(P.isGarbled('�� abc  '.repeat(20)), true);
  assert.equal(P.isGarbled('kısa'), true, 'çok kısa metin okunamamış sayılır');
});

test('başlık: kesim, son ödeme, toplam, asgari, son 4 hane', () => {
  const h = P.extractHeader('Örnek Banka\nKart Numarası: 5555 66** **** 4321\nHesap Kesim Tarihi: 05.12.2026\nSon Ödeme Tarihi: 15.12.2026\nDönem Borcu: 1.520,40 TL\nAsgari Ödeme Tutarı: 304,08 TL');
  assert.deepEqual(h, { bank: '', last4: '4321', cutDate: '2026-12-05', dueDate: '2026-12-15', total: 1520.4, minimum: 304.08 });
  assert.equal(P.extractHeader('Kart No: 5555 66** **** ****').last4, '', 'maskeli son hanelerden tahmin yok');
});
