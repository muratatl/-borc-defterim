'use strict';
// Tatil listesi yalnızca 2026-2027'yi kapsıyor. Liste dışındaki yıllarda yalnızca
// 2429 sayılı Kanun'daki sabit tatiller kullanılır, dini bayramlar tahmin edilmez,
// arayüzde vade kaydırmasının yaklaşık olabileceği uyarısı gösterilir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NOW = '2026-12-15T10:00:00+03:00';
const WARN = 'Bu yıl için tatil verisi eksik, vade kaydırması yaklaşık olabilir.';

test('2028 de sabit tatiller uygulanır: 19 Mayıs 2028 Cuma -> 22 Mayıs Pazartesi', async () => {
  const app = await openApp(env, { date: NOW });
  assert.equal(await app.page.evaluate(() => dateStr(adjusted(parseDate('2028-05-19')))), '2028-05-22');
  await app.context.close();
});

test('liste dışındaki yılda yalnızca 7 sabit tatil vardır, dini bayram tahmin edilmez', async () => {
  const app = await openApp(env, { date: NOW });
  const days = await app.page.evaluate(() => { const out = []; for (let d = new Date(2028, 0, 1); d.getFullYear() === 2028; d.setDate(d.getDate() + 1)) if (isHoliday(dateStr(d))) out.push(dateStr(d).slice(5)); return out; });
  assert.deepEqual(days, ['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-29']);
  await app.context.close();
});

test('listede olan yıllarda dini bayramlar kullanılmaya devam eder', async () => {
  const app = await openApp(env, { date: NOW });
  assert.equal(await app.page.evaluate(() => dateStr(adjusted(parseDate('2026-05-27')))), '2026-06-01');
  await app.context.close();
});

test('takvimde tatil verisi olmayan yıl için uyarı gösterilir', async () => {
  const app = await openApp(env, { date: NOW, seed: baseData() });
  const note = () => app.page.evaluate(() => { switchTab('calendar'); const n = document.getElementById('holidayNotice'); return n && !n.classList.contains('hidden') ? n.textContent : ''; });
  assert.equal(await note(), '');
  await app.page.evaluate(() => { monthOffset = 13; renderCalendar(); }); // Ocak 2028
  assert.equal(await note(), WARN);
  await app.context.close();
});

test('yaklaşan ödemeler tatil verisi olmayan yıla taşarsa uyarı gösterilir', async () => {
  const debt = { id: 'd1', name: 'Kredi', amount: 5000, remaining: 5000, recurring: true, monthly: 500, day: 3, installments: 10, status: 'active' };
  const app = await openApp(env, { date: '2027-12-20T10:00:00+03:00', seed: baseData({ debts: [debt] }) });
  assert.match(await app.page.textContent('#upcoming'), /2028 yılı için tatil verisi eksik, vade kaydırması yaklaşık olabilir\./);
  await app.context.close();
});
