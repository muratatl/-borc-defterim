'use strict';
// Denetim #23: resmî tatil listesinde 19 Mayıs 2026 eksikti; o güne düşen
// ödeme iş gününe kaydırılmıyordu.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('2429 sayılı Kanun kapsamındaki sabit tam gün tatiller 2026 ve 2027 için listede', async () => {
  const app = await openApp(env);
  const missing = await app.page.evaluate(() => {
    const fixed = ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29'];
    return [2026, 2027].flatMap(y => fixed.map(d => `${y}-${d}`)).filter(d => !HOLIDAYS.has(d));
  });
  assert.deepEqual(missing, []);
  await app.context.close();
});

test('19 Mayıs 2026 (Salı) vadeli ödeme 20 Mayıs 2026 Çarşamba gününe kayar', async () => {
  const app = await openApp(env);
  assert.equal(await app.page.evaluate(() => dateStr(adjusted(parseDate('2026-05-19')))), '2026-05-20');
  await app.context.close();
});
