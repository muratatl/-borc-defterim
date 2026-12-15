'use strict';
// Denetim #13: ödeme, yapıldığı aya değil VADESİNİN ayına sayılır.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DEC1 = '2026-12-01T10:00:00+03:00';
const loan = (extra = {}) => ({ id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 12000, remaining: 10000, recurring: true, monthly: 1000, day: 25, installments: 10, status: 'active', ...extra });
const octPaid = { id: 'p0', name: 'Kredi', amount: 1000, date: '2026-10-25', type: 'debt', sourceId: 'd1', dueMonth: '2026-10', balanceBefore: 11000, balanceAfter: 10000 };

test('Kasım taksiti 1 Aralık\'ta ödenince Kasım ödendi, Aralık bekliyor sayılır', async () => {
  const app = await openApp(env, { date: DEC1, seed: baseData({ debts: [loan({ startDate: '2026-10-25' })], payments: [octPaid] }), dialogs: ['1000'] });
  await app.page.evaluate(() => pay('debt', 'd1'));
  const s = await app.stored();
  const p = s.payments.find(x => x.id !== 'p0');
  assert.equal(p.date, '2026-12-01');
  assert.equal(p.dueMonth, '2026-11');
  assert.equal(p.dueDate, '2026-11-25');
  const r = await app.page.evaluate(() => ({
    nov: monthSummary(2026, 10).remainingDebt, dec: monthSummary(2026, 11).remainingDebt,
    novStatus: calendarPaymentStatus(monthSummary(2026, 10).debtItems[0]).state,
    decStatus: calendarPaymentStatus(monthSummary(2026, 11).debtItems[0]).state,
    header: document.getElementById('monthPaid').textContent }));
  assert.deepEqual(r, { nov: 0, dec: 1000, novStatus: 'paid', decStatus: 'pending', header: '₺0,00' });
  await app.context.close();
});

test('takvim/yaklaşan kartından yapılan ödeme o kartın vadesine bağlanır', async () => {
  const app = await openApp(env, { date: DEC1, seed: baseData({ debts: [loan({ startDate: '2026-10-25' })], payments: [octPaid] }), dialogs: ['1000'] });
  await app.page.evaluate(() => pay('debt', 'd1', '2026-12'));
  const p = (await app.stored()).payments.find(x => x.id !== 'p0');
  assert.equal(p.dueMonth, '2026-12');
  await app.context.close();
});

test('başlangıç tarihi olmayan borçta varsayılan vade içinde bulunulan aydır', async () => {
  const app = await openApp(env, { date: DEC1, seed: baseData({ debts: [loan()] }), dialogs: ['1000'] });
  await app.page.evaluate(() => pay('debt', 'd1'));
  assert.equal((await app.stored()).payments[0].dueMonth, '2026-12');
  await app.context.close();
});

test('vade ayı olmayan eski ödeme kaydı ödeme tarihinin ayına sayılmaya devam eder', async () => {
  const old = { ...octPaid, dueMonth: undefined, date: '2026-11-03' };
  const app = await openApp(env, { date: DEC1, seed: baseData({ debts: [loan()], payments: [old] }) });
  assert.equal(await app.page.evaluate(() => monthSummary(2026, 10).paidDebt), 1000);
  await app.context.close();
});
