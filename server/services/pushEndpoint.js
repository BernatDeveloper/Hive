// El endpoint de una suscripción push lo manda el cliente y el servidor le hace
// un POST: sin una lista cerrada, cualquiera con una sala podría apuntarlo a la
// red interna (SSRF). Solo se aceptan los servicios push de los navegadores.
const HOSTS = ['fcm.googleapis.com', 'android.googleapis.com'] // Chrome y derivados
const SUFFIXES = [
  '.push.services.mozilla.com', // Firefox
  '.push.apple.com',            // Safari e iOS
  '.notify.windows.com',        // Edge
]

// Forma estricta (sin usuario, puerto ni barras invertidas) en vez de `new URL`:
// web-push vuelve a leer la URL con `url.parse`, y los dos analizadores no
// siempre ven el mismo host en una URL rara.
const SHAPE = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/[^\s\\]*$/i

export function isAllowedPushEndpoint(endpoint) {
  if (typeof endpoint !== 'string') return false
  const host = SHAPE.exec(endpoint)?.[1].toLowerCase()
  if (!host) return false
  return HOSTS.includes(host) || SUFFIXES.some(suffix => host.endsWith(suffix))
}
