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
