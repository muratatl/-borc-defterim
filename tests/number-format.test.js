'use strict';
// Tur 5 temizlik: type=number alanlarında Türkçe biçim sorunu. Ondalıklı/para alanları metin + inputmode=decimal;
// "45.000,50", "3,50" kabul edilir. Yalnızca tam sayı alanları (gün, taksit) type=number kalır. Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const INTEGER_FIELDS = ['day', 'installments', 'instCur', 'instTot'];

test('para/ondalık alanları type=number değildir; yalnızca tam sayı alanları kalır', async () => {
  const app = await openApp(env, { seed: baseData() });
  const collect = () => [...document.querySelectorAll('input[type=number]')].map(e => e.name || e.dataset.stmtField || e.id);
  const found = new Set(await app.page.evaluate(collect));
  for (const t of ['debt', 'card', 'expense', 'subscription']) {
    await app.page.evaluate(t => openForm(t), t);
    for (const n of await app.page.evaluate(collect)) found.add(n);
  }
  assert.deepEqual([...found].filter(n => !INTEGER_FIELDS.includes(n)), []);
  for (const id of ['monthlyIncome', 'simExtra']) {
    assert.equal(await app.page.$eval('#' + id, e => e.type + '/' + e.inputMode), 'text/decimal', id);
  }
  await app.context.close();
});

test('aylık gelir Türkçe biçimle kaydedilir; geçersiz değer reddedilir ve eski değer geri gelir', async () => {
  const app = await openApp(env, { seed: baseData({ settings: { r3: true, r1: true, r0: true, expenseLimits: {}, monthlyIncome: 30000 } }) });
  await app.page.evaluate(() => switchTab('settings'));
  assert.equal(await app.page.inputValue('#monthlyIncome'), '30000');
  const set = v => app.page.evaluate(v => { const e = document.getElementById('monthlyIncome'); e.value = v; e.onchange(); }, v);
  await set('45.000,50');
  await app.page.waitForFunction(() => data.settings.monthlyIncome === 45000.5);
  assert.equal((await app.stored()).settings.monthlyIncome, 45000.5);
  for (const bad of ['abc', '-5', '1e400']) {
    await set(bad);
    await app.page.waitForTimeout(50);
    assert.equal(await app.page.evaluate(() => data.settings.monthlyIncome), 45000.5, bad);
    assert.match(await app.page.textContent('#toast'), /gelir/i, bad);
    assert.equal(await app.page.inputValue('#monthlyIncome'), '45000,50', bad);
  }
  await set('');
  await app.page.waitForFunction(() => data.settings.monthlyIncome === 0);
  await app.context.close();
});

test('simülatör ekstra ödemesi "3.000" ve "3000" için aynı sonucu verir; "1e400" reddedilir', async () => {
  const debt = { id: 'd1', name: 'Örnek kredi', category: 'Kredi', amount: 20000, remaining: 20000, recurring: true, monthly: 1000, day: 5, installments: 20, rate: 2, status: 'active' };
  const app = await openApp(env, { seed: baseData({ debts: [debt] }), date: '2026-12-15T10:00:00Z' });
  const run = v => app.page.evaluate(v => { document.getElementById('simExtra').value = v; runDebtSimulation(); return document.getElementById('simResult').textContent; }, v);
  const a = await run('3000'), b = await run('3.000'), c = await run('3.000,00');
  assert.equal(b, a);
  assert.equal(c, a);
  assert.match(await run('1e400'), /geçerli bir tutar/);
  await app.context.close();
});

test('faiz oranı "3,50" kabul edilir; negatif, 100\'den büyük ve 1e400 reddedilir', async () => {
  const app = await openApp(env, { seed: baseData() });
  const submit = async vals => {
    for (const [k, v] of Object.entries(vals)) await app.page.fill(`#recordForm [name=${k}]`, v);
    await app.page.evaluate(() => document.getElementById('toast').classList.remove('show'));
    await app.page.click('#recordForm button[type=submit]');
    await app.page.waitForTimeout(80);
  };
  await app.page.evaluate(() => openForm('debt'));
  for (const bad of ['-1', '150', '1e400', 'abc']) {
    await submit({ name: 'Örnek', amount: '1000', rate: bad });
    assert.equal(await app.page.evaluate(() => data.debts.length), 0, bad);
    assert.match(await app.page.textContent('#toast'), /faiz/i, bad);
  }
  await submit({ rate: '3,50' });
  await app.page.waitForFunction(() => data.debts.length === 1);
  assert.equal(await app.page.evaluate(() => data.debts[0].rate), 3.5);
  await app.page.evaluate(() => openForm('card'));
  await submit({ name: 'Örnek kart', dueDate: '2027-01-05', rate: '4,25' });
  await app.page.waitForFunction(() => data.cards.length === 1);
  assert.equal(await app.page.evaluate(() => data.cards[0].rate), 4.25);
  await app.page.evaluate(() => editDebt(data.debts[0].id));
  assert.equal(await app.page.inputValue('#recordForm [name=rate]'), '3,5');
  await app.context.close();
});
