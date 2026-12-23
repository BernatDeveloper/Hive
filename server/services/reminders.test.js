import { test } from 'node:test'
import assert from 'node:assert/strict'
import { effectiveStart, reminderPayload, reminderState, deliver, pushTransport } from './reminders.js'

test('effectiveStart: evento de día completo dispara a las 09:00 de la zona de la sala', () => {
  const ev = { start: '2026-01-15' }
  assert.equal(effectiveStart(ev, 'Atlantic/Canary'), Date.UTC(2026, 0, 15, 9, 0))
})

test('effectiveStart: evento de día completo usa la zona de la sala, no la de otra', () => {
  const ev = { start: '2026-01-15' }
  const canary = effectiveStart(ev, 'Atlantic/Canary')   // 09:00 = 09:00 UTC en invierno
  const sydney = effectiveStart(ev, 'Australia/Sydney')  // 09:00 = 22:00 UTC del día anterior (verano austral)
  assert.notEqual(canary, sydney)
})

test('effectiveStart: un evento con hora es un instante UTC, sea cual sea la zona de la sala', () => {
  // Las 20:00 de Madrid en invierno se guardan como 19:00Z.
  const ev = { start: '2026-01-15T19:00:00.000Z' }
  assert.equal(effectiveStart(ev, 'Europe/Madrid'), Date.UTC(2026, 0, 15, 19, 0))
  assert.equal(effectiveStart(ev, 'Australia/Sydney'), Date.UTC(2026, 0, 15, 19, 0))
})

test('effectiveStart: en verano tampoco se desplaza', () => {
  assert.equal(effectiveStart({ start: '2026-07-15T18:00:00.000Z' }, 'Europe/Madrid'), Date.UTC(2026, 6, 15, 18, 0))
})

test('effectiveStart: hora sin indicador de zona (datos antiguos) = hora de pared de la sala', () => {
  assert.equal(effectiveStart({ start: '2026-01-15T20:00' }, 'Europe/Madrid'), Date.UTC(2026, 0, 15, 19, 0))
})

const START = Date.UTC(2026, 0, 15, 19, 0)
const MIN = 60_000

test('reminderState: espera, envía a su hora y caduca pasado el comienzo', () => {
  assert.equal(reminderState(START, 30, START - 31 * MIN), 'pending')
  assert.equal(reminderState(START, 30, START - 30 * MIN), 'due')
  assert.equal(reminderState(START, 30, START + 10 * MIN), 'due')     // servidor caído un rato
  assert.equal(reminderState(START, 30, START + 16 * MIN), 'expired') // ya no sirve de nada
})

test('reminderPayload: dice lo que falta de verdad y de qué sala es', () => {
  const ev = { id: 'e1', room: 'familia', title: 'Cena' }
  const body = left => reminderPayload(ev, START, START - left).body
  assert.equal(body(5 * MIN - 10_000), 'Empieza en 5 minutos · familia')
  assert.equal(body(MIN), 'Empieza en 1 minuto · familia')
  assert.equal(body(60 * MIN), 'Empieza en 1 h · familia')
  assert.equal(body(90 * MIN), 'Empieza en 1 h 30 min · familia')
  assert.equal(body(1440 * MIN), 'Es dentro de 1 día · familia')
  assert.equal(body(2880 * MIN), 'Es dentro de 2 días · familia')
  assert.equal(body(-MIN), 'Empieza ahora · familia')
  assert.deepEqual(reminderPayload(ev, START, START), { title: 'Cena', body: 'Empieza ahora · familia', url: '/#room=familia&event=e1', eventId: 'e1' })
})

test('reminderPayload: el enlace aguanta nombres de sala con espacios y símbolos', () => {
  const { url } = reminderPayload({ id: 'e1', room: 'Casa & piso #2', title: 'Cena' }, START, START)
  const params = new URLSearchParams(url.slice(url.indexOf('#') + 1))
  assert.equal(params.get('room'), 'Casa & piso #2')
  assert.equal(params.get('event'), 'e1')
})

const failure = statusCode => Object.assign(new Error('x'), { statusCode })
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/e', p256dh: 'k', auth: 'a' }

test('deliver: pide prioridad alta y caducidad, y reintenta los fallos pasajeros', async () => {
  const calls = []
  pushTransport.send = async (_sub, _body, options) => {
    calls.push(options)
    if (calls.length < 3) throw failure(503)
  }
  assert.deepEqual(await deliver(SUB, {}, { ttl: 900, delays: [0, 0] }), { ok: true })
  assert.equal(calls.length, 3)
  assert.equal(calls[0].urgency, 'high')
  assert.equal(calls[0].TTL, 900)
})

test('deliver: un rechazo definitivo no se reintenta', async () => {
  let calls = 0
  pushTransport.send = async () => { calls++; throw failure(403) }
  assert.deepEqual(await deliver(SUB, {}, { ttl: 900, delays: [0, 0] }), { ok: false, status: 403 })
  assert.equal(calls, 1)
})
