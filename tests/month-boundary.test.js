'use strict';
// Denetim #11: iş günü kaydırması vadeyi sonraki aya taşıyınca ödeme her iki
// ayın özetinden de düşüyordu (31'inde ödenen borç Ocak ve Şubat 2027'de yoktu).
// Kural: kalem asıl vadesinin ayına sayılır; gösterilen tarih kaydırılmış tarihtir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('ayın 31\'inde ödenen düzenli borç her ay bir kez özete girer', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [{ id: 'x', name: 'Kredi', category: 'Kredi', amount: 99999, remaining: 99999, recurring: true, monthly: 100, day: 31, installments: 0, status: 'active' }] }) });
  const r = await app.page.evaluate(() => [[2027, 0], [2027, 1], [2027, 2]].map(([y, m]) => { const s = monthSummary(y, m); return { n: s.debtItems.length, planned: s.plannedDebt, date: s.debtItems[0]?.date, original: s.debtItems[0]?.originalDate }; }));
  // 31 Ocak 2027 Pazar -> 1 Şubat; 28 Şubat 2027 Pazar -> 1 Mart; 31 Mart 2027 Çarşamba
  assert.deepEqual(r, [
    { n: 1, planned: 100, date: '2027-02-01', original: '2027-01-31' },
    { n: 1, planned: 100, date: '2027-03-01', original: '2027-02-28' },
    { n: 1, planned: 100, date: '2027-03-31', original: '2027-03-31' }]);
  await app.context.close();
});

test('ay sonuna düşen tek seferlik borç ve abonelik vadesinin ayında sayılır', async () => {
  const app = await openApp(env, { seed: baseData({
    debts: [{ id: 'o', name: 'Senet', amount: 700, remaining: 700, recurring: false, dueDate: '2027-01-31', status: 'active' }],
    subscriptions: [{ id: 's', name: 'Bulut', amount: 50, frequency: 'monthly', nextDate: '2027-01-31', status: 'active' }] }) });
  const r = await app.page.evaluate(() => [[2027, 0], [2027, 1]].map(([y, m]) => { const s = monthSummary(y, m); return [s.plannedDebt, s.subscriptionsDue]; }));
  assert.deepEqual(r, [[700, 50], [0, 50]]);
  await app.context.close();
});
