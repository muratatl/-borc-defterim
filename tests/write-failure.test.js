'use strict';
// Tur 3 #7: yazma hatası (kota dolu vb.) – işlem yarım kalmaz, bellek ile depo tutarlı kalır.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const good = { id: 'd1', name: 'Kredi', category: 'Diğer', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' };

test('#7 yazma hatasında form açık kalır, bellekteki veri geri alınır ve net hata gösterilir', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [good] }) });
  await app.page.evaluate(() => { const a = BDStore._adapter; window.__put = a.put; a.put = () => Promise.reject(new DOMException('Kota doldu', 'QuotaExceededError')); });
  await app.page.evaluate(() => openForm('expense'));
  await app.page.fill('#recordForm input[name=name]', 'Kahve');
  await app.page.fill('#recordForm input[name=amount]', '85');
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForTimeout(150);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  assert.equal(await app.page.evaluate(() => data.expenses.length), 0);
  assert.match(await app.page.textContent('#dataNotices'), /kaydedilemedi/i);
  assert.match(await app.page.textContent('#dataNotices'), /depolama alanı dolu/i);
  // Yer açılınca aynı form tekrar gönderilebilir
  await app.page.evaluate(() => { BDStore._adapter.put = window.__put; });
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForTimeout(150);
  assert.equal(await app.page.isVisible('#modal.show'), false);
  assert.equal((await app.stored()).expenses.length, 1);
  await app.context.close();
});

test('#7 ödeme kaydında yazma hatası: bakiye değişmez, ödeme eklenmez', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [good] }) });
  await app.page.evaluate(() => { BDStore._adapter.put = () => Promise.reject(new DOMException('Kota doldu', 'QuotaExceededError')); });
  await app.page.evaluate(() => pay('debt', 'd1'));
  await app.page.fill('#recordForm input[name=amount]', '100');
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForTimeout(150);
  assert.deepEqual(await app.page.evaluate(() => [data.payments.length, data.debts[0].remaining]), [0, 750]);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  await app.context.close();
});
