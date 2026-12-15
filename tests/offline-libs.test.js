'use strict';
// Tur 4 #16: dış kütüphaneler depodan (vendor/) yüklenir. Dış istekler tamamen engelliyken (Supabase hariç)
// ekstre içe aktarma (CSV/Excel/PDF) ve OCR çalışır; uygulama açılırken Supabase dışında hiçbir dış alan adına istek gitmez.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, ROOT } = require('./helpers');
const { textPdf, scannedPdf, xlsxFile } = require('./pdf-fixtures');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SUPABASE = u => /^https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@/.test(u) || /\.supabase\.co\//.test(u);
async function openTracked(opts = {}) {
  const context = await env.browser.newContext({ serviceWorkers: 'block' });
  const requests = [];
  context.on('request', r => requests.push(r.url()));
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  return { context, page, requests, dialogs, errors };
}
async function analyze(app, name, buffer, mimeType) {
  await app.page.evaluate(() => switchTab('statement'));
  await app.page.setInputFiles('#statementFile', { name, mimeType, buffer });
  await app.page.click('#statementAnalyze');
}

test('#16 açılışta Supabase dışında hiçbir dış alan adına istek gitmez', async () => {
  const app = await openTracked();
  await app.page.waitForTimeout(300);
  const ext = app.requests.filter(u => !u.startsWith(env.origin) && !SUPABASE(u));
  assert.deepEqual(ext, []);
  await app.context.close();
});

test('#16 supabase-js sürümü sabit ve SRI ile yükleniyor', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const tag = html.match(/<script[^>]*supabase-js[^>]*>/)[0];
  assert.match(tag, /supabase-js@2\.\d+\.\d+\/dist\/umd\/supabase\.js/);
  assert.match(tag, /integrity="sha384-[A-Za-z0-9+/=]{64}"/);
  assert.match(tag, /crossorigin="anonymous"/);
  assert.doesNotMatch(html, /cdnjs\.cloudflare\.com|npm\/xlsx@|npm\/tesseract\.js@/);
});

test('#16 Excel ekstresi dış istek olmadan içe aktarılır (xlsx depodan, 0.20.2+)', async () => {
  const app = await openTracked();
  await analyze(app, 'ekstre.xlsx', xlsxFile(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await app.page.waitForFunction(() => statementRows.length === 2, null, { timeout: 20000 });
  assert.equal(await app.page.evaluate(() => XLSX.version), '0.20.3');
  assert.deepEqual(app.requests.filter(u => !u.startsWith(env.origin) && !SUPABASE(u)), []);
  await app.context.close();
});

test('#16 dijital PDF ekstresi dış istek olmadan içe aktarılır (pdf.js depodan, 4.x)', async () => {
  const app = await openTracked();
  await analyze(app, 'ekstre.pdf', await textPdf(env.browser), 'application/pdf');
  await app.page.waitForFunction(() => statementRows.length === 3, null, { timeout: 20000 });
  assert.deepEqual(await app.page.evaluate(() => statementRows.map(r => r.amount)), [245.9, 89.5, 120]);
  assert.ok(app.requests.some(u => u.endsWith('/vendor/pdfjs/pdf.min.mjs')));
  assert.deepEqual(app.requests.filter(u => !u.startsWith(env.origin) && !SUPABASE(u)), []);
  assert.ok(!app.requests.some(u => /tesseract/.test(u)), 'dijital PDF için OCR yüklenmemeli');
  await app.context.close();
});

test('#16 taranmış PDF: OCR (Beta) kapalıyken yüklenmez ve kullanıcıya açması söylenir', async () => {
  const app = await openTracked();
  assert.match(await app.page.textContent('#view-statement'), /Beta/);
  await analyze(app, 'tarama.pdf', await scannedPdf(env.browser), 'application/pdf');
  await app.page.waitForFunction(() => /OCR/.test(document.getElementById('statementFallback').textContent), null, { timeout: 20000 });
  assert.match(await app.page.textContent('#statementFallback'), /okuyamadım[\s\S]*taranmış/i);
  assert.ok(!app.requests.some(u => /tesseract/.test(u)));
  await app.context.close();
});

test('#16 taranmış PDF: OCR açılınca çekirdek ve Türkçe+İngilizce dil verisi yerelden yüklenir ve satırlar okunur', async () => {
  const app = await openTracked();
  await app.page.evaluate(() => switchTab('statement'));
  await app.page.check('#statementOCR');
  await analyze(app, 'tarama.pdf', await scannedPdf(env.browser), 'application/pdf');
  await app.page.waitForFunction(() => statementRows.length >= 1 || /okuyamadım|yüklenemedi/i.test(document.getElementById('statementFallback').textContent + document.getElementById('statementStatus').textContent), null, { timeout: 180000 });
  const rows = await app.page.evaluate(() => statementRows.map(r => [r.name, r.amount]));
  assert.ok(rows.some(([n, a]) => /M[İI]GROS/i.test(n) && Math.abs(a - 245.9) < 0.01), JSON.stringify(rows) + ' / ' + await app.page.textContent('#statementStatus') + await app.page.textContent('#statementFallback'));
  for (const f of ['/vendor/tesseract/tesseract.min.js', '/vendor/tesseract/worker.min.js', '/vendor/tesseract/lang/tur.traineddata.gz', '/vendor/tesseract/lang/eng.traineddata.gz']) assert.ok(app.requests.some(u => u.endsWith(f)), f);
  assert.ok(app.requests.some(u => /\/vendor\/tesseract\/core\/tesseract-core-(simd-)?lstm\.wasm\.js$/.test(u)));
  assert.deepEqual(app.requests.filter(u => !u.startsWith(env.origin) && !SUPABASE(u)), []);
  await app.context.close();
});

test('#16 service worker yeni kütüphaneleri önbelleğe alır', async () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  for (const f of ['./vendor/xlsx/xlsx.full.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs']) {
    assert.ok(sw.includes(`'${f}'`), f);
    assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  }
  assert.match(sw, /vendor/);
});

test('#16 service worker ile tamamen çevrimdışı: Excel ve PDF ekstresi içe aktarılır', async () => {
  const context = await env.browser.newContext({ serviceWorkers: 'allow' });
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  assert.ok(await page.evaluate(async () => !!(await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 8000))]))));
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller && window.__bdReady === true);
  assert.deepEqual(await page.evaluate(async () => (await (await caches.open('borc-defterim-vendor-1')).keys()).map(r => new URL(r.url).pathname).sort()), ['/vendor/pdfjs/pdf.min.mjs', '/vendor/pdfjs/pdf.worker.min.mjs', '/vendor/xlsx/xlsx.full.min.js']);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__bdReady === true);
  await page.evaluate(() => switchTab('statement'));
  await page.setInputFiles('#statementFile', { name: 'ekstre.xlsx', mimeType: 'application/octet-stream', buffer: xlsxFile() });
  await page.click('#statementAnalyze');
  await page.waitForFunction(() => statementRows.length === 2, null, { timeout: 20000 });
  await page.evaluate(() => { statementRows = []; });
  await page.setInputFiles('#statementFile', { name: 'ekstre.pdf', mimeType: 'application/pdf', buffer: await textPdf(env.browser) });
  await page.click('#statementAnalyze');
  await page.waitForFunction(() => statementRows.length === 3, null, { timeout: 20000 });
  await context.close();
});
