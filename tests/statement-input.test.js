'use strict';
// Ekstre turu: girdi katmanı (CSV kodlaması, Excel tarih hücreleri, PDF metin katmanı, çok sayfalı PDF, şifreli PDF, bozuk/boş dosya, görsel).
// Tüm dosyalar SENTETİKTİR. Dış ağ testlerde kapalıdır (helpers dış istekleri keser).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, openApp } = require('./helpers');
const { textPdf } = require('./pdf-fixtures');

let env, app;
before(async () => { env = await launch(); app = await openApp(env); });
after(async () => { await app.context.close(); await env.close(); });

// Sayfada File oluşturup girdi katmanını çağırır; sonuç veya hata kodu döner.
async function read(name, buf, opts = {}) {
  return app.page.evaluate(async ([name, b64, opts]) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    try {
      const r = await BDInput.readStatementFile(new File([bytes], name), stmtDeps, opts);
      const parsed = BDParse.parseStatement(r);
      return { kind: r.kind, ocr: r.ocr, rows: parsed.rows.map(x => [x.date, x.description, x.amount, x.kind]), header: parsed.header };
    } catch (e) { return { error: e.code || 'other', message: e.message }; }
  }, [name, Buffer.from(buf).toString('base64'), opts]);
}

test('CSV: Windows-1254 kodlu Türkçe dosya doğru çözülür', async () => {
  const text = 'Tarih;Açıklama;Tutar\r\n22.11.2026;ÖRNEK ŞEKERCİ ĞÜÇ;45,50\r\n';
  const map = { 'Ş': 0xDE, 'İ': 0xDD, 'Ğ': 0xD0, 'Ü': 0xDC, 'Ç': 0xC7, 'Ö': 0xD6, 'ı': 0xFD, 'ç': 0xE7 };
  const bytes = Buffer.from([...text].map(c => map[c] ?? c.charCodeAt(0)));
  const r = await read('ekstre.csv', bytes);
  assert.deepEqual(r.rows, [['2026-11-22', 'ÖRNEK ŞEKERCİ ĞÜÇ', 45.5, 'expense']]);
});

test('Excel: tarih hücresi gün/ay karışmadan okunur (5 Aralık, 12 Mayıs değil)', async () => {
  const XLSX = require('../vendor/xlsx/xlsx.full.min.js');
  const ws = XLSX.utils.aoa_to_sheet([['İşlem Tarihi', 'Açıklama', 'Tutar'], [new Date(2026, 11, 5), 'ORNEK MARKET', 245.9], [new Date(2026, 11, 7), 'ORNEK IADE MAGAZA', -20]], { cellDates: true, dateNF: 'm/d/yy' });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'E');
  const r = await read('ekstre.xlsx', Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })));
  assert.deepEqual(r.rows, [['2026-12-05', 'ORNEK MARKET', 245.9, 'expense'], ['2026-12-07', 'ORNEK IADE MAGAZA', 20, 'refund']]);
});

test('PDF: Türkçe karakterli metin katmanı "taranmış" sanılmaz', async () => {
  const page = await env.browser.newPage();
  await page.setContent('<meta charset="utf-8"><body style="font-family:Arial;font-size:14px">' + ['Hesap Kesim Tarihi: 05.12.2026', 'Dönem Borcu: 335,40', '22.11.2026 ÖRNEK ŞİRKET ÇİĞDEM ĞÜÖ 245,90', '24.11.2026 ÖRNEK İŞYERİ ÜÇGÜL 89,50', 'Ödemeniz için teşekkür ederiz. Çeşitli ücretler ve şartlar için müşteri hizmetlerini arayınız.'].map(x => `<div>${x}</div>`).join('') + '</body>');
  const pdf = await page.pdf({ format: 'A4' }); await page.close();
  const r = await read('ekstre.pdf', pdf);
  assert.equal(r.error, undefined, r.message);
  assert.equal(r.ocr, false);
  assert.deepEqual(r.rows.map(x => x[2]), [245.9, 89.5]);
});

test('PDF: çok sayfalı ekstrenin tüm sayfaları okunur', async () => {
  const page = await env.browser.newPage();
  const rows = Array.from({ length: 6 }, (_, i) => `<div style="${i === 3 ? 'page-break-before:always' : ''}">2${i}.11.2026 ORNEK ISYERI ${i + 1} ${i + 1}0,00</div>`).join('');
  await page.setContent('<meta charset="utf-8"><body style="font-family:Arial;font-size:14px"><div>SENTETIK ORNEK EKSTRE SAYFA BASLIGI</div>' + rows + '</body>');
  const pdf = await page.pdf({ format: 'A4' }); await page.close();
  const r = await read('ekstre.pdf', pdf);
  assert.deepEqual(r.rows.map(x => x[2]), [10, 20, 30, 40, 50, 60]);
});

test('PDF: şifreli dosyada şifre istenir, yanlış şifre bildirilir, doğru şifreyle okunur', async () => {
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'sifreli-sentetik.pdf'));
  assert.equal((await read('ekstre.pdf', buf)).error, 'password-needed');
  assert.equal((await read('ekstre.pdf', buf, { password: 'yanlis' })).error, 'password-wrong');
  const ok = await read('ekstre.pdf', buf, { password: '1234' });
  assert.deepEqual(ok.rows.map(x => x[2]), [245.9, 89.5]);
  assert.equal(ok.header.total, 335.4);
});

test('bozuk, boş ve desteklenmeyen dosyalar anlaşılır hata verir', async () => {
  assert.equal((await read('ekstre.pdf', Buffer.from('%PDF-1.4 bozuk içerik'))).error, 'unreadable');
  assert.equal((await read('ekstre.pdf', Buffer.alloc(0))).error, 'empty');
  const junk = await read('ekstre.xlsx', Buffer.from('rastgele'));
  assert.ok(junk.error === 'unreadable' || (junk.rows && junk.rows.length === 0), 'çöp Excel ya hata verir ya da hiç satır üretmez');
  assert.equal((await read('ekstre.docx', Buffer.from('x'))).error, 'unsupported');
  const r = await read('ekstre.csv', Buffer.from('   \n  '));
  assert.equal(r.error, 'empty');
});

test('görsel dosyası OCR kapalıyken "metin tanıma" önerisiyle reddedilir', async () => {
  const r = await read('ekstre.png', Buffer.from('89504e470d0a1a0a', 'hex'));
  assert.equal(r.error, 'scanned-needs-ocr');
  assert.match(r.message, /OCR/);
});

test('eski sentetik PDF örneği (taranmamış) yeni girdi katmanıyla okunur', async () => {
  const r = await read('ekstre.pdf', await textPdf(env.browser));
  assert.deepEqual(r.rows.map(x => x[2]), [245.9, 89.5, 120]);
});
