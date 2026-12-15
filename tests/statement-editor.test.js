'use strict';
// Ekstre turu: elle ekstre girişi (ana yol), önizleme/düzenleme, fark uyarısı, kategori önerisi, tekrar kaydı, yeniden açma, silme,
// dosyadan okuma akışı, düşük güven uyarısı, "okuyamadım" yönlendirmesi, şifreli PDF ve gizlilik (konsol/ağ).
// Tüm veriler SENTETİKTİR.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DATE = '2026-12-15T10:00:00';
async function open(seed, extra = {}) {
  const app = await openApp(env, { seed: seed || baseData(), date: DATE, ...extra });
  await app.page.evaluate(() => switchTab('statement'));
  return app;
}
const row = (page, i, field) => page.locator(`#statementRows [data-stmt-field="${field}"][data-stmt-row="${i}"]`);
async function fillRow(page, i, { date, name, amount, kind, cur, tot }) {
  if (date !== undefined) await row(page, i, 'date').fill(date);
  if (name !== undefined) { await row(page, i, 'name').fill(name); await row(page, i, 'name').blur(); }
  if (amount !== undefined) { await row(page, i, 'amountText').fill(amount); await row(page, i, 'amountText').blur(); }
  if (kind !== undefined) await row(page, i, 'kind').selectOption(kind);
  if (cur !== undefined) { await row(page, i, 'instCur').fill(String(cur)); await row(page, i, 'instCur').blur(); }
  if (tot !== undefined) { await row(page, i, 'instTot').fill(String(tot)); await row(page, i, 'instTot').blur(); }
}
async function header(page, h) {
  for (const [k, v] of Object.entries(h)) {
    const el = page.locator(`[data-stmt-h="${k}"]`);
    if (k === 'cardTarget') await el.selectOption(v); else { await el.fill(v); await el.blur(); }
  }
}

