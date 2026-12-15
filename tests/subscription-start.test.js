'use strict';
// Denetim #22: abonelik ilk ödeme tarihinden önceki aylarda da sayılıyordu
// (negatif ay farkı % adım = -0 olduğu için kontrol geçiyordu).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const sub = { id: 's1', name: 'Bulut', amount: 300, frequency: 'quarterly', nextDate: '2026-10-15', category: 'Cloud', status: 'active' };

test('abonelik ilk ödeme ayından önceki aylarda sayılmaz', async () => {
  const app = await openApp(env, { seed: baseData({ subscriptions: [sub] }) });
  const r = await app.page.evaluate(() => [[2026, 3], [2026, 6], [2026, 9], [2026, 10], [2027, 0]].map(([y, m]) => monthSummary(y, m).subscriptionsDue));
  // Nisan 2026, Temmuz 2026 önce; Ekim 2026 ilk ay; Kasım arada; Ocak 2027 sonraki dönem
  assert.deepEqual(r, [0, 0, 300, 0, 300]);
  await app.context.close();
});

test('ilk ödeme tarihinden önceki bir ayda ana ekran toplamı aboneliği içermez', async () => {
  const app = await openApp(env, { date: '2026-07-10T10:00:00+03:00', seed: baseData({ subscriptions: [sub] }) });
  assert.equal(await app.page.textContent('#monthDue'), '₺0,00');
  await app.context.close();
});
