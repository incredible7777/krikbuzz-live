const cacheName = 'krikbuzz-v2'
const assets = []
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const home = await fetch('/', { cache: 'reload' })
      await cache.addAll([
        '/stadium.webp',
        '/logo.svg',
        '/manifest.webmanifest',
        '/icon-192.png',
        '/icon-512.png',
        ...assets,
      ])
      await cache.put('/', home)
      await self.skipWaiting()
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('krikbuzz-') && key !== cacheName) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    url.origin !== location.origin ||
    url.pathname.startsWith('/api/') ||
    event.request.method !== 'GET'
  )
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      const saved = await cache.match(event.request)
      if (url.pathname.startsWith('/assets/') && saved) return saved
      try {
        const res = await fetch(event.request)
        if (res.ok) await cache.put(event.request, res.clone())
        return res
      } catch {
        return saved ?? Response.error()
      }
    })(),
  )
})
self.addEventListener('push', (event) => {
  const { title, body } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      tag: 'krikbuzz-wicket',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/'))
})
