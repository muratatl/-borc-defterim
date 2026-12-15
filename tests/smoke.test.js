'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('uygulama boş veriyle hatasız açılır', async () => {
  const app = await openApp(env);
  assert.equal(await app.page.textContent('#totalDebt'), '₺0,00');
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('tohumlanan yerel veri ekranda görünür', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [{ id: 'd1', name: 'Test borcu', category: 'Diğer', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }] }) });
  assert.match(await app.page.textContent('#totalDebt'), /750/);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});
