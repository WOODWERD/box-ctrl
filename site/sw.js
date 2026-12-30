// Offline copy of the app. Online always gets the newest files; the saved copy is only the fallback (BX-E12).
// no-cache makes the browser check with GitHub every time, so its own 10-minute copy can't hold back a new version.
// All WOODWERD tools share one web address, so this clears only Box Ctrl's own old copies.
const VERSION = 'box-ctrl-x0.1.25';
const FILES = ['./', 'index.html', 'guide.html', 'github.html', 'img/github-connect.png', 'img/github-synced.png', 'tokens.css', 'styles.css', 'chrome.js', 'core.js', 'icons.js', 'catalog.js', 'label.js', 'labels.js', 'sizes.js', 'draw.js', 'match.js', 'names.js', 'linked.js', 'labelparts.css', 'app.js', 'github.js', 'sync.js', 'toolctrl.js', 'vendor/qrcode.mjs', 'manifest.webmanifest',
  'box-ctrl-template.xlsx', 'woodwerd-sample-logo.png', 'icon-192.png', 'icon-512.png', 'favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'fonts/Inter-Regular.woff2', 'fonts/Inter-Medium.woff2', 'fonts/Inter-SemiBold.woff2',
  'fonts/Inter-Bold.woff2', 'fonts/jetbrains-mono-latin-400-normal.woff2', 'fonts/jetbrains-mono-latin-500-normal.woff2'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('box-ctrl-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
