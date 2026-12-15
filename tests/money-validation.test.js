'use strict';
// Tur 5 #25: formlarda para doğrulama. Kuruşa yuvarlama; negatif/NaN/Infinity/aşırı büyük (1e400 dahil) red;
// 0 TL borç sessizce "ödendi" olmaz. Türkçe biçim ("1.234,56", "99,90") kabul edilir. Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function submit(page, values) {
  for (const [name, value] of Object.entries(values)) {
    const sel = `#recordForm [name=${name}]`;
    if (await page.$eval(sel, e => e.tagName) === 'SELECT') await page.selectOption(sel, value);
    else await page.fill(sel, value);
  }
  await page.evaluate(() => document.getElementById('toast').classList.remove('show')); // önceki uyarı düğmeyi örtmesin
  await page.click('#recordForm button[type=submit]');
  await page.waitForTimeout(80);
}
const modalOpen = page => page.$eval('#modal', e => e.classList.contains('show'));

test('#25 harcama tutarı: negatif, sıfır, NaN, Infinity, 1e400 ve aşırı büyük değer reddedilir', async () => {
  const app = await openApp(env, { seed: baseData() });
  for (const bad of ['-5', '0', 'abc', 'Infinity', '1e400', '1e5', '5000000000', '12,5,3']) {
    await app.page.evaluate(() => openForm('expense'));
    await submit(app.page, { name: 'Örnek', amount: bad });
    assert.equal(await modalOpen(app.page), true, `"${bad}" için form açık kalmalı`);
    assert.match(await app.page.textContent('#toast'), /tutar/i, `"${bad}" için uyarı gösterilmeli`);
    assert.equal(await app.page.evaluate(() => data.expenses.length), 0, `"${bad}" kaydedilmemeli`);
  }
  assert.equal((await app.stored()).expenses.length, 0);
  await app.context.close();
});

test('#25 Türkçe biçim kabul edilir ve kuruşa yuvarlanır', async () => {
  const app = await openApp(env, { seed: baseData() });
  const cases = [['99,90', 99.9], ['1.234,567', 1234.57], ['1.500', 1500], ['₺ 2.000,05', 2000.05], ['0,004', null]];
  for (const [input, want] of cases) {
    await app.page.evaluate(() => openForm('expense'));
    await submit(app.page, { name: 'Örnek ' + input, amount: input });
    const last = await app.page.evaluate(n => data.expenses.find(x => x.name === n)?.amount ?? null, 'Örnek ' + input);
    assert.equal(last, want, `"${input}"`);
    if (want === null) {
      assert.equal(await modalOpen(app.page), true, 'kuruşa yuvarlanınca 0 olan tutar reddedilmeli');
      await app.page.click('#cancelModal');
    }
  }
  assert.equal(await app.page.$eval('#recordForm [name=amount]', e => e.type).catch(() => 'text'), 'text');
  await app.context.close();
});

test('#25 0 TL borç eklenemez; sessizce "ödendi" olarak kaydedilmez', async () => {
  const app = await openApp(env, { seed: baseData() });
  await app.page.evaluate(() => openForm('debt'));
  await submit(app.page, { name: 'Sıfır borç', amount: '0', remaining: '' });
  assert.equal(await modalOpen(app.page), true);
  assert.match(await app.page.textContent('#toast'), /sıfırdan büyük/i);
  assert.equal(await app.page.evaluate(() => data.debts.length), 0);
  await app.page.click('#cancelModal');
  await app.page.evaluate(() => openForm('debt'));
  await submit(app.page, { name: 'Büyük', amount: '1e400', remaining: '' });
  assert.equal(await app.page.evaluate(() => data.debts.length), 0);
  await app.context.close();
});

test('#25 kalan borcu 0 yapmak onay ister; reddedilirse kaydedilmez, onaylanırsa ödendi olur', async () => {
  const debt = { id: 'd1', name: 'Örnek kredi', category: 'Kredi', amount: 1000, remaining: 400, recurring: false, dueDate: '2027-01-10', status: 'active' };
  const app = await openApp(env, { seed: baseData({ debts: [debt] }), dialogs: [false, true] });
  await app.page.evaluate(() => editDebt('d1'));
  await submit(app.page, { remaining: '0' });
  assert.equal(app.dialogLog.length, 1);
  assert.match(app.dialogLog[0], /ödendi/);
  assert.equal(await app.page.evaluate(() => data.debts[0].status), 'active');
  assert.equal(await app.page.evaluate(() => data.debts[0].remaining), 400);
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForFunction(() => data.debts[0].status === 'paid');
  assert.equal((await app.stored()).debts[0].remaining, 0);
  await app.context.close();
});

test('#25 borç alanları: negatif kalan reddedilir, Türkçe biçim kabul edilir', async () => {
  const app = await openApp(env, { seed: baseData() });
  await app.page.evaluate(() => openForm('debt'));
  await submit(app.page, { name: 'Örnek', amount: '1.000', remaining: '-1' });
  assert.equal(await app.page.evaluate(() => data.debts.length), 0, 'negatif kalan reddedilmeli');
  await submit(app.page, { remaining: '750,456' });
  const d = await app.page.evaluate(() => data.debts[0]);
  assert.equal(d.amount, 1000);
  assert.equal(d.remaining, 750.46);
  assert.equal(d.status, 'active');
  await app.context.close();
});

test('#25 kart alanları: negatif asgari, 1e400 limit reddedilir; Türkçe biçimli limit kabul edilir', async () => {
  const app = await openApp(env, { seed: baseData() });
  await app.page.evaluate(() => openForm('card'));
  await submit(app.page, { name: 'Örnek kart', limit: '10.000', availableLimit: '7.500,50', minimum: '-10', dueDate: '2027-01-05' });
  assert.equal(await app.page.evaluate(() => data.cards.length), 0, 'negatif asgari reddedilmeli');
  await submit(app.page, { limit: '1e400', minimum: '' });
  assert.equal(await app.page.evaluate(() => data.cards.length), 0, '1e400 limit reddedilmeli');
  await submit(app.page, { limit: '10.000', minimum: '250,5' });
  const c = await app.page.evaluate(() => data.cards[0]);
  assert.equal(c.limit, 10000);
  assert.equal(c.availableLimit, 7500.5);
  assert.equal(c.amount, 2499.5);
  assert.equal(c.minimum, 250.5);
  await app.context.close();
});
