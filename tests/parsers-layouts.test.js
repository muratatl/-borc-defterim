'use strict';
// Banka modülleri turu, 1. katman: genel ayrıştırıcının ortak Türk ekstre düzenlerini doğru okuması.
// Örnekler SENTETİKTİR: gerçek ekstrelerdeki DÜZEN özellikleri (sütun sırası, işaretler, yapışık alanlar) taklit edilir;
// işyeri adları, tutarlar, tarihler, kart numaraları uydurmadır.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/parsers/common.js');
const G = require('../js/parsers/generic.js');

const amounts = r => r.rows.map(x => [x.amount, x.sign, x.kind]);

test('tutar sütunu önce gelir (TUTAR · KALAN TAKSİT · PUAN): ilk tutar işlem tutarıdır', () => {
  const text = [
    'Kredi Kartı Hesap Özeti (TL)',
    'Dönem Borcunuz : 2.550,00 TL 1234567890',
    'Hesap Kesim Tarihi : 15.11.2026',
    'İŞLEM TARİHİ AÇIKLAMA TUTAR (TL) KALAN TAKSİT PUAN (TL)',
    '16.10.2026 ÖNCEKİ DÖNEM HESAP ÖZETİ BAKİYENİZ 1.000,00',
    '21.04.2026 ORNEK SIGORTA 7. Taksit 142,00 5x142,00',
    '16.10.2026 ORNEK KAFE/ILCE 1.470,00 1,47',
    '18.10.2026 ORNEK AKARYAKIT 275,00 0,27',
    '25.10.2026 ORNEK GIDA 4.Taksit 384,62 Son Taksit',
    '26.10.2026 ÖDEMENİZ İÇİN TEŞEKKÜRLER +1.000,00',
    '27.10.2026 ORNEK KAHVE 278,38 0,03 *',
    'HESAP ÖZETİ',
    'Önceki Hesap Bakiyesi 1.000,00',
    'Dönem Borcunuz 2.550,00'
  ].join('\n');
  const r = G.parseText(text);
  assert.deepEqual(amounts(r), [[142, 'debit', 'expense'], [1470, 'debit', 'expense'], [275, 'debit', 'expense'], [384.62, 'debit', 'expense'], [1000, 'credit', 'payment'], [278.38, 'debit', 'expense']]);
  assert.equal(r.header.previousBalance, 1000);
  assert.equal(r.confidence.totalMatch, true);
  assert.equal(r.confidence.level, 'high');
});

test('tutar sütunu sonda gelir (Kalan Borç / Taksit · Bonus · İşlem Tutarı), noktalı ondalık ve "+ TL" alacak', () => {
  const text = [
    'Hesap Kesim Tarihi 12/11/2026',
    'Dönem Borcu 1,580.43 TL',
    'Önceki Hesap Bakiyeniz 1,000.00 TL',
    'İşlem Tarihi Dönemiçi İşlemler Kalan Borç / Taksit Bonus(TL) İşlem Tutarı',
    'ÖNCEKİ DÖNEM EKSTRE BORCU 1,000.00 TL',
    '26/10/2026 Hesaptan Ödeme 800.00+ TL',
    '14/10/2026 ORNEK SIGORTASI İADE 25.00+ TL',
    '14/10/2026 Ornek Kampanya İndirimi 50.00+ TL',
    'BONUS PROGRAM ORTAKLARINDA YAPTIĞINIZ HARCAMALAR',
    '14/10/2026 ORNEK GIYIM Peş. Taksit 1.Tk Anapara 3,000.00/3-1 10.20 1,000.00 TL',
    'DİĞER İŞLEM VE HARCAMALARINIZ',
    '12/11/2026 Satış Faizi 3.35 TL',
    '12/11/2026 KKDF 2.08 TL',
    '26/10/2026 ORNEK OTEL Peş. Taksit 2.Tk Anapara 900.00/3-2 450.00 TL',
    'Toplam 1,580.43 TL'
  ].join('\n');
  const r = G.parseText(text);
  assert.deepEqual(r.rows.map(x => x.amount), [800, 25, 50, 1000, 3.35, 2.08, 450]);
  assert.equal(r.header.previousBalance, 1000);
  assert.equal(r.confidence.payments, 800);
  assert.equal(r.confidence.refunds, 75);
  assert.equal(r.confidence.totalMatch, true);
});

