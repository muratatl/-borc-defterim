'use strict';
// Uçtan uca testler için ortak yardımcılar: depo kökünü statik olarak sunar,
// index.html'i gerçek Chromium'da açar. Dış ağ istekleri engellenir (uygulama hiç dış istek yapmamalı);
// böylece testler çevrimdışı ve deterministik çalışır.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function launch() {
  const { server, origin } = await startServer();
  const browser = await chromium.launch();
  return {
    origin, browser,
    async close() { await browser.close(); await new Promise(r => server.close(r)); }
  };
}

// Uygulamayı açar. seed verilirse sayfa yüklenmeden önce localStorage'a yazılır.
// dialogs: prompt/confirm için sırayla verilecek yanıtlar (prompt'a string, confirm'e true/false).
async function openApp(env, { seed = null, seedRaw = null, serviceWorkers = 'block', dialogs = [], date = null, timezoneId = undefined, notify = null } = {}) {
  const context = await env.browser.newContext({ serviceWorkers, ...(timezoneId ? { timezoneId } : {}) });
  await context.route(url => !url.href.startsWith(env.origin), route => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const answers = [...dialogs];
  const dialogLog = [];
  page.on('dialog', d => {
    dialogLog.push(d.message());
    const a = answers.length ? answers.shift() : (d.type() === 'prompt' ? null : true);
    if (a === false || a === null) d.dismiss(); else d.accept(typeof a === 'string' ? a : undefined);
  });
  if (date) await page.clock.setFixedTime(new Date(date));
  // notify: sahte bildirim adapter'ı seçenekleri ({ permission, grant }); verilirse sayfa yüklenmeden kurulur.
  if (notify) { await context.addInitScript(o => { window.__FAKE_NOTIFY_OPTS = o; }, notify); await context.addInitScript({ path: path.join(__dirname, 'fake-notify.js') }); }
  if (seed || seedRaw !== null) await context.addInitScript(([k, v]) => { if (!sessionStorage.getItem('__seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, ['borcDefterim_v3', seedRaw !== null ? seedRaw : JSON.stringify(seed)]);
  await page.goto(env.origin + '/index.html');
  await page.waitForFunction(() => window.__bdReady === true);
  return { page, context, errors, answers, dialogLog, stored: () => readStored(page), idb: key => readIdb(page, key) };
}

// Uygulamanın kalıcı verisini doğrudan IndexedDB'den okur (bekleyen yazmalar bittikten sonra).
async function readIdb(page, key) {
  await page.evaluate(() => window.BDStore && BDStore.idle());
  return page.evaluate(k => new Promise((resolve, reject) => {
    const r = indexedDB.open('borc-defterim');
    r.onsuccess = () => { const db = r.result; if (!db.objectStoreNames.contains('kv')) { db.close(); resolve(undefined); return; }
      const g = db.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { db.close(); resolve(g.result); }; g.onerror = () => reject(g.error); };
    r.onerror = () => reject(r.error);
  }), key);
}
async function readStored(page) { const t = await readIdb(page, 'data'); return t === undefined ? null : JSON.parse(t); }

// IndexedDB'ye doğrudan ham değer yazar (bozuk veri benzetimi için).
async function writeIdb(page, key, value) {
  await page.evaluate(([k, v]) => new Promise((resolve, reject) => {
    const r = indexedDB.open('borc-defterim');
    r.onsuccess = () => { const db = r.result; const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { db.close(); resolve(); }; t.onerror = () => reject(t.error); };
    r.onerror = () => reject(r.error);
  }), [key, value]);
}
// Bir düğmeye basıldığında inen dosyanın metnini döndürür.
async function downloadText(page, selector) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  const fs = require('fs');
  return { name: dl.suggestedFilename(), text: fs.readFileSync(await dl.path(), 'utf8') };
}

function baseData(extra = {}) {
  return { debts: [], cards: [], payments: [], subscriptions: [], snapshots: [], expenses: [], settings: { r3: true, r1: true, r0: true, expenseLimits: {}, monthlyIncome: 0 }, ...extra };
}

module.exports = { launch, openApp, baseData, readIdb, readStored, writeIdb, downloadText, ROOT };

// Ödeme formunu açar, alanları doldurur ve kaydeder (#13 sonrası ödeme akışı).
async function payViaForm(page, type, id, { amount, date, due, dueArg } = {}) {
  await page.evaluate(([t, i, d]) => d ? pay(t, i, d) : pay(t, i), [type, id, dueArg || null]);
  await page.waitForSelector('#modal.show #recordForm input[name=amount]');
  if (amount !== undefined) await page.fill('#recordForm input[name=amount]', String(amount));
  if (date !== undefined) await page.fill('#recordForm input[name=date]', date);
  if (due !== undefined) await page.selectOption('#recordForm select[name=due]', due);
  await page.click('#recordForm button[type=submit]');
  await page.waitForTimeout(50);
}
module.exports.payViaForm = payViaForm;
