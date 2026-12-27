'use strict';

const CACHE_PREFIX = 'shot-record-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v2';
const SCOPE_URL = self.registration.scope;
const INDEX_URL = new URL('index.html', SCOPE_URL).href;
const MANIFEST_URL = new URL('manifest.webmanifest', SCOPE_URL).href;
const ICON_URL = new URL('icon.svg', SCOPE_URL).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // アプリ本体を最優先で個別に保存する。一括 addAll の失敗で
    // アプリ本体までキャッシュされない状態を避ける。
    const response = await fetch(INDEX_URL, { cache: 'reload' });
    if (!response.ok) throw new Error('アプリ本体を取得できません: ' + response.status);
    await cache.put(INDEX_URL, response.clone());
    await cache.put(SCOPE_URL, response.clone());

    // manifest とアイコンは補助ファイル。取得失敗で本体のオフライン化を妨げない。
    for (const url of [MANIFEST_URL, ICON_URL]) {
      try {
        const asset = await fetch(url, { cache: 'reload' });
        if (asset.ok) await cache.put(url, asset);
      } catch (_) {}
    }
  })());
  // skipWaiting は呼ばない。利用中の画面を突然切り替えない。
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE_URL)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(INDEX_URL, response.clone());
          await cache.put(SCOPE_URL, response.clone());
        }
        return response;
      } catch (_) {
        return (await caches.match(request)) ||
          (await caches.match(INDEX_URL)) ||
          (await caches.match(SCOPE_URL)) ||
          new Response('オフライン用データがまだ準備されていません。オンラインで開き直してください。', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (_) {
      return new Response('', { status: 503, statusText: 'Offline' });
    }
  })());
});
