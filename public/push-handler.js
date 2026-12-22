/* LINSORA Push & Notification Handler (imported by Workbox PWA Service Worker) */

const LINSORA_DEFAULT_ICON = '/pwa-192x192.png';

function buildLinsoraNotificationOptions(payload) {
  const title =
    (payload && typeof payload.title === 'string' && payload.title.trim()) ||
    'يوجد لديك رسالة جديدة';
  const body =
    (payload && typeof payload.body === 'string' && payload.body.trim()) ||
    'افتح LINSORA لقراءة الرسالة والرد عليها.';
  const tag =
    (payload && typeof payload.tag === 'string' && payload.tag) ||
    'linsora-message';

  return {
    title,
    options: {
      body,
      icon: (payload && payload.icon) || LINSORA_DEFAULT_ICON,
      badge: (payload && payload.badge) || LINSORA_DEFAULT_ICON,
      tag,
      renotify: true,
      requireInteraction: false,
      vibrate: [180, 90, 180],
      dir: 'rtl',
      lang: (payload && payload.lang) || 'ar',
      data: {
        url: (payload && payload.url) || '/',
        linkView: (payload && payload.linkView) || 'chat',
        linkTargetId: (payload && payload.linkTargetId) || '',
        notificationId: (payload && payload.notificationId) || '',
      },
    },
  };
}

// Web Push event (delivers notification even when the browser tab/window or installed PWA is closed)
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }
  const { title, options } = buildLinsoraNotificationOptions(payload);
  event.waitUntil(self.registration.showNotification(title, options));
});

// Client postMessage channel for backgrounded/minimized tab OS notifications
self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'SHOW_NOTIFICATION') return;
  const { title, options } = buildLinsoraNotificationOptions(msg.payload || {});
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const linkView = data.linkView || 'chat';
  const linkTargetId = data.linkTargetId || '';
  const targetParams = new URLSearchParams();
  if (linkView) targetParams.set('view', linkView);
  if (linkTargetId) targetParams.set('conversationId', linkTargetId);
  const targetUrl = `${self.location.origin}/?${targetParams.toString()}`;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            client.postMessage({
              type: 'LINSORA_NOTIFICATION_CLICK',
              linkView,
              linkTargetId,
              notificationId: data.notificationId || '',
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
