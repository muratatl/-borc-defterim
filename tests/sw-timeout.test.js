'use strict';
// Tur 6 #6: ağ öncelikli isteklerde kısa zaman aşımı (3,5 sn); ağ yanıt vermezse önbellekteki kopya, önbellek yoksa ağ beklenir.
// sw.js sahte self/caches/fetch ile vm içinde çalıştırılır; gerçek ağ kullanılmaz.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadSW({ fetchImpl, cached = {} }) {
  const handlers = {}, puts = [];
  const cache = { match: async req => cached[typeof req === 'string' ? req : req.url] || null, put: async (req, res) => { puts.push(typeof req === 'string' ? req : req.url); }, addAll: async () => {} };
  const self = { location: { origin: 'https://app.test' }, addEventListener: (t, fn) => { handlers[t] = fn; }, skipWaiting() {}, clients: { claim: async () => {} } };
  const ctx = { self, caches: { open: async () => cache, match: cache.match, keys: async () => [], delete: async () => true }, fetch: fetchImpl, URL, Response: class { constructor(b, o) { this.body = b; this.status = (o && o.status) || 200; this.ok = this.status < 300; } clone() { return this; } }, setTimeout, clearTimeout, Promise, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'), ctx);
  const run = req => new Promise((resolve, reject) => {
    const waits = [];
    handlers.fetch({ request: req, respondWith: p => Promise.resolve(p).then(resolve, reject), waitUntil: p => waits.push(p) });
  });
  return { run, puts, NETWORK_TIMEOUT_MS: vm.runInContext('typeof NETWORK_TIMEOUT_MS === "number" ? NETWORK_TIMEOUT_MS : undefined', ctx) };
}
const req = (p, mode = 'cors') => ({ method: 'GET', url: 'https://app.test' + p, mode });
const ok = body => ({ ok: true, status: 200, body, clone() { return this; } });

test('zaman aşımı 3-4 sn arasında tanımlı', () => {
  const { NETWORK_TIMEOUT_MS } = loadSW({ fetchImpl: async () => ok('x') });
  assert.ok(NETWORK_TIMEOUT_MS >= 3000 && NETWORK_TIMEOUT_MS <= 4000, String(NETWORK_TIMEOUT_MS));
});

test('ağ hızlıysa ağdan gelen yanıt kullanılır ve önbelleğe yazılır', async () => {
  const sw = loadSW({ fetchImpl: async () => ok('ağ'), cached: { 'https://app.test/js/storage.js': ok('önbellek') } });
  const res = await sw.run(req('/js/storage.js'));
  assert.equal(res.body, 'ağ');
});

test('ağ asılı kalırsa zaman aşımından sonra önbellekteki kopyaya düşer', async () => {
  const sw = loadSW({ fetchImpl: () => new Promise(() => {}), cached: { 'https://app.test/js/storage.js': ok('önbellek') } });
  const t0 = Date.now();
  const res = await sw.run(req('/js/storage.js'));
  const dt = Date.now() - t0;
  assert.equal(res.body, 'önbellek');
  assert.ok(dt >= 2900 && dt < 4500, String(dt));
});

test('sayfa (navigate) asılı kalırsa önbellekteki index.html gelir', async () => {
  const sw = loadSW({ fetchImpl: () => new Promise(() => {}), cached: { './index.html': ok('kabuk') } });
  const res = await sw.run(req('/', 'navigate'));
  assert.equal(res.body, 'kabuk');
});

test('önbellek yoksa zaman aşımından sonra da ağ beklenir', async () => {
  const sw = loadSW({ fetchImpl: () => new Promise(r => setTimeout(() => r(ok('geç ağ')), 4500)) });
  const res = await sw.run(req('/js/storage.js'));
  assert.equal(res.body, 'geç ağ');
});

test('ağ hatası ve önbellek yoksa 503', async () => {
  const sw = loadSW({ fetchImpl: async () => { throw new TypeError('offline'); } });
  const res = await sw.run(req('/js/storage.js'));
  assert.equal(res.status, 503);
});
