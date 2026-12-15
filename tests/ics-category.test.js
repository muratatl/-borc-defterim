'use strict';
// Tur 4: ICS açıklamasında kategorisi olmayan kayıt için "undefined" yazmamalı.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('kategorisiz borç ICS açıklamasında "undefined" görünmez', async () => {
  const app = await openApp(env, { seed: baseData({ debts: [{ id: 'd1', name: 'Kira', amount: 100, remaining: 100, recurring: true, monthly: 100, day: 20, status: 'active' }] }), date: '2026-12-15T10:00:00' });
  const [dl] = await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  const text = require('fs').readFileSync(await dl.path(), 'utf8').replace(/\r\n /g, '');
  assert.ok(text.includes('DESCRIPTION:'));
  assert.ok(!/undefined/.test(text), text.split('\r\n').filter(l => /undefined/.test(l)).join('\n'));
  await app.context.close();
});

test('#36 tüm kayıt türleri (kart, kesim, abonelik, eksik kategori/tutar) ICS ve takvim ekranında "undefined"/"NaN" üretmez', async () => {
  const seed = baseData({
    debts: [
      { id: 'd2', name: 'Tek seferlik', amount: 300, remaining: 300, recurring: false, dueDate: '2026-12-28', status: 'active', category: null },
      { id: 'd3', name: 'Taksitli', category: 'Kredi', amount: 1200, remaining: 1200, recurring: true, day: 25, installments: 3, status: 'active' }
    ],
    cards: [{ id: 'c1', name: 'Örnek kart', amount: 500, limit: 1000, cutDate: '2026-12-20', dueDate: '2026-12-30', status: 'active' }],
    subscriptions: [
      { id: 's1', name: 'Kategorisiz abonelik', amount: 50, frequency: 'monthly', nextDate: '2026-12-22', status: 'active' },
      { id: 's2', name: 'Yıllık', amount: 600, frequency: 'annual', nextDate: '2027-02-01', category: 'Cloud', status: 'active' }
    ]
  });
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00Z' });
  const [dl] = await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  const text = require('fs').readFileSync(await dl.path(), 'utf8').replace(/\r\n /g, '');
  for (const name of ['Tek seferlik', 'Taksitli', 'Örnek kart', 'Kategorisiz abonelik']) assert.ok(text.includes(name), name);
  const bad = text.split('\r\n').filter(l => /undefined|NaN|null/.test(l));
  assert.deepEqual(bad, []);
  await app.page.evaluate(() => switchTab('calendar'));
  const view = await app.page.textContent('#view-calendar');
  assert.ok(!/undefined|NaN/.test(view), 'takvim ekranı');
  await app.context.close();
});
