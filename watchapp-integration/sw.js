'use strict';

const CACHE_PREFIX = 'shot-record-shell-';
const CACHE_NAME = CACHE_PREFIX + 'v3';
const SCOPE_URL = self.registration.scope;
const INDEX_URL = new URL('index.html', SCOPE_URL).href;
const MANIFEST_URL = new URL('manifest.webmanifest', SCOPE_URL).href;
const ICON_URL = new URL('icon.svg', SCOPE_URL).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await fetch(INDEX_URL, { cache: 'reload' });
    if (!response.ok) throw new Error('アプリ本体を取得できません: ' + response.status);
    await cache.put(INDEX_URL, response.clone());
    await cache.put(SCOPE_URL, response.clone());

    for (const url of [MANIFEST_URL, ICON_URL]) {
      try {
        const asset = await fetch(url, { cache: 'reload' });
        if (asset.ok) await cache.put(url, asset);
      } catch (_) {}
    }
    // 検証用ページでは更新版をすぐ有効化し、次回起動から新しいキャッシュ方式を使う。
    await self.skipWaiting();
  })());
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
    // 起動・画面遷移はキャッシュを最優先。機内モードでも通信待ちにしない。
    event.respondWith((async () => {
      return (await caches.match(INDEX_URL)) ||
        (await caches.match(SCOPE_URL)) ||
        (await caches.match(request)) ||
        fetch(request);
    })());

    // オンライン時だけ、次回起動用に最新HTMLをバックグラウンドで更新する。
    event.waitUntil((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(INDEX_URL, response.clone());
          await cache.put(SCOPE_URL, response.clone());
        }
      } catch (_) {}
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
