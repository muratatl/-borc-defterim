'use strict';
// Denetim #1: kart ödemesi pay() içinde tanımsız `math` yüzünden çöküyordu.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, payViaForm } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const card = { id: 'c1', name: 'Test Kart', limit: 10000, availableLimit: 4000, amount: 6000, statementAmount: 3000, minimum: 600, cutDate: '2026-12-01', dueDate: '2026-12-11', status: 'active' };

test('kart ödemesi arayüzden yapılır, bakiye düşer ve kalıcı kaydedilir', async () => {
  const app = await openApp(env, { seed: baseData({ cards: [card] }) });
  await app.page.click('button[data-tab="cards"]');
  await app.page.click('#cardList button.primary');
  await app.page.fill('#recordForm input[name=amount]', '2.000');
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForTimeout(100);
  assert.deepEqual(app.errors, []);
  const s = await app.stored();
  assert.equal(s.payments.length, 1);
  assert.equal(s.payments[0].amount, 2000);
  assert.equal(s.payments[0].type, 'card');
  assert.equal(s.cards[0].amount, 4000);
  assert.equal(s.cards[0].availableLimit, 6000);
  assert.equal(s.cards[0].statementAmount, 1000);
  assert.equal(s.cards[0].status, 'active');
  await app.context.close();
});

test('kart bakiyesinin tamamı ödenince kart kapanır, fazlası alacak olarak tutulur', async () => {
  const app = await openApp(env, { seed: baseData({ cards: [card] }) });
  await payViaForm(app.page, 'card', 'c1', { amount: '6500' });
  assert.deepEqual(app.errors, []);
  const s = await app.stored();
  assert.equal(s.cards[0].amount, 0);
  assert.equal(s.cards[0].availableLimit, 10000);
  assert.equal(s.cards[0].creditBalance, 500);
  assert.equal(s.cards[0].status, 'paid');
  assert.equal(s.payments[0].amount, 6500);
  await app.context.close();
});