test('ay adıyla tarih, "+" ile alacak devreden bakiye, taksit açıklama satırı ve düz yazı içindeki tarih', () => {
  const text = [
    'Hesap Kesim Tarihi : 11 Kasım 2026',
    'Dönem Borcu : 1.900,00 TL',
    'Önceki Dönem Hesap Özeti Borcu : +100,00 TL',
    'İşlem Tarihi İşlemler Tutar(TL) Kalan Tutar/Taksit Puan',
    'ÖNCEKİ DÖNEM HESAP ÖZETİ BORCU +100,00',
    '12 Ekim 2026 ORNEK PAZARYERI ISTANBUL TR 329,67 7',
    '02 Kasım 2026 ORNEK PAZARYERI ISTANBUL TR 202,22 4',
    '19 Eylül 2026 ORNEK PAZARYERI ISTANBUL TR 323,27 323,27 / 1',
    '969,80 TL\'lik işlemin 2 / 3 taksidi',
    '13 Ekim 2026 ORNEK PAZARYERI ISTANBUL TR 1.144,84 2.289,68 / 2 85',
    '3.434,52 TL\'lik işlemin 1 / 3 taksidi',
    'TOPLAM 1.900,00 151',
    '646.39 TL tutar, otomatik ödeme talimatınız gereğince',
    '23/11/2026 tarihinde ORNEK şubesinde bulunan hesabınızdan düşülecektir.'
  ].join('\n');
  const r = G.parseText(text);
  assert.deepEqual(r.rows.map(x => x.amount), [329.67, 202.22, 323.27, 1144.84]);
  assert.equal(r.header.previousBalance, -100, '"+" ile yazılmış devreden bakiye alacaktır');
  assert.equal(r.unparsed.length, 0, 'düz yazıdaki tarih satırı tanınamayan işlem sayılmaz');
  assert.equal(r.confidence.totalMatch, true);
  assert.equal(r.confidence.level, 'high');
});

test('OCR: tarihten önceki gürültü, yapışık kısa tarih, puan bölümü ve sipariş kodu satırları', () => {
  const text = [
    'Hesap Kesim Tarihi B 18/11/2026',
    'Dönem Borcu : 1,355.99 TL',
    'İşlem Tarihi İşlem Açıklaması Tutar Taksit ParaPuan',
    'Önceki Dönem Bakiyeniz 500.00',
    'ba 20/10/2026 Ödeme - Tesekkür Ederiz - -500.00',
    'a 10/11/2026 Ornekburada 1,441.80 1/9',
    'Bu alışverişinizin sipariş kodu: 4520322120',
    '$ 10/11/2026 Ornekburada 1,355.99 313',
    'Bu alışverişinizin sipariş kodu: 4181677611',
    '18/11/2026 20261118Ornekburada -1,441.80 1/9',
    'ParaPuan İşlemleriniz',
    '10/11/2026 Kasım ayı E-ticaret Kamp. PP Kazanımı 250,000',
    '18/11/2026 PARAPUAN KAZANIM IADESİ -250,000',
    'Genel Toplam - TL Hesap Ekstresi 1,355.99',
    'Bakiye Nakit Avans Ücretler Faiz Vergi ve Fon Alacaklar Dönem Borcu',
    '500.00 2,797.79 0.00 0.00 0.00 -1,941.80 1,355.99 TL'
  ].join('\n');
  const r = G.parseText(text, { ocr: true });
  assert.equal(r.header.cutDate, '2026-11-18', 'OCR ":" yerine "B" okumuş olsa da kesim tarihi bulunur');
  assert.equal(r.unparsed.length, 0, 'yalnızca sayılardan oluşan özet satırı işlem sayılmaz');
  assert.deepEqual(amounts(r), [[500, 'credit', 'payment'], [1441.8, 'debit', 'expense'], [1355.99, 'debit', 'expense'], [1441.8, 'credit', 'refund']]);
  assert.equal(r.rows[3].description, 'Ornekburada');
  assert.equal(r.rows[3].date, '2026-11-18');
  assert.equal(r.confidence.totalMatch, true);
});

