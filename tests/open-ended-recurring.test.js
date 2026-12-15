'use strict';
// Denetim #10: süresiz düzenli ödeme (taksit=0, ör. kira) ilk ödemede kapanıyor
// ve sonraki aylardan kayboluyordu. Karar: kayıt kapanmaz, kalan tutar değişmez;
// ödeme yalnızca ilgili ayı "ödendi" yapar.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NOW = '2026-12-15T10:00:00+03:00';
const rent = { id: 'k1', name: 'Kira', category: 'Kira', amount: 5000, remaining: 5000, recurring: true, monthly: 5000, day: 5, installments: 0, status: 'active' };

test('kira ödemesi kaydı kapatmaz, kalan tutar değişmez, sonraki ay yine bekler', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [rent] }), dialogs: ['5000'] });
  await app.page.evaluate(() => pay('debt', 'k1'));
  assert.deepEqual(app.errors, []);
  const s = await app.stored();
  assert.equal(s.debts[0].status, 'active');
  assert.equal(s.debts[0].remaining, 5000);
  assert.equal(s.payments.length, 1);
  const r = await app.page.evaluate(() => ({ dec: monthSummary(2026, 11).remainingDebt, jan: monthSummary(2027, 0).remainingDebt, janPlanned: monthSummary(2027, 0).plannedDebt }));
  assert.deepEqual(r, { dec: 0, jan: 5000, janPlanned: 5000 });
  await app.context.close();
});

test('süresiz kayıtta aylık tutardan büyük ödeme kalan tutara göre kırpılmaz', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [{ ...rent, remaining: 1000, amount: 1000 }] }), dialogs: ['5000'] });
  await app.page.evaluate(() => pay('debt', 'k1'));
  const s = await app.stored();
  assert.equal(s.payments[0].amount, 5000);
  assert.equal(s.debts[0].remaining, 1000);
  assert.equal(s.debts[0].status, 'active');
  await app.context.close();
});

test('süresiz kayıttaki ödeme silinince kalan tutar ve durum değişmez', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [rent] }), dialogs: ['5000', true] });
  await app.page.evaluate(() => pay('debt', 'k1'));
  const id = (await app.stored()).payments[0].id;
  await app.page.evaluate(id => deletePayment(id), id);
  const s = await app.stored();
  assert.equal(s.payments.length, 0);
  assert.equal(s.debts[0].remaining, 5000);
  assert.equal(s.debts[0].status, 'active');
  await app.context.close();
});

test('taksitli kredide (taksit>0) son ödeme kaydı hâlâ kapatır', async () => {
  const loan = { id: 'l1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 2000, remaining: 1000, recurring: true, monthly: 1000, day: 5, installments: 1, status: 'active' };
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan] }), dialogs: ['1000'] });
  await app.page.evaluate(() => pay('debt', 'l1'));
  const s = await app.stored();
  assert.equal(s.debts[0].status, 'paid');
  assert.equal(s.debts[0].remaining, 0);
  await app.context.close();
});

test('taksitli kredinin kapanmasına yol açan son ödeme silinince bakiye geri gelir', async () => {
  const loan = { id: 'l1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 2000, remaining: 1000, recurring: true, monthly: 1000, day: 5, installments: 1, status: 'active' };
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan] }), dialogs: ['1000', true] });
  await app.page.evaluate(() => pay('debt', 'l1'));
  const id = (await app.stored()).payments[0].id;
  await app.page.evaluate(id => deletePayment(id), id);
  const s = await app.stored();
  assert.equal(s.debts[0].remaining, 1000);
  assert.equal(s.debts[0].status, 'active');
  assert.equal(s.debts[0].installments, 1);
  await app.context.close();
});
