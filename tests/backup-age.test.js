'use strict';
// Tur 3 #17: kalıcı depolama isteği ayarlarda görünür; dışa aktarma ekranında "Son yedek tarihi" ve 14 günü geçince yumuşak hatırlatma.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const mine = baseData({ debts: [{ id: 'd1', name: 'Kredi', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }] });

test('#17 navigator.storage.persist() çağrılır ve sonucu ayarlarda gösterilir', async () => {
  const app = await openApp(env, { seed: mine });
  await app.context.addInitScript(() => { window.__persistCalls = 0; navigator.storage.persisted = async () => false; navigator.storage.persist = async () => { window.__persistCalls++; return true; }; });
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  await app.page.waitForFunction(() => /Kalıcı depolama: açık/.test(document.getElementById('persistStatus').textContent));
  assert.equal(await app.page.evaluate(() => window.__persistCalls), 1);
  await app.context.close();
});

test('#17 reddedilen kalıcı depolama açıkça yazılır', async () => {
  const app = await openApp(env, { seed: mine });
  await app.context.addInitScript(() => { navigator.storage.persisted = async () => false; navigator.storage.persist = async () => false; });
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  await app.page.waitForFunction(() => /Kalıcı depolama: verilmedi/.test(document.getElementById('persistStatus').textContent));
  await app.context.close();
});

test('#17 son yedek tarihi gösterilir; hiç yoksa veya 14 günden eskiyse hatırlatılır', async () => {
  const app = await openApp(env, { seed: mine, date: '2026-12-15T10:00:00' });
  assert.match(await app.page.textContent('#lastExportInfo'), /Henüz yedek indirilmedi/);
  await app.page.evaluate(() => exportData());
  assert.match(await app.page.textContent('#lastExportInfo'), /Son yedek tarihi: 15 Ara/);
  assert.doesNotMatch(await app.page.textContent('#lastExportInfo'), /hatırlat|eski/i);
  await app.page.evaluate(() => localStorage.setItem('bd_last_export', '2026-11-25T10:00:00.000Z'));
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  const t = await app.page.textContent('#lastExportInfo');
  assert.match(t, /Son yedek tarihi: 25 Kas/);
  assert.match(t, /20 gün önce/);
  assert.match(t, /yeni bir yedek indirmen iyi olur/);
  assert.match(await app.page.textContent('#lastExportInfo2'), /Son yedek tarihi/);
  await app.context.close();
});
