// Keeps the app itself on the device, so it opens without internet. Never touches records or Google.
// The two lines below are written by scripts/stamp.js.
const VERSION = '1961a5ae186e';
const FILES = {"config.js":"nkwK3V2BZmpc9v2SqpkF+qPFgTeckNboSJrZRDJZ304=","icons/icon-192.png":"6j3oneC1yQD5MhSX7rw8+UMbC+2+srR5EcN7EpFNFV0=","icons/icon-512.png":"WyCoXcSjQdUyjoZAKrVSo5l63m4+kSa5AKjhoXaSaTc=","icons/icon-maskable-512.png":"PN+SyiG3ANZxhSosURi2WRH8D8wTzj9lo1PbvWqjfV0=","./":"YP1avy5zPntiGN5nGoNUtFBAWjK9JI03nAqDQadMIOE=","js/app.js":"UULFOU/cD30PIywmYX8EOnZK2KyutoidRjnNYoC72h0=","js/autosync.js":"gBctK2WQJE+yCpgLis8WK264hPAOeGRyA87pD1D41Qk=","js/coinkeeper.js":"/LPa5GcD0huW4x9xKhTyG3UekUXev1iqsFJk1ei/poo=","js/coins.js":"AZFh78wyt56FQWXzIdlpFOrU0J26jWgAPfR5JNeAtjQ=","js/core.js":"msCGJBjoUjUKHT/Ytx5qrbLupwbmbrUaZ66r/cz6vAc=","js/csv.js":"4P/oJh6Gm2BPlMrxZmlPoSN2M7klMAiRtA7b2tQITNk=","js/demo.js":"JxibDFBaALdb710veDny4kKO0CAqxUbRn1MC66KqZ4k=","js/entry.js":"96DEfGiIuA6+b1QIjlDvm+4SqdhFwNzeCyzN7bckR3A=","js/google.js":"2e1G0cVu9MqJheb3BBioHAupYAMJBB4AK0Z4z6hjYZU=","js/icons.js":"kQ48vuKBqzT5/x9G7YliegXFeF4eB3nYZyThzQEW9jo=","js/importer.js":"iqRdBTIhKenNVNuHMUokxhqxUezrnY4jidVsMjqJsYo=","js/lock.js":"JHjrbW5N1miaX+2diOAy6YPvwvUJE+wR/F53T7mMvt4=","js/queries.js":"7wLvWSTFWqSEP8GrGH+VTXzjQN4PFcCZIuv9IhK5Ouw=","js/query-worker.js":"Nsc84hiCpjzLUjEl+KgmZBu6BBbp3KGORiBPJbYNU6I=","js/query.js":"pnRCuIwmdY4yl/NpqV146EXgQupWUI0SdzLsvx7SHDI=","js/records.js":"egbAP0hlmqQiqAvckUQrNGRxnMmPa1UtZpT4Umf4Fvg=","js/reports.js":"jV5nD2J7RynscZiY3ItZJWQK+gtVuggz/P2DCb8WCi8=","js/settings.js":"ntsjyMq2olZh9m90afox2mXccwsXVXgm6UCSxRUfImg=","js/sheet.js":"JuTO4cIHO0xgBxme+fz+Uok2qpXgF17vFNDydcUTqd0=","js/store.js":"+JyZGvxhLM2h33c3jsRT/e7A+uvJqhWi6R2e8Pc4dyo=","js/tags.js":"Wf9JsOoWFWUlnedPY9uzn1HRlHdwVTE3GBpUwIH2Rnc=","js/ui.js":"IDu69nRXLfnDIcj4GvAxdtCmOK1MTVefsWmI5/szB24=","js/version.js":"91KcrWe82fobCDFC9PDQ56r2aeOez4tNC5EW6kC1Zb4=","manifest.webmanifest":"yBIqF18UDwrJtI7PE4ugjJ3BM6xxmr0F0cE7XRDAiYQ=","privacy.html":"vUjTFrpbtHDjX8uSIHpIrzoY0XyflDnQIXekXAbMz74=","style.css":"zeJ8hxpG191/HB3y+Ni9LzZ7Qy5v7x+7ZBzwGOPi018=","vendor/sql-wasm.js":"1qnMI07xEExJ1cN1a8XIXjEiE+nQcv3NtFIwiaUdD80=","vendor/sql-wasm.wasm":"aRj9VMEZIBG4WvA2WoGUEShbtVebmuanMId4oXUKJ2U=","vendor/sql.js-LICENSE.txt":"YKP25Neym0MhNZ5oOzbPGY0k9Y4kWCBw9W5vqJ1e4r4="};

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
