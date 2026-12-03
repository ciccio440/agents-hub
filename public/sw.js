// Strategia: NETWORK-FIRST per i file dell'app. La cache serve solo come
// fallback offline, così modifiche a JS/CSS/HTML si vedono subito al reload
// (la cache-first causava file vecchi serviti per giorni).
const CACHE = 'hub-v7';

const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/manifest.webmanifest',
  '/js/app.js',
  '/js/api.js',
  '/js/agents.js',
  '/js/bus.js',
  '/js/chat.js',
  '/js/dots.js',
  '/js/errors.js',
  '/js/models.js',
  '/js/office.js',
  '/js/projects.js',
  '/js/proposals.js',
  '/js/quick.js',
  '/js/work.js',
  '/js/push.js',
  '/js/roster.js',
  '/js/scene3d.js',
  '/js/workers.js',
  '/js/state.js',
  '/js/voice.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(SHELL.map((path) => cache.add(path)))),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const key = request.mode === 'navigate' ? '/index.html' : request;

  event.respondWith(
    fetch(request, { cache: 'no-store' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(key, copy));
        }
        return response;
      })
      .catch(() => caches.match(key).then((cached) => cached || caches.match('/index.html'))),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const target = payload.url || (payload.agentId ? `/agente/${payload.agentId}` : '/');
  event.waitUntil(
    self.registration.showNotification(payload.title || 'HUB // UFFICIO', {
      body: payload.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.tag || 'hub',
      renotify: true,
      data: { url: target },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'open', url: target });
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type !== 'open') return;
  event.waitUntil(self.clients.openWindow(event.data.url || '/'));
});
