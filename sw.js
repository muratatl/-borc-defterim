'use strict';
const CACHE_NAME = 'borc-defterim-v8-shell-11';
const APP_SHELL = ['./', './index.html', './manifest.json', './js/schema.js', './js/storage.js', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/maskable-512.png'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('borc-defterim-v8-') && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Aynı kökten gelen istekler ağ öncelikli: çevrimiçiyken her zaman güncel index.html ve js/ dosyaları
// birlikte gelir (sürüm karışmaz); ağ yoksa önbellekteki kopya kullanılır.
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase and CDN calls must use the network.
  const isNav = request.mode === 'navigate';
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(isNav ? './index.html' : request, response.clone());
      }
      return response;
    } catch (_) {
      const cached = isNav ? ((await caches.match('./index.html')) || (await caches.match('./'))) : await caches.match(request);
      return cached || new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});
