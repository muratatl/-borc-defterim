'use strict';
// Tur 5 temizlik #33: sürüm etiketi tek yerde (js/version.js). Başlık, üst bilgi ve ICS PRODID buradan okunur;
// index.html, manifest.json içinde elle yazılmış sürüm etiketi kalmaz.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, openApp, baseData, ROOT } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('#33 sürüm yalnızca js/version.js içinde tanımlı; diğer dosyalarda elle yazılmış etiket yok', () => {
  const m = read('js/version.js').match(/BD_VERSION\s*=\s*'(\d+\.\d+)'/);
  assert.ok(m, 'js/version.js BD_VERSION tanımlamalı');
  const html = read('index.html');
  assert.ok(!/<title>[^<]*V\d/.test(html), 'başlıkta sabit sürüm');
  assert.ok(!/·\s*V\d/.test(html), 'üst bilgide sabit sürüm');
  assert.ok(!/PRODID:-\/\/Borç Defterim\/\/V\d/.test(html), 'ICS PRODID sabit sürüm');
  assert.ok(!/Takip V\d/.test(html));
  assert.ok(!/borc-defterim-v\d+\.ics/.test(html), 'ICS dosya adında sürüm');
  assert.ok(!/V\d/.test(JSON.parse(read('manifest.json')).name), 'manifest adında sürüm');
  assert.ok(html.includes('<script src="./js/version.js"'), 'version.js yüklenmeli');
  assert.ok(read('sw.js').includes("'./js/version.js'"), 'version.js uygulama kabuğu önbelleğinde olmalı');
});

test('#33 başlık, üst bilgi ve ICS sürümü BD_VERSION\'dan gelir', async () => {
  const v = read('js/version.js').match(/BD_VERSION\s*=\s*'([^']+)'/)[1];
  const app = await openApp(env, { seed: baseData({ debts: [{ id: 'd1', name: 'Örnek', category: 'Kredi', amount: 100, remaining: 100, recurring: true, monthly: 100, day: 20, status: 'active' }] }), date: '2026-12-15T10:00:00Z' });
  assert.equal(await app.page.title(), `Borç Defterim V${v}`);
  assert.match(await app.page.textContent('.top .sub'), new RegExp(`V${v.replace('.', '\\.')}`));
  const [dl] = await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  assert.equal(dl.suggestedFilename(), 'borc-defterim-takvim.ics');
  const text = fs.readFileSync(await dl.path(), 'utf8');
  assert.ok(text.includes(`PRODID:-//Borç Defterim//V${v}//TR`), text.slice(0, 200));
  await app.context.close();
});
