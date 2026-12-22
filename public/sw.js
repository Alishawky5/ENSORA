/* Fallback Service Worker when PWA SW is not yet active */
importScripts('/push-handler.js');

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
