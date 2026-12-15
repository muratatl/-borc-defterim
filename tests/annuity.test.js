'use strict';
// Denetim #24: taksitli kredide "kalan borç" = kalan taksitlerin toplamı (faiz dahil).
// Faiz kalan borca ikinci kez eklenmez. Faiz oranı girilirse eşit taksitli (annuity)
// plana göre her taksitin anapara ve faiz payı ayrılır. Oran yoksa davranış aynı kalır.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NOW = '2026-12-15T10:00:00+03:00';
const loan = (extra = {}) => ({ id: 'd1', name: 'Kredi', category: 'İhtiyaç kredisi', amount: 12000, remaining: 12000, recurring: true, monthly: 1000, day: 5, installments: 12, rate: 2, status: 'active', ...extra });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, `${msg}: ${a} != ${b}`);

test('annuity planı: 12 x 1.000 TL, aylık %2 → anapara 10.575,34 TL, faiz 1.424,66 TL', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan()] }) });
  const r = await app.page.evaluate(() => annuitySchedule(data.debts[0]));
  assert.equal(r.rows.length, 12);
  near(r.principal, 10575.34, 'anapara');
  near(r.interest, 1424.66, 'faiz');
  near(r.rows[0].interest, 211.51, 'ilk faiz');
  near(r.rows[0].principal, 788.49, 'ilk anapara');
  near(r.rows[11].balance, 0, 'son kalan');
  for (const x of r.rows) near(x.principal + x.interest, x.payment, 'taksit toplamı');
  await app.context.close();
});

test('kalan borç tam taksite bölünmüyorsa son taksit kalan tutar olur', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan({ remaining: 11500 })] }) });
  const r = await app.page.evaluate(() => annuitySchedule(data.debts[0]));
  near(r.rows[11].payment, 500, 'son taksit');
  near(r.principal + r.interest, 11500, 'toplam');
  await app.context.close();
});

test('borç listesinde anapara/faiz dağılımı gösterilir; oran yoksa gösterilmez', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan(), loan({ id: 'd2', name: 'Faizsiz', rate: 0 })] }) });
  const items = await app.page.evaluate(() => { switchTab('debts'); return [...document.querySelectorAll('#debtList .item')].map(x => ({ text: x.textContent, rows: x.querySelectorAll('table tbody tr').length })); });
  const withRate = items.find(x => x.text.includes('Kredi') && !x.text.includes('Faizsiz'));
  const noRate = items.find(x => x.text.includes('Faizsiz'));
  assert.match(withRate.text, /Kalan anapara/);
  assert.equal(withRate.rows, 12);
  assert.doesNotMatch(noRate.text, /Kalan anapara/);
  assert.equal(noRate.rows, 0);
  await app.context.close();
});

test('simülasyon taksitli kredide faizi ikinci kez eklemez', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan()] }) });
  const r = await app.page.evaluate(() => simulateDebtPlan(0, 'snowball'));
  assert.equal(r.months, 12);
  near(r.interest, 1424.66, 'simülasyon faizi');
  await app.context.close();
});

test('faiz oranı girilmemiş taksitli kredide simülasyon değişmez', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan({ rate: 0 })] }) });
  const r = await app.page.evaluate(() => simulateDebtPlan(0, 'snowball'));
  assert.deepEqual([r.months, r.interest, r.done], [12, 0, true]);
  await app.context.close();
});

test('taksitsiz borçta faiz davranışı değişmez', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [loan({ installments: 0, remaining: 10000 })] }) });
  const r = await app.page.evaluate(() => simulateDebtPlan(0, 'snowball'));
  // Değer mevcut koddan alındı (faiz kalan borca eklenir).
  assert.deepEqual([r.months, Math.round(r.interest * 100) / 100], [12, 1270.33]);
  await app.context.close();
});
