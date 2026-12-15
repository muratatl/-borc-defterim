'use strict';
// Tur 5 #2: göç doğrulandıktan sonra eski kopyalar (eski localStorage kopyası, göç öncesi yedek) için onaylı "Eski kopyaları sil" adımı;
// otomatik güvenlik kopyalarında kart numarası yalnızca son 4 hane. Tüm veriler sentetiktir (kart numarası uydurmadır).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, writeIdb } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const FULL = '4000123456789876';
const v2 = { app: 'borc-defterim', schemaVersion: 2, debts: [], payments: [], subscriptions: [], expenses: [], snapshots: [],
  cards: [{ id: 'c1', name: 'Örnek kart', cardNo: FULL, amount: 100, limit: 1000, status: 'active' }], settings: {} };

// Uygulamanın tüm depolarını (IndexedDB kv + localStorage) tek metin olarak döker.
const dumpAll = page => page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open('borc-defterim');
  r.onsuccess = () => { const db = r.result, out = []; const c = db.transaction('kv').objectStore('kv').openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.key + '=' + cur.value); cur.continue(); } else { db.close(); resolve(out.join('\n') + '\n' + JSON.stringify(localStorage)); } };
    c.onerror = () => reject(c.error); };
  r.onerror = () => reject(r.error);
}));
const keysOf = page => page.evaluate(() => new Promise(resolve => { const r = indexedDB.open('borc-defterim'); r.onsuccess = () => { const db = r.result, k = db.transaction('kv').objectStore('kv').getAllKeys(); k.onsuccess = () => { db.close(); resolve(k.result); }; }; }));

// Eski sürümden kalmış durum: v2 veri (tam kart no), eski localStorage kopyası ve tam numaralı eski bir güvenlik kopyası.
async function legacyState(dialogs = []) {
  const app = await openApp(env, { date: '2026-12-15T10:00:00', dialogs });
  await writeIdb(app.page, 'data', JSON.stringify(v2));
  await writeIdb(app.page, 'snap:2026-11-01T00:00:00.000Z-a', JSON.stringify({ id: 'snap:2026-11-01T00:00:00.000Z-a', at: '2026-11-01T00:00:00.000Z', reason: 'Günlük otomatik kopya', schemaVersion: 2, data: JSON.stringify(v2) }));
  await app.page.evaluate(s => localStorage.setItem('borcDefterim_v3', s), JSON.stringify(v2));
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  return app;
}

test('otomatik güvenlik kopyalarında kart numarası yalnızca son 4 hane (eski kopya maskelenir, yenisi temiz); geri yükleme çalışır', async () => {
  const app = await legacyState();
  const keys = await keysOf(app.page);
  const snaps = keys.filter(k => k.startsWith('snap:'));
  assert.ok(snaps.length >= 1);
  for (const k of snaps) {
    const body = await app.idb(k);
    assert.ok(!body.includes(FULL), k + ' tam kart numarası içeriyor');
    const d = JSON.parse(JSON.parse(body).data);
    for (const c of d.cards || []) { assert.equal(c.cardNo, undefined); assert.equal(c.last4, '9876'); }
  }
  const r = await app.page.evaluate(id => BDStore.restore(id).then(x => x.data.cards[0].last4), 'snap:2026-11-01T00:00:00.000Z-a');
  assert.equal(r, '9876');
  await app.page.evaluate(() => BDStore.snapshot(data, 'test'));
  for (const k of (await keysOf(app.page)).filter(k => k.startsWith('snap:'))) assert.ok(!(await app.idb(k)).includes(FULL));
  await app.context.close();
});

test('göç sonrası "Eski kopyaları sil" önerilir; onaylanınca eski localStorage ve göç öncesi kopya silinir, tam kart numarası hiçbir yerde kalmaz', async () => {
  const app = await legacyState([true]);
  const notice = app.page.locator('[data-notice="legacy"]');
  await notice.waitFor();
  assert.match(await notice.textContent(), /Eski kopyalar[\s\S]*tam kart numarası[\s\S]*Önerilen: sil/);
  assert.ok((await dumpAll(app.page)).includes(FULL), 'silmeden önce eski kopyalar duruyor');
  await notice.locator('[data-legacy-delete]').click();
  await app.page.waitForFunction(() => !document.querySelector('[data-notice="legacy"]'));
  assert.match(app.dialogLog.join('\n'), /Eski kopyalar silinsin mi/);
  const dump = await dumpAll(app.page);
  assert.ok(!dump.includes(FULL), 'tam kart numarası kalmamalı');
  const keys = await keysOf(app.page);
  assert.ok(!keys.some(k => k === 'legacy-localStorage' || k.startsWith('snap-premigration:')), keys.join(','));
  assert.equal(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), null);
  assert.equal((await app.stored()).cards[0].last4, '9876', 'ana veri korunur');
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await app.page.locator('[data-notice="legacy"]').count(), 0, 'silindikten sonra tekrar önerilmez');
  await app.context.close();
});

test('onay verilmezse eski kopyalar silinmez; öneri sonraki açılışta yine çıkar', async () => {
  const app = await legacyState([false]);
  await app.page.locator('[data-notice="legacy"] [data-legacy-delete]').click();
  const keys = await keysOf(app.page);
  assert.ok(keys.some(k => k.startsWith('snap-premigration:')));
  assert.notEqual(await app.page.evaluate(() => localStorage.getItem('borcDefterim_v3')), null);
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  await app.page.locator('[data-notice="legacy"]').waitFor();
  await app.context.close();
});

test('eski kopya yoksa öneri çıkmaz', async () => {
  const app = await openApp(env, { date: '2026-12-15T10:00:00' });
  await app.page.waitForTimeout(200);
  assert.equal(await app.page.locator('[data-notice="legacy"]').count(), 0);
  await app.context.close();
});
