'use strict';
// Denetim #20: render() içinde captureDebtSnapshot() -> save() çağrısı vardı; her ekran
// çizimi yazma (ve bulut yedeği) tetikleyebiliyordu. Bakiye anlık görüntüsü artık yalnızca
// veri gerçekten değişip kaydedilirken güncellenir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NOW = '2026-12-15T10:00:00+03:00';
const debt = { id: 'd1', name: 'Kredi', category: 'Diğer', amount: 1000, remaining: 750, recurring: false, dueDate: '2030-01-10', status: 'active' };

test('açılış ve ekran çizimleri veri yazmaz', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [debt] }) });
  const revAfterBoot = await app.idb('rev');
  assert.deepEqual((await app.stored()).snapshots, []);
  await app.page.evaluate(() => { data.debts[0].remaining = 500; render(); render(); switchTab('history'); switchTab('overview'); });
  assert.equal(await app.idb('rev'), revAfterBoot);
  assert.equal((await app.stored()).debts[0].remaining, 750);
  await app.context.close();
});

test('veri değişip kaydedilince bu ayın bakiye anlık görüntüsü aynı yazmada güncellenir', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData({ debts: [debt] }) });
  await app.page.evaluate(() => { data.debts[0].remaining = 500; return save(); });
  const s = await app.stored();
  assert.deepEqual(s.snapshots.map(x => [x.month, x.total]), [['2026-12', 500]]);
  await app.context.close();
});
