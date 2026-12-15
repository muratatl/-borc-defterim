'use strict';
// Ekstre turu: kartın tam numarası saklanmaz (yalnızca son 4 hane); ekstre koleksiyonu uygulamada boş liste olarak var.
// Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const v2 = { app: 'borc-defterim', schemaVersion: 2, debts: [], payments: [], subscriptions: [], expenses: [], snapshots: [],
  cards: [{ id: 'c1', name: 'Örnek Kart • 9876', cardNo: '4000 12** **** 9876', amount: 100, limit: 1000, status: 'active' }],
  settings: { r3: true, r1: true, r0: true, expenseLimits: {}, monthlyIncome: 0 } };

test('eski veride tam kart numarası açılışta son 4 haneye iner ve depoda tam numara kalmaz', async () => {
  const app = await openApp(env, { seed: v2 });
  await app.page.waitForFunction(() => typeof dataReady !== 'undefined' && dataReady);
  const s = await app.stored();
  assert.equal(s.schemaVersion, 3);
  assert.equal(s.cards[0].last4, '9876');
  assert.equal(s.cards[0].cardNo, undefined);
  assert.ok(!JSON.stringify(s).includes('4000'), 'tam numaranın başı depoda olmamalı');
  assert.deepEqual(await app.page.evaluate(() => data.statements), []);
  await app.context.close();
});

test('tüm kayıtları sil sonrası ekstre koleksiyonu boş liste olur', async () => {
  const app = await openApp(env, { seed: { ...v2, statements: [{ id: 's1', cardId: 'c1', last4: '9876', source: 'manual' }] } });
  await app.page.waitForFunction(() => typeof dataReady !== 'undefined' && dataReady);
  assert.equal(await app.page.evaluate(() => data.statements.length), 1);
  assert.equal(await app.page.evaluate(() => hasLocalRecords({ statements: [{ id: 'x' }] })), true);
  await app.page.evaluate(() => wipeAllData());
  assert.deepEqual((await app.stored()).statements, []);
  await app.context.close();
});
