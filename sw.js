const CACHE_NAME = 'masquerade-netfirst-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Chỉ xử lý request cùng origin (tránh can thiệp linh tinh)
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(req));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    // 1. Thử lấy bản mới nhất từ mạng (có thể thêm timeout nếu mạng chập chờn)
    const freshResponse = await fetch(request, { cache: 'no-store' });

    // Chỉ cache response hợp lệ (status 200, kiểu basic)
    if (freshResponse && freshResponse.status === 200 && freshResponse.type === 'basic') {
      await cache.put(request, freshResponse.clone());
    }
    return freshResponse;
  } catch (err) {
    // 2. Mất mạng hoặc lỗi -> lấy từ cache
    const cachedResponse = await cache.match(request);
    if (cachedResponse) return cachedResponse;

    // Fallback về index.html nếu là điều hướng trang
    if (request.mode === 'navigate') {
      const fallback = await cache.match('./index.html');
      if (fallback) return fallback;
    }
    throw err;
  }
}