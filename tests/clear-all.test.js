'use strict';
// Tur 4: "Tüm kayıtları sil" TÜM veriyi siler (ana veri, güvenlik kopyaları, karantina, kurtarma, eski localStorage kopyası).
// Silmeden önce iki adım: "Önce yedek indir" düğmesi ve kullanıcının "SİL" yazarak onaylaması.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData, writeIdb, downloadText } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const mine = baseData({
  debts: [{ id: 'd1', name: 'Kredi', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }],
  expenses: [{ id: 'e1', name: 'Çay', amount: 20, category: 'Yeme-içme', date: '2026-12-01' }]
});

async function allKeys(page) {
  await page.evaluate(() => BDStore.idle());
  return page.evaluate(() => new Promise((resolve, reject) => {
    const r = indexedDB.open('borc-defterim');
    r.onsuccess = () => { const db = r.result; const g = db.transaction('kv').objectStore('kv').getAllKeys(); g.onsuccess = () => { db.close(); resolve(g.result.map(String).sort()); }; g.onerror = () => reject(g.error); };
    r.onerror = () => reject(r.error);
  }));
}
async function prepare() {
  const app = await openApp(env, { seed: mine });
  await app.page.evaluate(async () => { await BDStore.snapshot(data, 'Deneme'); await BDStore.appendQuarantine([{ collection: 'debts', index: 0, record: { name: 'x' }, errors: ['e'] }]); });
  await writeIdb(app.page, 'recovery:2026-12-01T00:00:00.000Z', '{bozuk');
  const keys = await allKeys(app.page);
  assert.ok(keys.some(k => k.startsWith('snap:')));
  assert.ok(keys.some(k => k.startsWith('snap-premigration:')));
  assert.ok(keys.includes('quarantine'));
  assert.ok(keys.includes('legacy-localStorage'));
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.click('#clearData');
  await app.page.waitForSelector('#clearDialog.show');
  return app;
}

test('Tüm kayıtları sil: önce yedek indirilebilir, "SİL" yazılmadan silme düğmesi çalışmaz', async () => {
  const app = await prepare();
  const { name, text } = await downloadText(app.page, '#clearDialog [data-clear-export]');
  assert.match(name, /borc-defterim-yedek/);
  assert.equal(JSON.parse(text).debts[0].id, 'd1');
  assert.equal(await app.page.isDisabled('#clearConfirmBtn'), true);
  await app.page.fill('#clearConfirmInput', 'sil değil');
  assert.equal(await app.page.isDisabled('#clearConfirmBtn'), true);
  await app.page.fill('#clearConfirmInput', 'SİL');
  assert.equal(await app.page.isDisabled('#clearConfirmBtn'), false);
  // Vazgeç: hiçbir şey silinmez
  await app.page.click('#clearDialog [data-clear-cancel]');
  assert.equal(await app.page.isVisible('#clearDialog.show'), false);
  assert.equal((await app.stored()).debts.length, 1);
  assert.ok((await allKeys(app.page)).some(k => k.startsWith('snap:')));
  await app.context.close();
});

test('Tüm kayıtları sil: "SİL" ile onaylanınca ana veri, kopyalar, karantina, kurtarma ve eski localStorage kopyası silinir', async () => {
  const app = await prepare();
  await app.page.fill('#clearConfirmInput', 'SİL');
  await app.page.click('#clearConfirmBtn');
  await app.page.waitForFunction(() => !document.getElementById('clearDialog').classList.contains('show'));
  const keys = await allKeys(app.page);
  assert.deepEqual(keys.filter(k => k !== 'data' && k !== 'rev'), []);
  const s = await app.stored();
  assert.deepEqual([s.debts.length, s.expenses.length, s.payments.length, s.snapshots.length], [0, 0, 0, 0]);
  assert.equal(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), null);
  assert.equal(await app.page.evaluate(() => localStorage.getItem('bd_undo')), null);
  assert.deepEqual(await app.page.evaluate(() => BDStore.listSnapshots()), []);
  assert.equal(await app.page.evaluate(() => data.debts.length), 0);
  // Yeniden açılışta eski veri geri gelmez
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await app.page.evaluate(() => data.debts.length), 0);
  await app.context.close();
});
