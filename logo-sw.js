'use strict';

// Кэшируем только эмблемы: HTML, данные матчей и аналитика проходят мимо worker.
const CACHE = 'ubl-team-logos-v1';
const TTL = 7 * 24 * 60 * 60 * 1000;
const pending = new Map();
const logoPath = new URL('__team-logo__', self.registration.scope).pathname;
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.type !== 'forget-team-logo' || typeof event.data.url !== 'string' || !/^https:\/\//i.test(event.data.url)) return;
  const key = new URL(`__team-logo__?url=${encodeURIComponent(event.data.url)}`, self.registration.scope);
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.delete(key);
      key.searchParams.set('cached-at', '1');
      await cache.delete(key);
    } catch { /* Хранилище может быть недоступно. */ }
  })());
});

async function loadLogo(request, target) {
  let cache, cached, stamp;
  const timestampKey = new URL(request.url);
  timestampKey.searchParams.set('cached-at', '1');
  try {
    cache = await caches.open(CACHE);
    [cached, stamp] = await Promise.all([cache.match(request), cache.match(timestampKey)]);
    if (cached && stamp && Date.now() - Number(await stamp.text()) < TTL) return cached;
  } catch { /* Например, хранилище отключено настройками браузера. */ }
  try {
    const response = await fetch(target, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
    if (!response.ok && response.type !== 'opaque') return cached || response;
    if (cache) {
      try {
        await cache.put(request, response.clone());
        await cache.put(timestampKey, new Response(String(Date.now())));
      } catch { /* Нехватка места не мешает отдать загруженную эмблему. */ }
    }
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname !== logoPath || event.request.destination !== 'image') return;
  const target = url.searchParams.get('url');
  if (!target || !/^https:\/\//i.test(target)) return;
  // Одна команда в нескольких матчах вызывает только один внешний запрос.
  if (!pending.has(target)) pending.set(target, loadLogo(event.request, target).finally(() => pending.delete(target)));
  event.respondWith(pending.get(target).then(response => response.clone()));
});
