'use strict';
// Denetim #13: ödeme tarihi elle seçilebilir (varsayılan bugün), borçta vade seçilebilir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, payViaForm } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const DEC10 = '2026-12-10T10:00:00+03:00';
const loan = { id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 12000, remaining: 10000, recurring: true, monthly: 1000, day: 25, installments: 10, status: 'active' };

test('ödeme formu açılır; tarih varsayılanı bugün, tutar varsayılanı aylık taksit', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await app.page.evaluate(() => pay('debt', 'd1'));
  await app.page.waitForSelector('#modal.show');
  assert.equal(await app.page.inputValue('#recordForm input[name=date]'), '2026-12-10');
  assert.equal(await app.page.inputValue('#recordForm input[name=amount]'), '1000');
  assert.equal(await app.page.inputValue('#recordForm select[name=due]'), '2026-12');
  await app.context.close();
});

test('seçilen ödeme tarihi ve vade kaydedilir; Türkçe tutar biçimi kabul edilir', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1.000,00', date: '2026-11-27', due: '2026-11' });
  assert.deepEqual(app.errors, []);
  const s = await app.stored();
  assert.equal(s.payments.length, 1);
  assert.deepEqual([s.payments[0].amount, s.payments[0].date, s.payments[0].dueMonth], [1000, '2026-11-27', '2026-11']);
  assert.equal(s.debts[0].remaining, 9000);
  assert.equal(await app.page.isVisible('#modal.show'), false);
  await app.context.close();
});

test('geçersiz tutar kaydedilmez ve form açık kalır', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }) });
  await payViaForm(app.page, 'debt', 'd1', { amount: 'abc' });
  assert.equal((await app.stored()).payments.length, 0);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  await app.context.close();
});

test('kart ödemesinde de tarih seçilebilir', async () => {
  const card = { id: 'c1', name: 'Kart', limit: 10000, availableLimit: 4000, amount: 6000, status: 'active' };
  const app = await openApp(env, { date: DEC10, seed: baseData({ cards: [card] }) });
  await payViaForm(app.page, 'card', 'c1', { amount: '2000', date: '2026-12-08' });
  const s = await app.stored();
  assert.deepEqual([s.payments[0].date, s.cards[0].amount], ['2026-12-08', 4000]);
  await app.context.close();
});

test('gelecek tarihli ödemede uyarı çıkar; vazgeçilirse kaydedilmez, form açık kalır', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }), dialogs: [false] });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-20' });
  assert.ok(app.dialogLog.some(m => m.includes('Bu tarih ileride, emin misin?')), JSON.stringify(app.dialogLog));
  assert.equal((await app.stored()).payments.length, 0);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  await app.context.close();
});

test('gelecek tarihli ödeme onaylanırsa kaydedilir; bugünkü tarih uyarı vermez', async () => {
  const app = await openApp(env, { date: DEC10, seed: baseData({ debts: [loan] }), dialogs: [true] });
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-20' });
  assert.equal((await app.stored()).payments[0].date, '2026-12-20');
  await payViaForm(app.page, 'debt', 'd1', { amount: '1000', date: '2026-12-10' });
  assert.equal(app.dialogLog.length, 1);
  assert.equal((await app.stored()).payments.length, 2);
  await app.context.close();
});
