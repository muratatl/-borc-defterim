'use strict';
// Tur 5 #1: uygulama tamamen yerel. Açılışta ve kullanım sırasında HİÇBİR dış alan adına istek gitmez;
// Supabase (bulut) kodu, betiği ve CSP izinleri yoktur. Tüm veriler sentetiktir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { launch, ROOT, baseData } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const ok = (u, origin) => u.startsWith(origin) || u.startsWith('blob:') || u.startsWith('data:');

test('açılış ve tüm ekranlarda kullanım sırasında dış alan adına istek gitmez', async () => {
  const context = await env.browser.newContext({ serviceWorkers: 'allow' });
  const requests = [];
  context.on('request', r => requests.push(r.url()));
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  await context.addInitScript(s => { if (!sessionStorage.getItem('__s')) { localStorage.setItem('borcDefterim_v3', s); sessionStorage.setItem('__s', '1'); } }, JSON.stringify(baseData({
    debts: [{ id: 'd1', name: 'Örnek kredi', amount: 1000, remaining: 800, monthly: 100, day: 5, recurring: false, installments: 10, status: 'active' }],
    cards: [{ id: 'c1', name: 'Örnek kart', amount: 300, limit: 1000, status: 'active' }],
    subscriptions: [{ id: 's1', name: 'Örnek abonelik', amount: 99.9, frequency: 'monthly', nextDate: '2026-12-20', status: 'active' }],
    expenses: [{ id: 'e1', name: 'Örnek', amount: 10, category: 'Market', date: '2026-12-01' }]
  })));
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  for (const t of ['overview', 'debts', 'cards', 'subscriptions', 'expenses', 'statement', 'calendar', 'history', 'settings', 'data']) await page.evaluate(tab => switchTab(tab), t);
  await Promise.all([page.waitForEvent('download'), page.evaluate(() => exportData())]);
  await page.evaluate(() => { data.expenses.push({ id: 'e2', name: 'Yeni', amount: 5, category: 'Market', date: '2026-12-02' }); return save(); });
  await page.reload();
  await page.waitForFunction(() => window.__bdReady === true);
  await page.waitForTimeout(500);
  assert.deepEqual(requests.filter(u => !ok(u, env.origin)), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Supabase kodu, betiği ve CSP izni yok; connect-src yalnızca self', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /supabase|jsdelivr|emailRedirectTo|cloudSignIn|cloudBackup|cloudRestore/i);
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];
  assert.match(csp, /connect-src 'self';/);
  assert.doesNotMatch(csp, /https?:/, 'CSP hiçbir dış adrese izin vermemeli');
  for (const f of ['sw.js', 'scripts/csp.js', 'README.md']) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /supabase\.co|supabase-js/i, f);
});

test('eski sürümden kalan bulut oturumu ve bulut tercihleri açılışta silinir; diğer tercihler korunur', async () => {
  const context = await env.browser.newContext({ serviceWorkers: 'block' });
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  await context.addInitScript(() => { if (!sessionStorage.getItem('__s')) { localStorage.setItem('sb-ornekproje-auth-token', '{"access_token":"sentetik"}'); localStorage.setItem('bd_local_owner_uid', 'sentetik-uid'); localStorage.setItem('bd_last_backup', '2026-01-01T00:00:00Z'); localStorage.setItem('bd_theme', 'dark'); sessionStorage.setItem('__s', '1'); } });
  const page = await context.newPage();
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.ok(!keys.some(k => /^sb-|bd_local_owner_uid|bd_last_backup/.test(k)), keys.join(','));
  assert.ok(keys.includes('bd_theme'));
  await context.close();
});