test('elle giriş: başlık + harcama + iade kaydedilir; fark uyarısı engellemez; iade eksi sayılır', async () => {
  const app = await open();
  assert.match(await app.page.textContent('#statementBanks'), /Desteklenen bankalar: henüz yok[\s\S]*genel okuma/);
  await app.page.click('[data-action="stmtNewManual"]');
  await header(app.page, { last4: '4321', cutDate: '2026-12-05', dueDate: '2026-12-15', totalText: '1.000,00', minimumText: '200,00' });
  await fillRow(app.page, 0, { date: '2026-11-22', name: 'ORNEK MARKET', amount: '245,90' });
  await app.page.click('[data-action="stmtAddRow"]');
  await fillRow(app.page, 1, { date: '2026-11-25', name: 'ORNEK GIYIM', amount: '45,90', kind: 'refund' });
  assert.match(await app.page.textContent('#statementSummary'), /Fark: 800,00 TL/);
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const s = await app.stored();
  assert.equal(s.statements.length, 1);
  const st = s.statements[0];
  assert.deepEqual([st.last4, st.cutDate, st.dueDate, st.total, st.minimum, st.source, st.cardId], ['4321', '2026-12-05', '2026-12-15', 1000, 200, 'manual', '']);
  const ex = s.expenses.filter(e => e.statementId === st.id).sort((a, b) => a.date.localeCompare(b.date));
  assert.deepEqual(ex.map(e => [e.name, e.amount, e.refund === true]), [['ORNEK MARKET', 245.9, false], ['ORNEK GIYIM', 45.9, true]]);
  assert.equal(s.cards.length, 0, '"Karta işleme" seçiliyken kart oluşturulmaz');
  assert.match(app.dialogLog.join('\n'), /Fark: 800,00 TL/);
  assert.equal(await app.page.evaluate(() => monthSummary(2026, 10).expenses), 200);
  assert.match(await app.page.textContent('#statementList'), /Fark: 800,00 TL/);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('elle giriş doğrulaması: negatif, sıfır, okunamayan tutar, boş tarih ve hatalı taksit reddedilir; kuruşa yuvarlanır', async () => {
  const app = await open();
  await app.page.click('[data-action="stmtNewManual"]');
  const cases = [['-5,00', /Negatif tutar girilemez/], ['0,00', /sıfırdan büyük/], ['abc', /okunamadı/]];
  for (const [amount, re] of cases) {
    await fillRow(app.page, 0, { date: '2026-11-22', name: 'ORNEK', amount });
    await app.page.click('#statementImport');
    assert.match(await app.page.textContent('#statementRows'), re, amount);
  }
  await fillRow(app.page, 0, { amount: '10,005', date: '' });
  await app.page.click('#statementImport');
  assert.match(await app.page.textContent('#statementRows'), /Tarih geçersiz/);
  await fillRow(app.page, 0, { date: '2026-11-22', cur: 7, tot: 6 });
  await app.page.click('#statementImport');
  assert.match(await app.page.textContent('#statementRows'), /kaçıncı, toplamdan büyük olamaz/);
  assert.equal((await app.stored()).statements.length, 0, 'hatalıyken hiçbir şey kaydedilmez');
  await fillRow(app.page, 0, { cur: 2, tot: 6 });
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const e = (await app.stored()).expenses[0];
  assert.equal(e.amount, 10.01);
  assert.deepEqual(e.installment, { current: 2, total: 6 });
  await app.context.close();
});

test('kategori önerisi yalnızca yerel veriden: aynı açıklamayla daha önce kullanılan kategori önerilir', async () => {
  const app = await open(baseData({ expenses: [{ id: 'old1', name: 'ORNEK KIRTASIYE', amount: 30, category: 'Eğitim', date: '2026-10-02' }] }));
  await app.page.click('[data-action="stmtNewManual"]');
  await fillRow(app.page, 0, { name: 'Ornek Kırtasiye' });
  assert.equal(await app.page.inputValue('#statementRows [data-stmt-category="0"]'), 'Eğitim');
  assert.match(await app.page.textContent('#statementRows'), /önceki kayıtlarından önerildi/);
  await app.context.close();
});

test('tekrar kaydı: aynı tarih/tutar/açıklamadaki kalem işaretlenir ve ikinci kez eklenmez', async () => {
  const app = await open(baseData({ expenses: [{ id: 'old1', name: 'ORNEK MARKET', amount: 245.9, category: 'Market', date: '2026-11-22' }] }));
  await app.page.click('[data-action="stmtNewManual"]');
  await fillRow(app.page, 0, { date: '2026-11-22', name: 'ORNEK MARKET', amount: '245,90' });
  await app.page.click('[data-action="stmtAddRow"]');
  await fillRow(app.page, 1, { date: '2026-11-23', name: 'ORNEK ECZANE', amount: '89,50' });
  assert.match(await app.page.textContent('#statementRows'), /Önceden kaydedilmiş/);
  assert.equal(await app.page.locator('#statementRows [data-stmt-select="0"]').isDisabled(), true);
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const s = await app.stored();
  assert.equal(s.expenses.length, 2);
  assert.equal(s.expenses.filter(e => e.name === 'ORNEK MARKET').length, 1);
  await app.context.close();
});

test('kayıtlı ekstre yeniden açılır, düzenlenir (tutar değişir, kalem silinir), fark yeniden hesaplanır; silinince kalemleri de silinir', async () => {
  const seed = baseData({
    statements: [{ id: 'st1', cardId: '', bank: 'Örnek', last4: '1111', cutDate: '2026-12-05', dueDate: '2026-12-15', total: 300, minimum: 60, source: 'manual' }],
    expenses: [
      { id: 'a', name: 'ORNEK A', amount: 100, category: 'Market', date: '2026-11-20', statementId: 'st1' },
      { id: 'b', name: 'ORNEK B', amount: 150, category: 'Market', date: '2026-11-21', statementId: 'st1' },
      { id: 'z', name: 'BAGIMSIZ', amount: 5, category: 'Diğer', date: '2026-11-21' }
    ]
  });
  const app = await open(seed);
  assert.match(await app.page.textContent('#statementList'), /Fark: 50,00 TL/);
  await app.page.click('[data-action="statementOpen"][data-id="st1"]');
  assert.equal(await app.page.textContent('#statementEditorTitle'), 'Ekstreyi düzenle');
  await fillRow(app.page, 0, { amount: '150,00' });
  await app.page.click('[data-action="stmtDeleteRow"][data-id="1"]');
  await app.page.click('[data-action="stmtAddRow"]');
  await fillRow(app.page, 1, { date: '2026-11-25', name: 'ORNEK C', amount: '150,00' });
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.expenses.some(e => e.name === 'ORNEK C'));
  let s = await app.stored();
  assert.equal(s.statements.length, 1);
  assert.deepEqual(s.expenses.filter(e => e.statementId === 'st1').map(e => [e.id === 'a', e.name, e.amount]).sort(), [[false, 'ORNEK C', 150], [true, 'ORNEK A', 150]]);
  assert.doesNotMatch(await app.page.textContent('#statementList'), /Fark/);
  await app.page.click('[data-action="statementDelete"][data-id="st1"]');
  await app.page.waitForFunction(() => data.statements.length === 0);
  s = await app.stored();
  assert.deepEqual(s.expenses.map(e => e.id), ['z']);
  await app.context.close();
});

test('karta işleme: seçilen kartın ekstre borcu, asgari, dönem ve son 4 hanesi güncellenir; kart adı değişmez', async () => {
  const app = await open(baseData({ cards: [{ id: 'c1', name: 'Benim kartım', amount: 500, limit: 10000, status: 'active' }] }));
  await app.page.click('[data-action="stmtNewManual"]');
  await header(app.page, { cardTarget: 'c1', last4: '9876', cutDate: '2026-12-05', dueDate: '2026-12-15', totalText: '245,90', minimumText: '49,18' });
  await fillRow(app.page, 0, { date: '2026-11-22', name: 'ORNEK MARKET', amount: '245,90' });
  assert.doesNotMatch(await app.page.textContent('#statementSummary'), /Fark/);
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const c = (await app.stored()).cards[0];
  assert.deepEqual([c.name, c.last4, c.statementAmount, c.minimum, c.statementPeriodKey, c.statementDueDate], ['Benim kartım', '9876', 245.9, 49.18, '2026-12', '2026-12-15']);
  assert.equal((await app.stored()).statements[0].cardId, 'c1');
  await app.context.close();
});

const CSV = ['Örnek dışa aktarım (sentetik)', 'Hesap Kesim Tarihi: 05.12.2026', 'Dönem Borcu: 289,50',
  'İşlem Tarihi;Açıklama;Tutar', '22.11.2026;ORNEK MARKET;245,90', '24.11.2026;ORNEK ECZANE;89,50', '25.11.2026;ORNEK GIYIM IADE;-45,90', '26.11.2026;HESAPTAN ODEME;-500,00'].join('\n');

test('dosyadan okuma: önizleme düzenlenebilir, iade ve ödeme ayrılır, kaydedilir; güven yüksek', async () => {
  const app = await open();
  await app.page.setInputFiles('#statementFile', { name: 'ekstre.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await app.page.click('#statementAnalyze');
  await app.page.waitForFunction(() => statementRows.length === 4);
  assert.deepEqual(await app.page.evaluate(() => statementRows.map(r => [r.kind, r.selected])), [['expense', true], ['expense', true], ['refund', true], ['payment', false]]);
  assert.match(await app.page.textContent('#statementConfidence'), /Güven: yüksek[\s\S]*Genel okuma \(kontrol et\)/);
  assert.equal(await app.page.inputValue('[data-stmt-h="cutDate"]'), '2026-12-05');
  await fillRow(app.page, 1, { name: 'ORNEK ECZANE DUZELTILDI' });
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const s = await app.stored();
  assert.deepEqual(s.expenses.map(e => [e.name, e.amount, e.refund === true]).sort(), [['ORNEK ECZANE DUZELTILDI', 89.5, false], ['ORNEK GIYIM IADE', 45.9, true], ['ORNEK MARKET', 245.9, false]]);
  assert.equal(s.statements[0].source, 'csv');
  await app.context.close();
});

test('düşük güven belirgin uyarı gösterir ve tanınamayan satırlar ayrıca listelenir', async () => {
  const app = await open();
  const bad = ['Tarih;Açıklama;Tutar', '22.11.2026;ORNEK MARKET;245,90', '23.11.2026;ORNEK A;??', '24.11.2026;ORNEK B;??', 'xx;ORNEK C;1,00'].join('\n');
  await app.page.setInputFiles('#statementFile', { name: 'ekstre.csv', mimeType: 'text/csv', buffer: Buffer.from(bad) });
  await app.page.click('#statementAnalyze');
  await app.page.waitForFunction(() => statementRows.length === 1);
  assert.match(await app.page.textContent('#statementConfidence [role="alert"]'), /Düşük güven/);
  assert.match(await app.page.textContent('#statementUnparsed'), /Tanınamayan satırlar \(3\)/);
  await app.context.close();
});

test('okunamayan dosya: "Bu ekstreyi okuyamadım" ve elle girişe yönlendirme', async () => {
  const app = await open();
  await app.page.setInputFiles('#statementFile', { name: 'ekstre.csv', mimeType: 'text/csv', buffer: Buffer.from('rastgele;metin\nhiç;tarih yok\n') });
  await app.page.click('#statementAnalyze');
  await app.page.waitForSelector('#statementFallback:not(.hidden)');
  assert.match(await app.page.textContent('#statementFallback'), /Bu ekstreyi okuyamadım/);
  await app.page.click('#statementFallback [data-action="stmtNewManual"]');
  assert.equal(await app.page.textContent('#statementEditorTitle'), 'Yeni ekstre (elle giriş)');
  await app.context.close();
});

test('şifreli PDF: şifre kutusu çıkar; doğru şifreyle okunur; şifre okumadan sonra kutuda ve depoda kalmaz', async () => {
  const app = await open();
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'sifreli-sentetik.pdf'));
  await app.page.setInputFiles('#statementFile', { name: 'ekstre.pdf', mimeType: 'application/pdf', buffer: buf });
  await app.page.click('#statementAnalyze');
  await app.page.waitForSelector('#statementPasswordBox:not(.hidden)');
  assert.match(await app.page.textContent('#statementStatus'), /şifreli/);
  await app.page.fill('#statementPassword', '1234');
  await app.page.click('#statementAnalyze');
  await app.page.waitForFunction(() => statementRows.length === 2, null, { timeout: 20000 });
  assert.equal(await app.page.inputValue('#statementPassword'), '');
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const dump = JSON.stringify(await app.stored()) + await app.page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage));
  assert.ok(!dump.includes('1234'), 'şifre hiçbir depoda saklanmamalı');
  await app.context.close();
});

test('gizlilik: okuma ve kayıt sırasında konsola ekstre içeriği yazılmaz, aynı köken dışına istek gitmez', async () => {
  const app = await open();
  const logs = [], requests = [];
  app.page.on('console', m => logs.push(m.text()));
  app.page.on('request', r => requests.push(r.url()));
  await app.page.setInputFiles('#statementFile', { name: 'ekstre.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await app.page.click('#statementAnalyze');
  await app.page.waitForFunction(() => statementRows.length === 4);
  await app.page.setInputFiles('#statementFile', { name: 'bozuk.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 ORNEK GIZLI ICERIK') });
  await app.page.click('#statementAnalyze');
  await app.page.waitForSelector('#statementFallback:not(.hidden)');
  assert.ok(!logs.some(l => /ORNEK|245,90|GIZLI/.test(l)), logs.join('\n'));
  assert.deepEqual(requests.filter(u => !u.startsWith(env.origin) && !u.startsWith('blob:') && !u.startsWith('data:')), []);
  await app.context.close();
});
