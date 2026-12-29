// Keeps the app itself on the device, so it opens without internet. Never touches records or Google.
// The two lines below are written by scripts/stamp.js.
const VERSION = '079739ad0c47';
const FILES = {"config.js":"3gb9ErLLfDX1l8TmgHN03qnYubJ9l21vQk2lD9kJqXI=","icons/icon-192.png":"6j3oneC1yQD5MhSX7rw8+UMbC+2+srR5EcN7EpFNFV0=","icons/icon-512.png":"WyCoXcSjQdUyjoZAKrVSo5l63m4+kSa5AKjhoXaSaTc=","icons/icon-maskable-512.png":"PN+SyiG3ANZxhSosURi2WRH8D8wTzj9lo1PbvWqjfV0=","./":"YP1avy5zPntiGN5nGoNUtFBAWjK9JI03nAqDQadMIOE=","js/app.js":"Qa+HGYo0mPh7JKemrV4j5UfjqnLIkZBUel0tCq9FCBs=","js/autosync.js":"X0qv4ukEXyQu8MaWX07IvWHsijVyTiCR5HyAdHOxw6c=","js/coinkeeper.js":"/LPa5GcD0huW4x9xKhTyG3UekUXev1iqsFJk1ei/poo=","js/coins.js":"gdtpZ1MLI8eQUjsNcBMQfM3WGESSu9u8Dt2upJnROZo=","js/core.js":"msCGJBjoUjUKHT/Ytx5qrbLupwbmbrUaZ66r/cz6vAc=","js/csv.js":"4P/oJh6Gm2BPlMrxZmlPoSN2M7klMAiRtA7b2tQITNk=","js/demo.js":"JxibDFBaALdb710veDny4kKO0CAqxUbRn1MC66KqZ4k=","js/entry.js":"5RWwHvzo8CGSBsJLZG9NXP+mtbTf3fpnjPFLZFWw5Rc=","js/google.js":"q4ACOJ7B4OYKuPBEYcfIG/KRQ94aIdNP5BMrbfeyxh8=","js/icons.js":"kQ48vuKBqzT5/x9G7YliegXFeF4eB3nYZyThzQEW9jo=","js/importer.js":"iqRdBTIhKenNVNuHMUokxhqxUezrnY4jidVsMjqJsYo=","js/lock.js":"JHjrbW5N1miaX+2diOAy6YPvwvUJE+wR/F53T7mMvt4=","js/queries.js":"CSU9fkaP4bMlhvaiEeOZ0/FXW8TsCXADz1nSucWUUcU=","js/query-worker.js":"Nsc84hiCpjzLUjEl+KgmZBu6BBbp3KGORiBPJbYNU6I=","js/query.js":"pnRCuIwmdY4yl/NpqV146EXgQupWUI0SdzLsvx7SHDI=","js/records.js":"OhrLDQAaTaXLq63KwRgijualrfm1GwD0rtSoZKk+CIk=","js/reports.js":"1o85gc1deSu+owl3QR2xEj6+8C4XGFkCtq2ScJz8nu8=","js/settings.js":"ntsjyMq2olZh9m90afox2mXccwsXVXgm6UCSxRUfImg=","js/sheet.js":"JuTO4cIHO0xgBxme+fz+Uok2qpXgF17vFNDydcUTqd0=","js/store.js":"Grd0/9ypHEeq8SLUNgOTutIZXkEGiKMhHLICkuJyMrU=","js/tags.js":"Wf9JsOoWFWUlnedPY9uzn1HRlHdwVTE3GBpUwIH2Rnc=","js/ui.js":"IDu69nRXLfnDIcj4GvAxdtCmOK1MTVefsWmI5/szB24=","js/version.js":"GHCNBtYfL9C+5Ju4RU7vKiCouS18+wempFRBL+TAeSM=","manifest.webmanifest":"yBIqF18UDwrJtI7PE4ugjJ3BM6xxmr0F0cE7XRDAiYQ=","privacy.html":"vUjTFrpbtHDjX8uSIHpIrzoY0XyflDnQIXekXAbMz74=","style.css":"hW/hiUB3utCFdkPsvwJGRRyMiFnMOZP6n06H2SzYRjQ=","vendor/sql-wasm.js":"1qnMI07xEExJ1cN1a8XIXjEiE+nQcv3NtFIwiaUdD80=","vendor/sql-wasm.wasm":"aRj9VMEZIBG4WvA2WoGUEShbtVebmuanMId4oXUKJ2U=","vendor/sql.js-LICENSE.txt":"YKP25Neym0MhNZ5oOzbPGY0k9Y4kWCBw9W5vqJ1e4r4="};

const CACHE = `my-coins-${VERSION}`;
addEventListener('install', (e) => {
  // A new address and the fingerprint of every file: a file that is still the old one somewhere on the way stops
  // the update, which is tried again at the next visit. So files of two versions never mix.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(Object.entries(FILES).map(([f, sum]) => new Request(`${f}?v=${VERSION}`, { cache: 'reload', integrity: `sha256-${sum}` })))).then(() => skipWaiting()));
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
