'use strict';
// Ekstre turu adım 4: "Metin yapıştır" – bankadan kopyalanan satırlar ayrıştırılır, önizlenir, onaylanınca eklenir; ayrıştırılamayan satırlar ayrıca gösterilir.
// Tüm metinler SENTETİKTİR.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function open() {
  const app = await openApp(env, { seed: baseData(), date: '2026-12-15T10:00:00' });
  await app.page.evaluate(() => switchTab('statement'));
  return app;
}

test('yapıştırılan satırlar önizlemeye gelir, ayrıştırılamayanlar ayrıca listelenir, onaylanınca kaydedilir', async () => {
  const app = await open();
  await app.page.click('[data-action="stmtOpenPaste"]');
  await app.page.fill('#statementPasteText', ['22.11.2026 ORNEK MARKET 245,90', '23/11/2026  ORNEK IADE MAGAZA  -45,90', 'bu satır işlem değil 12', '24.11.2026 ORNEK ECZANE', '25.11.2026 ORNEK <img src=x onerror=alert(1)> 10,00'].join('\n'));
  await app.page.click('#statementPasteParse');
  await app.page.waitForFunction(() => statementRows.length === 3);
  assert.deepEqual(await app.page.evaluate(() => statementRows.map(r => [r.date, r.name, r.amount, r.kind])), [
    ['2026-11-22', 'ORNEK MARKET', 245.9, 'expense'], ['2026-11-23', 'ORNEK IADE MAGAZA', 45.9, 'refund'], ['2026-11-25', 'ORNEK <img src=x onerror=alert(1)>', 10, 'expense']]);
  const un = await app.page.textContent('#statementPasteResult');
  assert.match(un, /Ayrıştırılamayan satırlar \(2\)/);
  assert.match(un, /bu satır işlem değil 12/);
  assert.match(un, /24\.11\.2026 ORNEK ECZANE/);
  assert.equal(await app.page.$$eval('#view-statement img', els => els.length), 0);
  await app.page.click('#statementImport');
  await app.page.waitForFunction(() => data.statements.length === 1);
  const s = await app.stored();
  assert.equal(s.statements[0].source, 'paste');
  assert.equal(s.expenses.length, 3);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('sekmeyle ayrılmış (tablodan kopyalanan) satırlar da okunur; açık elle giriş ekranına eklenir', async () => {
  const app = await open();
  await app.page.click('[data-action="stmtNewManual"]');
  await app.page.locator('#statementRows [data-stmt-field="name"]').first().fill('ELLE KALEM');
  await app.page.locator('#statementRows [data-stmt-field="amountText"]').first().fill('5,00');
  await app.page.click('[data-action="stmtOpenPaste"]');
  await app.page.fill('#statementPasteText', 'Tarih\tAçıklama\tTutar\n22.11.2026\tORNEK KAFE\t35,00\n23.11.2026\tORNEK KITAP\t1.250,00\n');
  await app.page.click('#statementPasteParse');
  await app.page.waitForFunction(() => statementRows.length === 3);
  assert.deepEqual(await app.page.evaluate(() => statementRows.map(r => [r.name, r.amount])), [['ELLE KALEM', 5], ['ORNEK KAFE', 35], ['ORNEK KITAP', 1250]]);
  await app.context.close();
});

test('hiç satır ayrıştırılamazsa uyarı verilir, hiçbir şey eklenmez', async () => {
  const app = await open();
  await app.page.click('[data-action="stmtOpenPaste"]');
  await app.page.fill('#statementPasteText', 'merhaba\ndünya');
  await app.page.click('#statementPasteParse');
  await app.page.waitForFunction(() => /satır bulunamadı/.test(document.getElementById('statementPasteResult').textContent));
  assert.equal(await app.page.evaluate(() => statementRows.length), 0);
  await app.context.close();
});
