// Keeps the app itself on the device, so it opens without internet. Never touches records or Google.
// The two lines below are written by scripts/stamp.js.
const VERSION = '1ddf138ce5a2';
const FILES = ["./","config.js","icons/icon-192.png","icons/icon-512.png","icons/icon-maskable-512.png","js/app.js","js/autosync.js","js/coinkeeper.js","js/coins.js","js/core.js","js/csv.js","js/demo.js","js/entry.js","js/google.js","js/icons.js","js/importer.js","js/lock.js","js/queries.js","js/query-worker.js","js/query.js","js/records.js","js/reports.js","js/settings.js","js/sheet.js","js/store.js","js/tags.js","js/ui.js","manifest.webmanifest","privacy.html","style.css","vendor/sql-wasm.js","vendor/sql-wasm.wasm","vendor/sql.js-LICENSE.txt"];

const CACHE = `my-coins-${VERSION}`;
addEventListener('install', (e) => {
  // "reload" skips the browser's own copies, so files of two versions never mix.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => skipWaiting()));
});
addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('my-coins-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => clients.claim()));
});
addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' && !url.pathname.endsWith('/privacy.html') ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key, { ignoreSearch: true })) ?? fetch(e.request)));
});
