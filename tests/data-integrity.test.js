'use strict';
// Tur 3: kayıt doğrulama (#8), bozuk veri (#6), (yazma hatası testleri write-failure.test.js içinde).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, writeIdb, downloadText } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const good = { id: 'd1', name: 'Kredi', category: 'Diğer', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' };
const bad = { id: 'd2', amount: 5 }; // adı yok: eskiden render() çöküyordu

test('#8 geçersiz kayıt uygulamayı çökertmez; atlanır, sayılır ve ayrı dosya olarak indirilebilir', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [good, bad], expenses: [{ id: 'e1', name: 'X', amount: 'çok', date: '2026-12-01' }] }) });
  assert.deepEqual(app.errors, []);
  assert.match(await app.page.textContent('#totalDebt'), /750/);
  assert.match(await app.page.textContent('#dataNotices'), /2 kayıt okunamadı/);
  const dl = await downloadText(app.page, '#dataNotices [data-download="quarantine"]');
  assert.match(dl.name, /okunamayan-kayitlar/);
  const file = JSON.parse(dl.text);
  assert.deepEqual(file.records.map(r => r.record.id).sort(), ['d2', 'e1']);
  assert.equal((await app.stored()).debts.length, 1);
  await app.context.close();
});

test('#8 içe aktarmada aynı doğrulayıcı kullanılır; geçersizler atlanır ve indirilebilir', async () => {
  const app = await openApp(env, { dialogs: [true] });
  const file = { debts: [good, bad], cards: [], payments: [] };
  await app.page.setInputFiles('#importFile', { name: 'yedek.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await app.page.waitForFunction(() => data.debts.length === 1 && /okunamadı/.test(document.getElementById('dataNotices').textContent));
  assert.match(await app.page.textContent('#dataNotices'), /1 kayıt okunamadı/);
  const dl = await downloadText(app.page, '#dataNotices [data-download="quarantine"]');
  assert.equal(JSON.parse(dl.text).records[0].record.id, 'd2');
  await app.context.close();
});

test('#8 başka uygulamaya ait veya boş dosya içe aktarılmaz, mevcut veri korunur', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [good] }), dialogs: [true] });
  await app.page.setInputFiles('#importFile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await app.page.waitForTimeout(200);
  assert.equal((await app.stored()).debts.length, 1);
  await app.context.close();
});

test('#6 bozuk eski veri ilk kayıtta ezilmez: kurtarma kopyası saklanır ve kullanıcıya bildirilir', async () => {
  const corrupt = '{"debts":[{"id":"d1","name":"Kre';
  const app = await openApp(env, { seedRaw: corrupt });
  assert.deepEqual(app.errors, []);
  assert.match(await app.page.textContent('#dataNotices'), /okunamadı/);
  await app.page.evaluate(() => { openForm('expense'); });
  await app.page.fill('#recordForm input[name=name]', 'Kahve');
  await app.page.fill('#recordForm input[name=amount]', '85');
  await app.page.click('#recordForm button[type=submit]');
  const rec = await app.page.evaluate(() => BDStore.getRecovery());
  assert.equal(rec.length, 1);
  assert.equal(rec[0].text, corrupt);
  assert.equal(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), corrupt);
  const dl = await downloadText(app.page, '#dataNotices [data-download="recovery"]');
  assert.equal(dl.text, corrupt);
  await app.context.close();
});

test('#6 IndexedDB\'deki veri bozulursa da kurtarma kopyası alınır', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [good] }) });
  await writeIdb(app.page, 'data', 'bozuk{');
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal((await app.page.evaluate(() => BDStore.getRecovery()))[0].text, 'bozuk{');
  assert.match(await app.page.textContent('#dataNotices'), /okunamadı/);
  await app.context.close();
});

