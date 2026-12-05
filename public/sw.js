const CACHE_NAME = 'lifepulse-v1';
const URLS = ['/', '/index.html', '/manifest.json'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(URLS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(clients.claim());
});

self.addEventListener('fetch', e => {
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});

// Push notification
self.addEventListener('push', e => {
  const data = e.data?.json() || {};
  e.waitUntil(
    self.registration.showNotification(data.title || 'LifePulse NG 🌿', {
      body: data.body || 'Care to share a bit of your day with me? 😌',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'daily-pulse',
      renotify: true,
      data: { url: '/' }
    })
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window' }).then(list => {
      for (const client of list) {
        if ('focus' in client) { client.focus(); return; }
      }
      if (clients.openWindow) return clients.openWindow('/');
    })
  );
});

// Message from page to schedule notification
self.addEventListener('message', e => {
  if (e.data?.type === 'SCHEDULE_NOTIF') {
    scheduleAt(e.data.hour, e.data.minute);
  }
});

function scheduleAt(hour, minute) {
  const now = new Date();
  const target = new Date();
  target.setHours(hour, minute, 0, 0);
  if (target <= now) target.setDate(target.getDate() + 1);
  const delay = target - now;
  setTimeout(async () => {
    await self.registration.showNotification('LifePulse NG 🌿', {
      body: 'Care to share a bit of your day with me? 😌',
      icon: '/icon-192.png',
      tag: 'daily-pulse',
      data: { url: '/' }
    });
    scheduleAt(hour, minute); // reschedule for next day
  }, delay);
}
