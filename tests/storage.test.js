'use strict';
// Tur 3: tek depolama modülü (IndexedDB) ve localStorage'dan güvenli taşıma.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const legacy = baseData({ debts: [{ id: 'd1', name: 'Eski borç', category: 'Diğer', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }] });

test('eski localStorage verisi ilk açılışta IndexedDB\'ye taşınır; localStorage kopyası silinmez', async () => {
  const app = await openApp(env, { seed: legacy });
  assert.match(await app.page.textContent('#totalDebt'), /750/);
  const s = await app.stored();
  assert.equal(s.debts[0].name, 'Eski borç');
  assert.equal(s.schemaVersion, await app.page.evaluate(() => BDSchema.SCHEMA_VERSION));
  assert.equal(s.app, 'borc-defterim');
  assert.equal(await app.idb('legacy-localStorage'), JSON.stringify(legacy));
  assert.equal(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), JSON.stringify(legacy));
  assert.equal(await app.page.evaluate(() => BDStore.adapterName), 'indexeddb');
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('değişiklikler IndexedDB\'ye yazılır, localStorage\'daki eski veri olduğu gibi kalır, yeniden açılışta korunur', async () => {
  const app = await openApp(env, { seed: legacy });
  await app.page.evaluate(() => openForm('expense'));
  await app.page.fill('#recordForm input[name=name]', 'Kahve');
  await app.page.fill('#recordForm input[name=amount]', '85');
  await app.page.click('#recordForm button[type=submit]');
  assert.equal((await app.stored()).expenses.length, 1);
  assert.equal(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), JSON.stringify(legacy));
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await app.page.evaluate(() => data.expenses.length), 1);
  assert.match(await app.page.textContent('#totalDebt'), /750/);
  await app.context.close();
});

test('IndexedDB kullanılamazsa uygulama localStorage adaptörüyle çalışır', async () => {
  const context = await env.browser.newContext({ serviceWorkers: 'block' });
  await context.route(url => !url.href.startsWith(env.origin), r => r.abort());
  await context.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { value: undefined }); });
  const page = await context.newPage();
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await page.evaluate(() => BDStore.adapterName), 'localstorage');
  await page.evaluate(() => { data.expenses.push({ id: 'e1', name: 'X', amount: 5, date: '2026-12-01', category: 'Market' }); return save(); });
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('bd_store:data'))).expenses.length, 1);
  await context.close();
});

test('uygulama kodu finansal veriyi doğrudan localStorage\'a yazmaz', async () => {
  const fs = require('fs');
  const html = fs.readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.equal((html.match(/localStorage\./g) || []).length, 0, 'index.html içinde localStorage kullanımı kalmamalı');
});
