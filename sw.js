/* 一度開けば、電波がなくても使えるようにするしくみ。
   アプリを直した時は、VERSION の数字を1つ上げてください。 */
const VERSION = 'mk-v1.4.1';
const FILES = ['./', './index.html', './style.css', './app.js', './guide.js', './guide/fruit-swap.jpg', './guide/fruit-mix.jpg', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // 電波がある時は新しいものを、ない時は保存しておいたものを使う
  e.respondWith(
    // 毎回サーバーに新しい版がないか確かめる（古い画面が残らないように）
    fetch(req, { cache: 'no-cache' }).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
