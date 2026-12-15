'use strict';
// Tur 3 #19: içe aktarma/geri yükleme öncesi ve günün ilk açılışında otomatik yerel anlık görüntü; son 5 saklanır; "Son işlemi geri al".
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const mine = baseData({ debts: [{ id: 'd1', name: 'Benim kredim', category: 'Kredi', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' }] });
const backup = { app: 'borc-defterim', schemaVersion: 2, ...baseData({ debts: [{ id: 'x1', name: 'Yedekteki borç', category: 'Diğer', amount: 50, remaining: 50, recurring: false, dueDate: '2030-02-01', status: 'active' }] }) };
const regular = list => list.filter(s => s.id.startsWith('snap:'));

test('#19 içe aktarmadan önce anlık görüntü alınır ve "Son işlemi geri al" önceki veriyi geri getirir', async () => {
  const app = await openApp(env, { seed: mine, dialogs: [true, true] });
  const before = regular(await app.page.evaluate(() => BDStore.listSnapshots())).length;
  await app.page.setInputFiles('#importFile', { name: 'yedek.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await app.page.waitForFunction(() => data.debts.length === 1 && data.debts[0].id === 'x1');
  const snaps = regular(await app.page.evaluate(() => BDStore.listSnapshots()));
  assert.equal(snaps.length, before + 1);
  assert.match(snaps[0].reason, /İçe aktarma öncesi/);
  assert.equal(await app.page.isVisible('#undoLastOp'), true);
  await app.page.click('#undoLastOp');
  await app.page.waitForFunction(() => data.debts.length === 1 && data.debts[0].id === 'd1');
  assert.equal((await app.stored()).debts[0].name, 'Benim kredim');
  assert.equal(await app.page.isVisible('#undoLastOp'), false);
  assert.ok(app.dialogLog.some(m => /geri alınsın mı/.test(m)));
  await app.context.close();
});

test('#19 günün ilk açılışında bir kez anlık görüntü alınır; ertesi gün yenisi alınır', async () => {
  const app = await openApp(env, { seed: mine, date: '2026-12-15T09:00:00' });
  const daily = async () => regular(await app.page.evaluate(() => BDStore.listSnapshots())).filter(s => /Günlük/.test(s.reason)).length;
  assert.equal(await daily(), 1);
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await daily(), 1);
  await app.page.clock.setFixedTime(new Date('2026-12-16T09:00:00'));
  await app.page.reload();
  await app.page.waitForFunction(() => window.__bdReady === true);
  assert.equal(await daily(), 2);
  await app.context.close();
});

test('#19 en fazla son 5 anlık görüntü saklanır; ayarlarda listelenir ve geri yüklenebilir', async () => {
  const app = await openApp(env, { seed: mine, dialogs: [true] });
  await app.page.evaluate(async () => { for (let i = 0; i < 7; i++) { await BDStore.snapshot(data, 'Deneme ' + i); await new Promise(r => setTimeout(r, 3)); } });
  const snaps = regular(await app.page.evaluate(() => BDStore.listSnapshots()));
  assert.equal(snaps.length, 5);
  assert.equal(snaps[0].reason, 'Deneme 6');
  await app.page.evaluate(() => { data.debts = []; return save(); });
  await app.page.evaluate(() => switchTab('settings'));
  await app.page.evaluate(() => renderSnapshotList());
  await app.page.click('#snapshotList [data-restore-snapshot]');
  await app.page.waitForFunction(() => data.debts.length === 1);
  assert.equal((await app.stored()).debts[0].id, 'd1');
  await app.context.close();
});
