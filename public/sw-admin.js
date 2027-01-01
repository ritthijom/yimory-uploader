// YIMORY Studio Admin-only Service Worker (scoped to /admin)
// ไม่แคช /api/* เพื่อให้ข้อมูลคิวออเดอร์และสิทธิ์ Admin อัปเดตสดเสมอ
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) {
    return;
  }
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request, { cache: 'no-cache' }));
    return;
  }
  event.respondWith(fetch(event.request));
});
