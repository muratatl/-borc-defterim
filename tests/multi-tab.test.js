'use strict';
// Tur 3 #21: çoklu sekme – başka sekme veriyi değiştirince uyarı + kilit; sekmeler birbirinin verisini ezmez; açık form kaybolmaz.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const mine = baseData({ debts: [{ id: 'd1', name: 'Kredi', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }] });

async function addExpense(page, name, amount) {
  await page.evaluate(() => openForm('expense'));
  await page.fill('#recordForm input[name=name]', name);
  await page.fill('#recordForm input[name=amount]', String(amount));
  await page.click('#recordForm button[type=submit]');
}
async function secondTab(app) {
  const b = await app.context.newPage();
  b.on('dialog', d => d.accept());
  await b.goto(app.page.url());
  await b.waitForFunction(() => window.__bdReady === true);
  return b;
}

test('#21 başka sekmede değişiklik olunca uyarı çıkar, bu sekmede kaydetme kilitlenir ve diğer sekmenin verisi ezilmez', async () => {
  const app = await openApp(env, { seed: mine });
  const b = await secondTab(app);
  await addExpense(b, 'Sekme B', 40);
  await b.waitForFunction(() => !document.getElementById('modal').classList.contains('show'));
  await app.page.waitForFunction(() => /Veriler başka sekmede değişti/.test(document.getElementById('dataNotices').textContent));
  assert.equal(await app.page.isVisible('#reloadData'), true);
  // A sekmesi kaydetmeye çalışır: engellenir, form açık kalır, bellek eski haline döner
  await addExpense(app.page, 'Sekme A', 60);
  await app.page.waitForTimeout(150);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  assert.equal(await app.page.inputValue('#recordForm input[name=name]'), 'Sekme A');
  assert.equal(await app.page.evaluate(() => data.expenses.length), 0);
  const s = await app.stored();
  assert.deepEqual(s.expenses.map(e => e.name), ['Sekme B']);
  await app.context.close();
});

test('#21 "Yenile" güncel veriyi yükler ve açık formdaki bilgiler kaybolmaz', async () => {
  const app = await openApp(env, { seed: mine });
  const b = await secondTab(app);
  await app.page.evaluate(() => openForm('expense'));
  await app.page.fill('#recordForm input[name=name]', 'Yarım kalan');
  await app.page.fill('#recordForm input[name=amount]', '25');
  await addExpense(b, 'Sekme B', 40);
  await app.page.waitForSelector('#modal.show [data-reload-data]');
  await app.page.click('#modal.show [data-reload-data]');
  await app.page.waitForFunction(() => window.__bdReady === true && data.expenses.length === 1);
  await app.page.waitForSelector('#modal.show');
  assert.equal(await app.page.inputValue('#recordForm input[name=name]'), 'Yarım kalan');
  assert.equal(await app.page.inputValue('#recordForm input[name=amount]'), '25');
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForFunction(() => data.expenses.length === 2);
  assert.deepEqual((await app.stored()).expenses.map(e => e.name).sort(), ['Sekme B', 'Yarım kalan']);
  await app.context.close();
});

test('#21 haber kaçsa bile (sinyal yok) eski sekme diğerinin verisini ezemez', async () => {
  const app = await openApp(env, { seed: mine });
  const b = await secondTab(app);
  // Uyarı kaçırılmış gibi kilidi elle kaldırırız; depo yine de eski sürüme dayalı yazmayı reddetmeli (ConflictError)
  await addExpense(b, 'Sekme B', 40);
  await b.waitForFunction(() => !document.getElementById('modal').classList.contains('show'));
  await app.page.evaluate(() => setDataNotice('external', null));
  await app.page.evaluate(() => { externalLock = false; });
  await addExpense(app.page, 'Sekme A', 60);
  await app.page.waitForTimeout(200);
  assert.deepEqual((await app.stored()).expenses.map(e => e.name), ['Sekme B']);
  assert.match(await app.page.textContent('#dataNotices'), /başka bir sekmede değişti/);
  assert.equal(await app.page.isVisible('#modal.show'), true);
  await app.context.close();
});

test('#21 başka sekmenin aldığı güvenlik kopyası (veri değişmeden) bu sekmede sahte çakışma yaratmaz', async () => {
  const app = await openApp(env, { seed: mine });
  const b = await secondTab(app);
  await b.evaluate(() => BDStore.snapshot(data, 'Deneme'));
  await b.evaluate(() => BDStore.appendQuarantine([{ collection: 'debts', index: 0, record: {}, errors: ['x'] }]));
  await addExpense(app.page, 'Sekme A', 60);
  await app.page.waitForFunction(() => !document.getElementById('modal').classList.contains('show'));
  assert.deepEqual((await app.stored()).expenses.map(e => e.name), ['Sekme A']);
  assert.doesNotMatch(await app.page.textContent('#dataNotices'), /başka sekmede/);
  await app.context.close();
});
