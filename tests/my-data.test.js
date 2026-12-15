'use strict';
// Tur 5 #3: "Verilerim" ekranı (JSON dışa/içe aktarma, son yedek tarihi, güvenlik kopyaları, tüm kayıtları sil bir arada)
// ve insan okunur CSV dışa aktarma (borçlar, ödemeler, harcamalar). Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const seed = baseData({
  debts: [{ id: 'd1', name: 'Örnek kredi; "A"', category: 'Kredi', amount: 12000, remaining: 9500.5, monthly: 1000, day: 5, installments: 12, rate: 2.5, recurring: false, dueDate: '2027-01-05', status: 'active', note: '=1+1' }],
  payments: [{ id: 'p1', sourceId: 'd1', type: 'debt', name: 'Örnek kredi', amount: 1000, date: '2026-12-05', dueMonth: '2026-12' }, { id: 'p2', sourceId: 'c1', type: 'card', name: 'Örnek kart', amount: 250.75, date: '2026-12-10' }],
  expenses: [{ id: 'e1', name: '=HYPERLINK("http://ornek")', amount: 1234.5, category: 'Market', date: '2026-12-03', method: 'Kart' },
    { id: 'e2', name: 'Örnek iade', amount: 45.9, category: 'Giyim', date: '2026-12-04', refund: true, installment: { current: 2, total: 6 } }]
});

async function csv(page, kind) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(`[data-csv="${kind}"]`)]);
  const buf = require('fs').readFileSync(await dl.path());
  return { name: dl.suggestedFilename(), buf, text: buf.toString('utf8') };
}

test('Verilerim ekranı: yedek indir/yükle, son yedek tarihi, güvenlik kopyaları, CSV ve tüm kayıtları sil bir arada', async () => {
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00' });
  assert.equal(await app.page.locator('#tabs [data-tab="data"]').textContent(), 'Verilerim');
  await app.page.evaluate(() => switchTab('data'));
  const view = app.page.locator('#view-data');
  assert.equal(await view.isVisible(), true);
  for (const sel of ['#exportBtn', '#importBtn', '#lastExportInfo', '#snapshotList', '#clearData', '#persistStatus', '[data-csv="debts"]', '[data-csv="payments"]', '[data-csv="expenses"]']) assert.equal(await view.locator(sel).count(), 1, sel);
  assert.match(await view.textContent(), /Henüz yedek indirilmedi/);
  await app.page.evaluate(() => switchTab('settings'));
  assert.equal(await app.page.locator('#view-settings #clearData, #view-settings #exportBtn, #view-settings #snapshotList').count(), 0, 'ayarlarda tekrar yok');
  await app.page.click('#view-settings [data-tab-link="data"]');
  assert.equal(await view.isVisible(), true);
  await app.context.close();
});

test('CSV harcamalar: Türkçe Excel uyumlu (BOM, ;), ondalık virgül, iade ve taksit okunur, formül enjeksiyonu etkisiz', async () => {
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00' });
  await app.page.evaluate(() => switchTab('data'));
  const { name, buf, text } = await csv(app.page, 'expenses');
  assert.equal(name, 'borc-defterim-harcamalar-2026-12-15.csv');
  assert.deepEqual([...buf.slice(0, 3)], [0xEF, 0xBB, 0xBF]);
  const lines = text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(lines[0], 'Tarih;Açıklama;Kategori;Tutar (TL);İade;Ödeme yöntemi;Taksit;Not');
  assert.equal(lines[1], "03.12.2026;\"'=HYPERLINK(\"\"http://ornek\"\")\";Market;1234,50;Hayır;Kart;;");
  assert.equal(lines[2], '04.12.2026;Örnek iade;Giyim;45,90;Evet;;2/6;');
  await app.context.close();
});

test('CSV borçlar ve ödemeler', async () => {
  const app = await openApp(env, { seed, date: '2026-12-15T10:00:00' });
  await app.page.evaluate(() => switchTab('data'));
  const d = (await csv(app.page, 'debts')).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(d[0], 'Ad;Kategori;Başlangıç tutarı (TL);Kalan (TL);Aylık ödeme (TL);Ödeme günü;Taksit sayısı;Aylık faiz (%);Düzenli;Son ödeme tarihi;Durum;Not');
  assert.equal(d[1], '"Örnek kredi; ""A""";Kredi;12000,00;9500,50;1000,00;5;12;2,5;Hayır;05.01.2027;Aktif;\'=1+1');
  const p = (await csv(app.page, 'payments')).text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(p[0], 'Tarih;Ad;Tür;Tutar (TL);Dönem');
  assert.deepEqual(p.slice(1), ['05.12.2026;Örnek kredi;Borç ödemesi;1000,00;2026-12', '10.12.2026;Örnek kart;Kart ödemesi;250,75;']);
  await app.context.close();
});
