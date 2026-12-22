import { savePushSubscription, deletePushSubscription, isSubscribedToRoom, getRoomSubscription, hasRoomFor, useSession } from '../db/index.js'
import { deliver } from '../services/reminders.js'
import { createRateLimiter } from '../lib/rateLimit.js'
import { LIMITS } from '../config/limits.js'
import { withinQuota } from './quota.js'
import { safeAuthedOn, safeOn } from './handler.js'
import { isAuthedFor } from './helpers.js'
import { MAX, str, isValidPushSubscription } from './validate.js'

const subscribeLimiter = createRateLimiter({ windowMs: 3_600_000, max: LIMITS.subscribePushPerHour })

const savedLimiter = createRateLimiter({ windowMs: 3_600_000, max: LIMITS.savedPushPerHour })

// Aviso de prueba: comprueba el recorrido completo hasta este móvil.
const testLimiter = createRateLimiter({ windowMs: 60_000, max: 5 })

function testError(status) {
  if (status === 404 || status === 410) return 'El registro de este dispositivo había caducado. Desactiva y vuelve a activar los avisos.'
  return `El servicio de avisos rechazó el envío${status ? ` (código ${status})` : ''}.`
}

export function registerPushHandlers(io, socket) {
  safeAuthedOn(socket, 'subscribe-push', 'push-error', { message: 'No se pudo registrar el dispositivo' }, ({ room, subscription }) => {
    if (!isValidPushSubscription(subscription)) {
      return socket.emit('push-error', { message: 'No se admite el servicio de avisos de este navegador.' })
    }
    if (!subscribeLimiter(socket.id).allowed) {
      return socket.emit('push-error', { message: 'Demasiados intentos de registrar este dispositivo. Inténtalo más tarde.' })
    }
    // Volver a suscribir un dispositivo que ya está no ocupa cupo nuevo.
    if (!isSubscribedToRoom(room, subscription.endpoint) && !withinQuota(socket, 'push-error', 'push_subscription', room)) return
    savePushSubscription(room, subscription)
    socket.emit('push-subscribed')
  })

  // Activar los avisos en todas las salas guardadas sin tener que entrar en
  // cada una. La prueba de acceso es la sesión de cada sala; no da acceso a
  // ella ni dice por qué se ha saltado alguna.
  safeOn(socket, 'subscribe-push-saved', 'push-error', { message: 'No se pudieron activar los avisos en tus salas' }, ({ subscription, rooms }, ack) => {
    if (typeof ack !== 'function') return
    const valid = isValidPushSubscription(subscription) && Array.isArray(rooms) && rooms.length <= MAX.savedRooms
    if (!valid || !savedLimiter(socket.id).allowed) return ack({ rooms: [] })
    const registered = []
    for (const entry of rooms) {
      const { name, token } = entry ?? {}
      if (!str(name, MAX.roomName) || !str(token, MAX.token) || !useSession(name, token)) continue
      if (!isSubscribedToRoom(name, subscription.endpoint) && !hasRoomFor('push_subscription', name, 1)) continue
      savePushSubscription(name, subscription)
      registered.push(name)
    }
    ack({ rooms: registered })
  })

  // El navegador tiene una sola suscripción para todas las salas: solo el
  // servidor sabe si esta avisa.
  safeAuthedOn(socket, 'push-status', 'push-error', { message: 'No se pudo consultar los avisos' }, ({ room, endpoint }, ack) => {
    if (typeof ack !== 'function' || !str(endpoint, MAX.pushEndpoint)) return
    ack({ subscribed: isSubscribedToRoom(room, endpoint) })
  })

  safeAuthedOn(socket, 'test-push', 'push-error', { message: 'No se pudo enviar el aviso de prueba' }, async ({ room, endpoint }, ack) => {
    if (typeof ack !== 'function' || !str(endpoint, MAX.pushEndpoint)) return
    if (!testLimiter(socket.id).allowed) return ack({ ok: false, error: 'Demasiadas pruebas seguidas. Espera un minuto.' })
    const sub = getRoomSubscription(room, endpoint)
    if (!sub) return ack({ ok: false, error: 'Este dispositivo no está registrado en la sala. Desactiva y vuelve a activar los avisos.' })
    const payload = { title: 'Aviso de prueba', body: `Los avisos funcionan · ${room}`, url: '/', eventId: `test-${room}` }
    const result = await deliver(sub, payload, { ttl: 60, delays: [1_000] })
    ack(result.ok ? { ok: true } : { ok: false, error: testError(result.status) })
  })

  safeOn(socket, 'unsubscribe-push', 'push-error', { message: 'No se pudo cancelar la suscripción' }, ({ room, endpoint }) => {
    if (!str(endpoint, MAX.pushEndpoint)) return
    // Con `room` hay que estar dentro de ella. Sin `room` (cliente anterior) se
    // borran todas: basta haber entrado en alguna, porque el endpoint es un
    // identificador opaco no adivinable.
    if (room === undefined ? !socket.data.authedRooms?.size : !isAuthedFor(socket, room)) return
    deletePushSubscription(endpoint, room)
    socket.emit('push-unsubscribed')
  })
}
