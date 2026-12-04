// LifePulse NG Service Worker — handles push notifications
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));

self.addEventListener('push', e => {
  const data = e.data?.json() || {};
  e.waitUntil(
    self.registration.showNotification(data.title || 'LifePulse NG 🌿', {
      body: data.body || 'Care to share a bit of your day with me? 😌',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'daily-pulse',
      renotify: true,
      data: { url: data.url || 'https://lifepulseng.vercel.app/#daily' }
    })
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    clients.matchAll({ type: 'window' }).then(list => {
      const url = e.notification.data?.url || '/';
      for (const client of list) {
        if (client.url.includes('lifepulseng') && 'focus' in client) {
          client.focus();
          client.navigate(url);
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

// Schedule daily notification alarm
self.addEventListener('periodicsync', e => {
  if (e.tag === 'daily-pulse-reminder') {
    e.waitUntil(checkAndNotify());
  }
});

async function checkAndNotify() {
  const registration = self.registration;
  await registration.showNotification('LifePulse NG 🌿', {
    body: 'Care to share a bit of your day with me? 😌',
    tag: 'daily-pulse',
    data: { url: 'https://lifepulseng.vercel.app/#daily' }
  });
}
