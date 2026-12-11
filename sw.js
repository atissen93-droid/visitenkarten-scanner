/* Service Worker: speichert die App-Dateien für den Offline-Betrieb. Keine Kontaktdaten. */
const VERSION = 'vk-v2.0.0';
const FILES = [
  './', './index.html', './css/style.css', './js/app.js', './js/parser.js', './js/db.js', './js/formats.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './js/ppocr.js', './lib/ort/ort.wasm.min.js', './lib/ort/ort-wasm-simd-threaded.mjs', './lib/ort/ort-wasm-simd-threaded.wasm',
  './lib/models/det.ort', './lib/models/rec.onnx', './lib/models/dict.txt'
  // Tesseract (Reserve) wird erst bei Bedarf geladen und dann zwischengespeichert.
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'version') e.source.postMessage({ version: VERSION }); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // nur eigene Dateien
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }))
  );
});
