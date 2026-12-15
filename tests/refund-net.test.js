'use strict';
// Ekstre turu: iade kayıtları (refund:true, pozitif tutar) aylık toplamdan, kategori dağılımından ve bütçe limitinden düşülür.
// Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const seed = baseData({
  expenses: [
    { id: 'e1', name: 'Örnek Market', amount: 300, category: 'Market', date: '2026-12-03' },
    { id: 'e2', name: 'Örnek Market iade', amount: 100, category: 'Market', date: '2026-12-05', refund: true },
    { id: 'e3', name: 'Örnek Giyim iade', amount: 50, category: 'Giyim', date: '2026-12-06', refund: true },
    { id: 'e4', name: 'Geçen ay', amount: 400, category: 'Market', date: '2026-11-10' }
  ],
  settings: { r3: true, r1: true, r0: true, expenseLimits: { Market: 250 }, monthlyIncome: 1000 }
});
const num = s => Number(String(s).replace(/[^\d,-]/g, '').replace(',', '.'));

test('iade aylık harcama toplamından ve ay özetinden düşülür', async () => {
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00' });
  const r = await app.page.evaluate(() => { renderExpenses(); renderMonthlyInsights(); return { summary: document.querySelector('#expenseMonthSummary .val').textContent, month: monthSummary().expenses, insight: document.querySelector('#monthlyInsights .val').textContent }; });
  assert.equal(num(r.summary), 150);
  assert.equal(r.month, 150);
  assert.equal(num(r.insight), 150);
  await app.context.close();
});

test('iade kategori limitinden düşülür ve listede "− İade" olarak görünür', async () => {
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00' });
  const r = await app.page.evaluate(() => { renderExpenses(); return { limit: document.querySelector('#expenseLimits .category-top strong').textContent, list: document.getElementById('expenseList').textContent, donut: document.getElementById('expenseDonut').textContent }; });
  assert.match(r.limit, /^200,00\s*₺|₺\s*200,00/);
  assert.match(r.list, /Örnek Market iade[\s\S]*− İade/);
  assert.doesNotMatch(r.donut, /NaN|Infinity/);
  await app.context.close();
});

test('harcama formunda "İade" seçilebilir; düzenlemede ekstre bağı ve taksit korunur', async () => {
  const s2 = baseData({ expenses: [{ id: 'x1', name: 'Örnek Kalem', amount: 90, category: 'Market', date: '2026-12-02', statementId: 'st1', installment: { current: 2, total: 3 } }] });
  const app = await openApp(env, { seed: s2, date: '2026-12-15T10:00:00' });
  await app.page.evaluate(() => editExpense('x1'));
  await app.page.selectOption('select[name="refund"]', 'true');
  await app.page.click('#entryForm button[type="submit"], form button.primary[type="submit"]');
  await app.page.waitForFunction(() => data.expenses[0].refund === true);
  const e = (await app.stored()).expenses[0];
  assert.equal(e.refund, true);
  assert.equal(e.statementId, 'st1');
  assert.deepEqual(e.installment, { current: 2, total: 3 });
  assert.equal(await app.page.evaluate(() => monthSummary().expenses), -90);
  await app.context.close();
});
