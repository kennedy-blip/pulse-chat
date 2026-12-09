import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
const CACHE = `pulse-shell-${version}`;
const cachedAssets = [...immutable, ...assets];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(cachedAssets);
    // Cache the HTML entry point only if available. A failed shell request must not
    // prevent an otherwise valid service-worker update from installing.
    try { const response = await fetch('/'); if (response.ok) await cache.put('/', response); } catch {}
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('pulse-shell-') && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try { const response = await fetch(request); if (response.ok && new URL(request.url).pathname === '/') await cache.put('/', response.clone()); return response; }
      catch { return (await cache.match('/')) || new Response('Pulse Chat is offline and the app shell has not been cached yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } }); }
    })());
  } else if (cachedAssets.includes(new URL(request.url).pathname)) {
    event.respondWith(caches.match(request).then(response => response || fetch(request)));
  }
});


self.addEventListener('message', event => {
  if (event.data?.type !== 'PULSE_LOCAL_NOTIFICATION') return;
  const { title, options } = event.data;
  event.waitUntil(self.registration.showNotification(title || 'Pulse Chat', options || {}));
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {
    payload = { body: event.data?.text?.() || 'You have a new message.' };
  }
  event.waitUntil((async () => {
    const openClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (openClients.some(client => client.visibilityState === 'visible')) return;
    await self.registration.showNotification(payload.title || 'Pulse Chat', {
      body: payload.body || 'You have a new message.',
      icon: payload.icon || '/pulse-icon.svg',
      badge: payload.badge || '/pulse-icon.svg',
      tag: payload.tag || 'pulse-chat-push',
      data: { url: payload.url || '/' },
      renotify: false
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if (client.url.startsWith(self.location.origin) && 'focus' in client) {
        await client.focus();
        client.postMessage({ type: 'PULSE_NOTIFICATION_OPEN', url: target });
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
