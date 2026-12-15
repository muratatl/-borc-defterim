'use strict';
const CACHE_NAME = 'borc-defterim-v8-shell-19';
// Depoya alınmış dış kütüphaneler (vendor/) ayrı ve kalıcı önbellekte: dosya yolları sürümle birlikte değişmediği için
// kütüphane güncellenince VENDOR_CACHE adı artırılır. Uygulama güncellemelerinde silinmez.
const VENDOR_CACHE = 'borc-defterim-vendor-1';
const NETWORK_TIMEOUT_MS = 3500;
const APP_SHELL = ['./', './index.html', './manifest.json', './js/version.js', './js/schema.js', './js/storage.js', './js/parsers/common.js', './js/parsers/generic.js', './js/parsers/input.js', './js/reminders.js', './js/notify.js', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/maskable-512.png'];
// Ekstre içe aktarma (Excel/PDF) kurulumda önbelleğe alınır; OCR dosyaları (~13 MB) yalnızca ilk kullanımda önbelleğe girer.
const VENDOR_PRECACHE = ['./vendor/xlsx/xlsx.full.min.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    const vendor = await caches.open(VENDOR_CACHE);
    const missing = [];
    for (const f of VENDOR_PRECACHE) if (!(await vendor.match(f))) missing.push(f);
    if (missing.length) await vendor.addAll(missing);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const stale = name => (name.startsWith('borc-defterim-v8-') && name !== CACHE_NAME) || (name.startsWith('borc-defterim-vendor-') && name !== VENDOR_CACHE);
    await Promise.all(names.filter(stale).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Aynı kökten gelen istekler ağ öncelikli: çevrimiçiyken güncel index.html ve js/ dosyaları birlikte gelir;
// ağ yoksa ya da NETWORK_TIMEOUT_MS içinde yanıt vermezse önbellekteki kopya kullanılır (ağ yanıtı gelince önbellek yine güncellenir).
// vendor/ altındaki kütüphaneler değişmez: önce önbellek, yoksa ağdan alınıp önbelleğe yazılır.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Uygulama dış istek yapmaz; olası dış istekler önbelleğe alınmaz.
  if (url.pathname.includes('/vendor/')) {
    event.respondWith((async () => {
      const cache = await caches.open(VENDOR_CACHE);
      const hit = await cache.match(request, { ignoreSearch: true });
      if (hit) return hit;
      const response = await fetch(request);
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })());
    return;
  }
  const isNav = request.mode === 'navigate';
  const fromCache = async () => isNav ? ((await caches.match('./index.html')) || (await caches.match('./'))) : await caches.match(request);
  const network = fetch(request).then(async response => {
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(isNav ? './index.html' : request, response.clone());
    }
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  event.respondWith((async () => {
    // Ağ NETWORK_TIMEOUT_MS içinde yanıt vermezse önbellekteki kopya; önbellekte yoksa ağ beklenmeye devam eder.
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS); });
    try {
      const first = await Promise.race([network, timeout]);
      if (first) return first;
      const cached = await fromCache();
      if (cached) return cached;
      return await network;
    } catch (_) {
      return (await fromCache()) || new Response('', { status: 503, statusText: 'Offline' });
    } finally { clearTimeout(timer); }
  })());
});
