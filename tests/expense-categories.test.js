'use strict';
// Denetim #14: harcama formu, bütçe limiti ve Ekstre Laboratuvarı üç ayrı kategori
// listesi kullanıyordu. Formda olmayan bir kategori düzenlemede sessizce "Market" oluyordu.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const expense = (category) => ({ id: 'e1', name: 'Kahve', amount: 85, category, date: '2026-12-10', method: 'Kart', note: '' });

async function editAndSave(app) {
  await app.page.evaluate(() => editExpense('e1'));
  const shown = await app.page.inputValue('#recordForm select[name=category]');
  await app.page.click('#recordForm button[type=submit]');
  return shown;
}

test('ekstreden gelen kategori düzenlemede korunur', async () => {
  const app = await openApp(env, { seed: baseData({ expenses: [expense('Yeme-içme')] }) });
  assert.equal(await editAndSave(app), 'Yeme-içme');
  assert.equal((await app.stored()).expenses[0].category, 'Yeme-içme');
  await app.context.close();
});

test('listede olmayan eski kategori düzenlemede korunur', async () => {
  const app = await openApp(env, { seed: baseData({ expenses: [expense('Eski özel kategori')] }) });
  assert.equal(await editAndSave(app), 'Eski özel kategori');
  assert.equal((await app.stored()).expenses[0].category, 'Eski özel kategori');
  await app.context.close();
});

test('form, bütçe limiti ve ekstre aynı kategori listesini kullanır', async () => {
  const app = await openApp(env);
  const r = await app.page.evaluate(() => {
    openForm('expense');
    const form = [...document.querySelectorAll('#recordForm select[name=category] option')].map(o => o.value);
    let msg = ''; const orig = window.prompt; window.prompt = m => { msg = m; return null; };
    setExpenseLimit(); window.prompt = orig;
    const limit = msg.split('\n')[1].split(', ');
    return { form, limit, statement: statementCategories };
  });
  assert.deepEqual(r.form, r.statement);
  assert.deepEqual(r.limit, r.statement);
  await app.context.close();
});
