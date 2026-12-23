// Actualización controlada: un SW nuevo se queda en "waiting" hasta que el
// cliente manda 'skip-waiting' (tras confirmar el usuario). Ver client/src/pwa.ts.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', () => { return }) // passthrough, no interfiere con Socket.io
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
})

self.addEventListener('push', (event) => {
  // Siempre hay que mostrar algo: iOS retira la suscripción si un push no
  // acaba en una notificación.
  let data = {}
  try { data = event.data?.json() ?? {} } catch { /* contenido no legible */ }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Recordatorio', {
      body: data.body || '',
      tag: data.eventId,
      icon: '/icon-192.png',
      data: { url: data.url || '/' }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      // Solo sirve una ventana de la app ('/'), no la de privacidad.
      const open = wins.find((w) => 'focus' in w && new URL(w.url).pathname === '/')
      if (!open) return clients.openWindow(url)
      // Navegar recargaría la app; el enlace se le pasa por mensaje.
      // El mensaje primero: que no se pierda si el navegador rechaza el foco.
      open.postMessage({ type: 'open-url', url })
      return open.focus()
    })
  )
})
