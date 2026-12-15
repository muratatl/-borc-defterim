'use strict';
// Tur 5 #27: "bugün" cihaz saat diliminden bağımsız olarak Europe/Istanbul'a göre hesaplanır.
// Cihaz saat dilimi Playwright timezoneId ile taklit edilir. Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const cases = [
  // Los Angeles'ta hâlâ 15 Aralık akşamı, İstanbul'da 16 Aralık gece 02:30.
  { tz: 'America/Los_Angeles', at: '2026-12-15T23:30:00Z', device: '2026-12-15', want: '2026-12-16' },
  // Kiritimati'de 16 Aralık gece 02:00, İstanbul'da hâlâ 15 Aralık 15:00.
  { tz: 'Pacific/Kiritimati', at: '2026-12-15T12:00:00Z', device: '2026-12-16', want: '2026-12-15' },
  // Ay sınırı: Tokyo'da 1 Ocak sabahı, İstanbul'da 31 Aralık gece.
  { tz: 'Asia/Tokyo', at: '2026-12-31T20:30:00Z', device: '2027-01-01', want: '2026-12-31' },
];

for (const c of cases) {
  test(`#27 cihaz ${c.tz} iken bugün İstanbul tarihidir (${c.want})`, async () => {
    const app = await openApp(env, { seed: baseData(), date: c.at, timezoneId: c.tz });
    const device = await app.page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    assert.equal(device, c.device, 'test kurulumu: cihaz tarihi farklı olmalı');
    assert.equal(await app.page.evaluate(() => dateStr(today())), c.want);
    await app.page.evaluate(() => openForm('expense'));
    assert.equal(await app.page.inputValue('#recordForm [name=date]'), c.want, 'yeni harcamanın varsayılan tarihi');
    await app.context.close();
  });
}

test('#27 gün tek kaynaktan: bugünkü vade İstanbul gününe göre "bugün" sayılır', async () => {
  const debt = { id: 'd1', name: 'Örnek', category: 'Kredi', amount: 500, remaining: 500, recurring: false, dueDate: '2026-12-16', status: 'active' };
  const app = await openApp(env, { seed: baseData({ debts: [debt] }), date: '2026-12-15T23:30:00Z', timezoneId: 'America/Los_Angeles' });
  assert.equal(await app.page.evaluate(() => Math.round((parseDate('2026-12-16') - today()) / 864e5)), 0);
  await app.context.close();
});
