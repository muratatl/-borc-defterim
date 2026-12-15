'use strict';
// Tur 4 CSP: <meta http-equiv="Content-Security-Policy"> default-src 'self' temelli; satır içi betikler yalnızca özetiyle (hash) izinli.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, ROOT } = require('./helpers');
const { policy, META_RE } = require('../scripts/csp.js');
const { textPdf, scannedPdf, xlsxFile } = require('./pdf-fixtures');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const html = () => fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

test('CSP meta etiketi var, güncel ve satır içi betiğe genel izin vermiyor', () => {
  const h = html();
  const m = h.match(META_RE);
  assert.ok(m, 'CSP meta etiketi yok');
  assert.equal(m[0], `<meta http-equiv="Content-Security-Policy" content="${policy(h)}">`, 'CSP güncel değil: node scripts/csp.js');
  const p = m[0];
  assert.match(p, /default-src 'self'/);
  assert.match(p, /object-src 'none'/);
  assert.match(p, /base-uri 'self'/);
  const scriptSrc = p.match(/script-src ([^;"]*)/)[1];
  assert.doesNotMatch(scriptSrc, /'unsafe-inline'|'unsafe-eval'|\*/);
  assert.ok(h.indexOf('Content-Security-Policy') < h.indexOf('<script'), 'CSP tüm betiklerden önce gelmeli');
});

async function openWithCsp() {
  const context = await env.browser.newContext({ serviceWorkers: 'block' });
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  const page = await context.newPage();
  await page.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
  page.on('dialog', d => d.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  return { context, page, errors };
}
// Engellenen dış istekler (Supabase CDN'i testte kapalı) CSP ihlali değildir; yalnızca CSP olaylarına bakılır.
const violations = page => page.evaluate(() => window.__csp);

test('CSP altında uygulama açılır, tüm ekranlar, formlar ve dışa aktarmalar ihlalsiz çalışır', async () => {
  const app = await openWithCsp();
  for (const t of ['overview', 'debts', 'cards', 'subscriptions', 'expenses', 'statement', 'calendar', 'history', 'settings']) await app.page.evaluate(tab => switchTab(tab), t);
  await app.page.evaluate(() => switchTab('expenses'));
  await app.page.click('[data-action="openForm"][data-type="expense"]');
  await app.page.fill('#recordForm input[name=name]', 'Kahve');
  await app.page.fill('#recordForm input[name=amount]', '40');
  await app.page.click('#recordForm button[type=submit]');
  await app.page.waitForFunction(() => data.expenses.length === 1);
  await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportData())]);
  await Promise.all([app.page.waitForEvent('download'), app.page.evaluate(() => exportCalendarICS())]);
  assert.deepEqual(await violations(app.page), []);
  assert.deepEqual(app.errors, []);
  await app.context.close();
});

test('CSP altında Excel, PDF ve OCR ekstre içe aktarma ihlalsiz çalışır', async () => {
  const app = await openWithCsp();
  await app.page.evaluate(() => switchTab('statement'));
  const run = async (name, buffer, n) => {
    await app.page.evaluate(() => { statementRows = []; });
    await app.page.setInputFiles('#statementFile', { name, mimeType: 'application/octet-stream', buffer });
    await app.page.click('#statementAnalyze');
    await app.page.waitForFunction(k => statementRows.length >= k, n, { timeout: 60000 });
  };
  await run('e.xlsx', xlsxFile(), 2);
  await run('e.pdf', await textPdf(env.browser), 3);
  await app.page.check('#statementOCR');
  await run('t.pdf', await scannedPdf(env.browser), 1);
  assert.deepEqual(await violations(app.page), []);
  await app.context.close();
});

test('CSP enjekte edilen satır içi betiği engeller', async () => {
  const app = await openWithCsp();
  await app.page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s); const d = document.createElement('div'); d.innerHTML = '<img src="x" onerror="window.__ran2=1">'; document.body.appendChild(d); });
  await app.page.waitForTimeout(200);
  assert.deepEqual(await app.page.evaluate(() => [window.__ran, window.__ran2]), [undefined, undefined]);
  assert.ok((await violations(app.page)).some(v => /script-src/.test(v)));
  await app.context.close();
});