test('yapışık alanlar: tarih+açıklama, tutar+kalan ("394.04394.04x8", "8,000.008,000.00x2"), "(-)" alacak, parantez içi asıl tutar, faiz satırı', () => {
  const text = [
    'Dönem Borcu14,386.15 TLNO:1',
    'Hesap Kesim Tarihi07/11/2026',
    'İşlem TarihiDönem İçi İşlemlerBorç Tutarı (TL)Kalan Borç / Taksit',
    'Önceki Dönem Hesap Özeti Bakiyesi3,000.00',
    '19/10/2026İNTERNET Ödemeniz için Teşekkürler 3,000.00(-)',
    '11/08/2026ORNEK.COM (1,120.05 TL) 3/3.taksit 373.35',
    '14/09/2026ORNEK SIGORTA (3,940.46 TL) 10/2.taksit 394.04394.04x8',
    '04/10/2026ORNEKODEME/pazar.com (1,951.63 TL) 3/3.taksit 650.54',
    '04/10/2026ORNEKODEME/pazar.com (1,951.63 TL) 3/3.taksit-iade 1,951.63(-)',
    '12/10/2026Taksitli Avans ( 24,000.00 TL) 3/1.taksit 8,000.008,000.00x2',
    'Aylık Akdi Faiz Oranı : % 1.99 - Anapara : 754.11 TL - Faiz : 56.18 TL',
    '14/10/2026ORNEK AYAKKABICILIK   ILCE        TUR 1,750.00',
    'Toplam2,967.931,951.630.00',
    '06/11/2026ORNEK MARKET         ILCE         TR 4,967.90',
    '07/11/2026Toplam Dönem Faizi 194.91',
    '07/11/2026Otomatik Fatura Ödeme Faizi 7.04',
    'Genel Toplam14,386.154,951.630.00'
  ].join('\n');
  const r = G.parseText(text);
  assert.deepEqual(r.rows.map(x => [x.amount, x.sign]), [[3000, 'credit'], [373.35, 'debit'], [394.04, 'debit'], [650.54, 'debit'], [1951.63, 'credit'], [8000, 'debit'], [1750, 'debit'], [4967.9, 'debit'], [194.91, 'debit'], [7.04, 'debit']]);
  assert.equal(r.rows[0].kind, 'payment');
  assert.equal(r.rows[4].kind, 'refund');
  assert.match(r.rows[2].description, /^ORNEK SIGORTA \(3,940\.46 TL\) 10\/2\.taksit$/);
  assert.equal(r.header.total, 14386.15);
  assert.equal(r.header.previousBalance, 3000);
  assert.equal(r.confidence.totalMatch, true);
});

test('bozuk kodlanmış PDF metni (EBCDIC/cp1026 yazı tipi) çözülür', () => {
  // Gerçek ekstredeki bozulmanın aynısı: her karakter EBCDIC kodunun Latin-1 karşılığı, araya boşluk girmiş.
  const enc = s => s.split('').map(c => String.fromCharCode(CP1026_INV.get(c))).join(' ');
  const original = ['Son #deme Tarihi17/11/2026', 'D~nem Borcu12,345.67 TL', '19/10/2026@NTERNET #demeniz i{in Te®ekk\\rler 3,700.00(-)', '14/10/2026ORNEK MARKET 1,750.00'];
  const garbled = original.map(enc).join('\n');
  assert.equal(P.looksEbcdic(garbled), true);
  assert.equal(P.looksEbcdic('Dönem Borcu 1.234,56 TL\n12.10.2026 ORNEK 10,00'), false);
  assert.equal(P.decodeEbcdic(garbled), ['Son Ödeme Tarihi17/11/2026', 'Dönem Borcu12,345.67 TL', '19/10/2026İNTERNET Ödemeniz için Teşekkürler 3,700.00(-)', '14/10/2026ORNEK MARKET 1,750.00'].join('\n'));
});

// cp1026 tablosunun tersini test içinde ayrı kurar (uygulamadaki tabloyu kullanmaz).
const CP1026 = '\u0000\u0001\u0002\u0003\u009c\t\u0086\u007f\u0097\u008d\u008e\u000b\f\r\u000e\u000f\u0010\u0011\u0012\u0013\u009d\u0085\b\u0087\u0018\u0019\u0092\u008f\u001c\u001d\u001e\u001f\u0080\u0081\u0082\u0083\u0084\n\u0017\u001b\u0088\u0089\u008a\u008b\u008c\u0005\u0006\u0007\u0090\u0091\u0016\u0093\u0094\u0095\u0096\u0004\u0098\u0099\u009a\u009b\u0014\u0015\u009e\u001a  âäàáãå{ñÇ.<(+!&éêëèíîïìßĞİ*);^-/ÂÄÀÁÃÅ[Ñş,%_>?øÉÊËÈÍÎÏÌı:ÖŞ\'=ÜØabcdefghi«»}`¦±°jklmnopqrªºæ¸Æ¤µöstuvwxyz¡¿]$@®¢£¥·©§¶¼½¾¬|¯¨´×çABCDEFGHI­ô~òóõğJKLMNOPQR¹û\\ùúÿü÷STUVWXYZ²Ô#ÒÓÕ0123456789³Û"ÙÚ\u009f';
const CP1026_INV = new Map([...CP1026].map((c, i) => [c, i]));

test('parseStatement, OCR ile okunan girdide OCR kurallarını kendisi açar (input.ocr)', () => {
  const text = ['Dönem Borcu : 1,441.80 TL', 'İşlem Tarihi İşlem Açıklaması Tutar Taksit ParaPuan', 'a 10/11/2026 Ornekburada 1,441.80 1/9'].join('\n');
  const r = G.parseStatement({ text, ocr: true });
  assert.deepEqual(r.rows.map(x => [x.date, x.amount]), [['2026-11-10', 1441.8]]);
});
