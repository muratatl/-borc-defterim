'use strict';
// Denetim #26: vadesi geçmiş, ödenmemiş taksitler "Gecikmiş" olarak listelenir.
// Karar: düzenli borçta isteğe bağlı "İlk taksit tarihi" varsa o tarihten beri,
// yoksa yalnızca içinde bulunulan ayın vadesi geçmiş taksiti gösterilir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, payViaForm } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DEC15 = '2026-12-15T10:00:00+03:00';
const loan = (extra = {}) => ({ id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 20000, remaining: 10000, recurring: true, monthly: 1000, day: 5, installments: 10, status: 'active', ...extra });
const overdue = page => page.evaluate(() => [...document.querySelectorAll('#upcoming .item')].filter(x => /Gecikmiş/.test(x.textContent)).map(x => (x.textContent.match(/(\d+ \S+ \d{4})/) || [])[1]));

test('başlangıç tarihi yoksa yalnızca bu ayın geçmiş vadesi gecikmiş görünür', async () => {
  const app = await openApp(env, { date: DEC15, seed: baseData({ debts: [loan()] }) });
  assert.deepEqual(await overdue(app.page), ['7 Ara 2026']); // 5 Aralık Cumartesi -> 7 Aralık
  await app.context.close();
});

test('ilk taksit tarihi varsa o tarihten beri ödenmeyen vadeler gecikmiş görünür', async () => {
  const app = await openApp(env, { date: DEC15, seed: baseData({ debts: [loan({ startDate: '2026-10-05' })] }) });
  assert.deepEqual(await overdue(app.page), ['5 Eki 2026', '5 Kas 2026', '7 Ara 2026']);
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-15', due: '2026-11' });
  assert.deepEqual(await overdue(app.page), ['5 Eki 2026', '7 Ara 2026']);
  await app.context.close();
});

test('vadesi gelmemiş taksit ve vadesi geçmiş tek seferlik borç doğru sınıflanır', async () => {
  const app = await openApp(env, { date: DEC15, seed: baseData({ debts: [
    loan({ day: 25 }),
    { id: 'o1', name: 'Senet', amount: 700, remaining: 700, recurring: false, dueDate: '2026-12-01', status: 'active' }] }) });
  assert.deepEqual(await overdue(app.page), ['1 Ara 2026']);
  await app.context.close();
});

test('borç formunda isteğe bağlı ilk taksit tarihi kaydedilir', async () => {
  const app = await openApp(env, { date: DEC15, seed: baseData({ debts: [loan()] }) });
  await app.page.evaluate(() => editDebt('d1'));
  await app.page.fill('#recordForm input[name=startDate]', '2026-09-05');
  await app.page.click('#recordForm button[type=submit]');
  assert.equal((await app.stored()).debts[0].startDate, '2026-09-05');
  await app.context.close();
});
