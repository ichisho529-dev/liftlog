// オフラインで起動するためのサービスワーカー
// 方針：まずネットから最新版を取りに行き（3秒まで待つ）、
//       取れなければ前回保存しておいた版を使う。
//       → 更新は通信できるときに自動で反映され、圏外でも起動できる。
const CACHE = 'liftlog';
const TIMEOUT_MS = 3000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', './index.html'])));
  self.skipWaiting();
});

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return; // ntfy など外部への通信はそのまま通す（保存しない）
  e.respondWith(fromNetwork(e.request).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

function fromNetwork(req) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(reject, TIMEOUT_MS); // 電波が弱いときに待たされすぎないように
    fetch(req).then(res => {
      clearTimeout(timer);
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy)); // 最新版を保存しておく
      resolve(res);
    }, err => { clearTimeout(timer); reject(err); });
  });
}
