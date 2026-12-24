// Офлайн-режим: сразу отдаём копию из кэша, а в фоне скачиваем свежую.
// Новые файлы включаются все вместе при следующем запуске, чтобы старые и новые не смешались.
// Добавляешь файл в FILES — увеличь номер в CACHE.
const CACHE = 'gym-tracker-v5';
const NEXT = `${CACHE}-next`;
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'logic.js', 'body.js', 'store.js', 'workout.js', 'progress.js', 'training.js', 'platform.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

/** addAll записывает либо все файлы, либо ни одного. */
const download = async (name) =>
  (await caches.open(name)).addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })));

/** Переносит скачанный набор в рабочий кэш. Если прервать на середине, следующий запуск повторит перенос. */
async function useNext() {
  const next = await caches.open(NEXT);
  const requests = await next.keys();
  if (!requests.length) return;
  const cache = await caches.open(CACHE);
  await Promise.all(requests.map(async (r) => cache.put(r, await next.match(r))));
  await caches.delete(NEXT);
}

/** no-store: иначе браузер после обновления берёт часть файлов из своей памяти, версии смешиваются и экран пустой. */
const fresh = (r) => {
  const headers = new Headers(r.headers);
  headers.set('Cache-Control', 'no-store');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
};
const answer = async (request) => {
  const saved = await (await caches.open(CACHE)).match(request);
  return saved ? fresh(saved) : fetch(request);
};

self.addEventListener('install', (e) => {
  e.waitUntil(download(CACHE).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gym-tracker-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.mode !== 'navigate') { e.respondWith(answer(e.request)); return; }
  const ready = useNext().catch(() => {});
  e.respondWith(ready.then(() => answer(e.request)));
  e.waitUntil(ready.then(() => download(NEXT)).catch(() => { /* нет сети: остаёмся на текущей версии */ }));
});
