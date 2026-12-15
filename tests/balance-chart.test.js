'use strict';
// Tur 4: bakiye grafiği – kayıt yapılmayan aylarda son bilinen değer taşınarak çizilir (depoya yazılmaz, yalnızca hesaplanır).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('boş aylarda son bilinen bakiye taşınır, ilk kayıttan önceki aylar boş kalır, depoya yazılmaz', async () => {
  const snapshots = [{ month: '2026-08', total: 5000 }, { month: '2026-10', total: 3000 }];
  const app = await openApp(env, { seed: baseData({ snapshots }), date: '2026-12-15T10:00:00' });
  const bars = await app.page.$$eval('#debtSnapshotChart [data-month]', els => els.map(e => ({ month: e.dataset.month, total: e.dataset.total, carried: e.dataset.carried })));
  assert.deepEqual(bars, [
    { month: '2026-07', total: '', carried: '0' },
    { month: '2026-08', total: '5000', carried: '0' },
    { month: '2026-09', total: '5000', carried: '1' },
    { month: '2026-10', total: '3000', carried: '0' },
    { month: '2026-11', total: '3000', carried: '1' },
    { month: '2026-12', total: '3000', carried: '1' }
  ]);
  const s = await app.stored();
  assert.deepEqual(s.snapshots.map(x => x.month), ['2026-08', '2026-10']);
  await app.context.close();
});

test('pencereden önceki son kayıt da taşınır', async () => {
  const app = await openApp(env, { seed: baseData({ snapshots: [{ month: '2026-01', total: 9000 }] }), date: '2026-12-15T10:00:00' });
  const bars = await app.page.$$eval('#debtSnapshotChart [data-month]', els => els.map(e => [e.dataset.total, e.dataset.carried]));
  assert.deepEqual(bars, Array(6).fill(['9000', '1']));
  await app.context.close();
});
