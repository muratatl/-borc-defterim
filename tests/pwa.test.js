'use strict';
// Denetim #4: sw.js ve manifest ./icons/... yolunu kullanıyor, ikonlar kökteydi.
// cache.addAll 404 aldığı için service worker hiç kurulmuyordu.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, openApp } = require('./helpers');

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('manifest ve HTML içindeki tüm ikon yolları erişilebilir', async () => {
  const app = await openApp(env);
  const urls = await app.page.evaluate(async () => {
    const m = await (await fetch('./manifest.json')).json();
    const links = [...document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"]')].map(l => l.getAttribute('href'));
    return [...m.icons.map(i => i.src), ...links];
  });
  for (const u of urls) {
    const status = await app.page.evaluate(async u => (await fetch(u, { cache: 'no-store' })).status, u);
    assert.equal(status, 200, u);
  }
  await app.context.close();
});

test('manifest maskable ikon olarak maskable-512.png kullanır', async () => {
  const app = await openApp(env);
  const m = await app.page.evaluate(async () => (await fetch('./manifest.json')).json());
  const maskable = m.icons.filter(i => String(i.purpose).includes('maskable'));
  assert.equal(maskable.length, 1);
  assert.equal(maskable[0].src, './icons/maskable-512.png');
  await app.context.close();
});

test('service worker kurulur, sayfayı kontrol eder ve uygulama çevrimdışı açılır', async () => {
  const app = await openApp(env, { serviceWorkers: 'allow' });
  const ok = await app.page.evaluate(async () => {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 5000))]);
    return !!(reg && reg.active);
  });
  assert.ok(ok, 'service worker etkinleşmedi');
  await app.page.reload();
  await app.page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await app.context.setOffline(true);
  await app.page.reload();
  await app.page.waitForFunction(() => typeof render === 'function');
  assert.equal(await app.page.textContent('.brand'), 'Borç Defterim');
  await app.context.close();
});
