'use strict';
// Denetim #12: 12 aylık yükte abonelikler iki kez sayılıyordu ve 365 günlük
// pencere (iki ucu dahil) aylık kalemleri 13 kez sayabiliyordu.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NOW = '2026-12-15T10:00:00+03:00';
const totals = page => page.evaluate(() => [...document.querySelectorAll('#annualLoadSummary .val')].map(x => x.textContent));

test('ayda 100 TL abonelik 12 aylık yükte 1.200 TL sayılır', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ subscriptions: [{ id: 's1', name: 'Video', amount: 100, frequency: 'monthly', nextDate: '2026-12-15', category: 'Video', status: 'active' }] }) });
  const [total, avg] = await totals(app.page);
  assert.equal(total, '₺1.200,00');
  assert.equal(avg, '₺100,00');
  const rows = await app.page.evaluate(() => [...document.querySelectorAll('#annualLoadBreakdown .category-top > span')].map(x => x.textContent));
  assert.deepEqual(rows, ['Abonelikler']);
  await app.context.close();
});

test('vadesi bugüne denk gelen aylık borç 12 aylık yükte 12 kez sayılır', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({
    debts: [{ id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 100000, remaining: 100000, recurring: true, monthly: 500, day: 15, installments: 0, status: 'active' }],
    subscriptions: [{ id: 's1', name: 'Video', amount: 100, frequency: 'monthly', nextDate: '2026-12-15', status: 'active' }] }) });
  const [total] = await totals(app.page);
  assert.equal(total, '₺7.200,00');
  await app.context.close();
});

test('3 ayda bir abonelik 12 aylık yükte 4 kez sayılır', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ subscriptions: [{ id: 's1', name: 'Bulut', amount: 300, frequency: 'quarterly', nextDate: '2027-01-10', status: 'active' }] }) });
  const [total] = await totals(app.page);
  assert.equal(total, '₺1.200,00');
  await app.context.close();
});
