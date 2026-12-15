'use strict';
// Denetim #13: ödeme tarihi (iş günü kaydırması sonrası) vadeden sonraysa geç ödeme
// olarak işaretlenir; her borçta geç ödeme sayısı görünür.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, payViaForm } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DEC10 = '2026-12-10T10:00:00+03:00';
// 28 Kasım 2026 Cumartesi -> vade 30 Kasım 2026 Pazartesi
const loan = { id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 12000, remaining: 10000, recurring: true, monthly: 1000, day: 28, installments: 10, status: 'active' };
const counter = page => page.evaluate(() => { switchTab('debts'); return [...document.querySelectorAll('#debtList .item')].map(x => (x.textContent.match(/Geç ödeme sayısı: (\d+)/) || [])[1]); });

test('kaydırılmış vade gününde yapılan ödeme geç sayılmaz', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-11-30', due: '2026-11' });
  const p = (await app.stored()).payments[0];
  assert.deepEqual([p.dueDate, p.late], ['2026-11-30', false]);
  assert.deepEqual(await counter(app.page), ['0']);
  await app.context.close();
});

test('vadeden sonra yapılan ödeme geç ödeme olarak işaretlenir ve sayaç artar', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-01', due: '2026-11' });
  const p = (await app.stored()).payments[0];
  assert.equal(p.late, true);
  assert.deepEqual(await counter(app.page), ['1']);
  const history = await app.page.evaluate(() => { switchTab('history'); return document.getElementById('historyList').textContent; });
  assert.match(history, /Geç ödeme/);
  await app.context.close();
});

test('vadesinden önce yapılan ödeme geç sayılmaz', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-10', due: '2026-12' });
  assert.equal((await app.stored()).payments[0].late, false);
  await app.context.close();
});

test('aynı taksit iki kısmi geç ödemeyle kapanırsa sayaç 1, başka geç taksitle 2 olur', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: '400', date: '2026-12-01', due: '2026-11' });
  await payViaForm(app.page, 'debt', 'd1', { amount: '600', date: '2026-12-02', due: '2026-11' });
  assert.deepEqual(await counter(app.page), ['1']);
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-03', due: '2026-10' });
  assert.deepEqual(await counter(app.page), ['2']);
  await app.context.close();
});
