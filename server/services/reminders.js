import webpush from '../config/webpush.js'
import { getPendingReminderEvents, markReminderSent } from '../db/events.js'
import { getRoomSubscriptions, deletePushSubscription } from '../db/push.js'
import { zonedWallTimeToInstant } from '../lib/time.js'
import { logger } from '../lib/logger.js'
import { isAllowedPushEndpoint } from './pushEndpoint.js'

const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/
// Margen tras el comienzo durante el que un aviso atrasado (servidor caído o
// reiniciando) todavía sirve.
const GRACE_MS = 15 * 60_000
const RETRY_DELAYS_MS = [2_000, 10_000]

// Instante en que empieza el evento. Con hora, el cliente guarda un instante
// UTC ("…Z"): se usa tal cual. La zona de la sala solo hace falta cuando no hay
// instante: día completo (se avisa respecto a las 09:00) y datos sin zona.
export function effectiveStart(ev, timeZone) {
  if (ev.start.length === 10) return zonedWallTimeToInstant(`${ev.start}T09:00`, timeZone)
  if (HAS_ZONE.test(ev.start)) return Date.parse(ev.start)
  return zonedWallTimeToInstant(ev.start, timeZone)
}

export function reminderState(start, offsetMinutes, now) {
  const fireTime = start - offsetMinutes * 60_000
  if (now < fireTime) return 'pending'
  return now <= start + GRACE_MS ? 'due' : 'expired'
}

// Lo que falta de verdad, no la antelación elegida: un evento creado a menos
// tiempo del comienzo que su antelación avisa al momento.
function reminderBody(msLeft) {
  const minutes = Math.ceil(msLeft / 60_000)
  if (minutes <= 0) return 'Empieza ahora'
  if (minutes >= 1440) {
    const days = Math.round(minutes / 1440)
    return `Es dentro de ${days} ${days === 1 ? 'día' : 'días'}`
  }
  if (minutes < 60) return `Empieza en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`
  const rest = minutes % 60
  return `Empieza en ${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`
}

// Al tocar el aviso se abre ese evento. Va en el fragmento (#) para que la sala
// no llegue a los logs de quien sirve la app.
const eventUrl = ev => `/#${new URLSearchParams({ room: ev.room, event: ev.id })}`

// Con avisos en varias salas, hace falta saber de cuál es cada uno.
export function reminderPayload(ev, start, now) {
  return { title: ev.title, body: `${reminderBody(start - now)} · ${ev.room}`, url: eventUrl(ev), eventId: ev.id }
}

// Objeto para que los tests sustituyan el envío real.
export const pushTransport = {
  send: (subscription, body, options) => webpush.sendNotification(subscription, body, options),
}

// Envía a un dispositivo. `urgency: high` evita que el móvil en reposo lo
// aplace; `ttl` (segundos) es cuánto lo guarda el servicio si está sin red.
export async function deliver(sub, payload, { ttl, delays = RETRY_DELAYS_MS }) {
  // Filas guardadas antes de que se validara el destino.
  if (!isAllowedPushEndpoint(sub.endpoint)) {
    deletePushSubscription(sub.endpoint)
    logger.warn('push subscription con destino no admitido eliminada')
    return { ok: false }
  }
  const subscription = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }
  const options = { TTL: ttl, urgency: 'high', timeout: 10_000 }
  for (let attempt = 0; ; attempt++) {
    try {
      await pushTransport.send(subscription, JSON.stringify(payload), options)
      return { ok: true }
    } catch (err) {
      const status = err.statusCode
      // 410 Gone / 404: la suscripción caducó — borrarla para no reintentar
      // ni dejar que la tabla crezca con suscripciones muertas.
      if (status === 404 || status === 410) {
        deletePushSubscription(sub.endpoint)
        logger.info(`push subscription caducada eliminada (${status})`)
        return { ok: false, status }
      }
      const transient = status === undefined || status === 429 || status >= 500
      if (!transient || attempt >= delays.length) {
        // `body` trae el motivo del rechazo (Apple lo explica ahí).
        logger.error('push', err.body ? new Error(`${status}: ${err.body}`) : err)
        return { ok: false, status }
      }
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
  }
}

export async function sendPushToRoom(room, payload, options) {
  const results = await Promise.all(getRoomSubscriptions(room).map(s => deliver(s, payload, options)))
  const sent = results.filter(r => r.ok).length
  return { sent, failed: results.length - sent }
}

function runReminderTick() {
  try {
    const now = Date.now()
    for (const ev of getPendingReminderEvents()) {
      const start = effectiveStart(ev, ev.timezone)
      const state = reminderState(start, ev.reminder_offset, now)
      if (state === 'pending') continue
      // Se marca antes de enviar: la siguiente pasada no debe duplicarlo.
      markReminderSent(ev.id)
      if (state !== 'due') continue
      const ttl = Math.max(300, Math.round((start + GRACE_MS - now) / 1000))
      sendPushToRoom(ev.room, reminderPayload(ev, start, now), { ttl })
        .then(({ sent, failed }) => logger.info(`recordatorio ${ev.id}: ${sent} enviados, ${failed} fallidos`))
        .catch(e => logger.error('reminderSend', e))
    }
  } catch (e) {
    logger.error('reminderTick', e)
  }
}

export function startReminderScheduler() {
  setInterval(runReminderTick, 20_000)
  runReminderTick() // primera pasada inmediata
}
