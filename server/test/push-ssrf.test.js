import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { deliver, pushTransport } from '../services/reminders.js'
import { savePushSubscription, getRoomSubscriptions } from '../db/index.js'

let server, socket
const INTERNAL = 'https://127.0.0.1:9/internal'
const keys = { p256dh: 'k', auth: 'a' }

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.1.1')
  socket.emit('create-room', { name: 'ssrf', password: 'password-123' })
  await once(socket, 'room-created')
})
after(async () => { socket.close(); await server.close() })

test('subscribe-push rechaza un destino que no es un servicio push', async () => {
  socket.emit('subscribe-push', { room: 'ssrf', subscription: { endpoint: INTERNAL, keys } })
  assert.match((await once(socket, 'push-error')).message, /No se admite/)
  assert.deepEqual(getRoomSubscriptions('ssrf'), [])
})

test('subscribe-push-saved tampoco lo acepta', async () => {
  const res = await emitAck(socket, 'subscribe-push-saved', { subscription: { endpoint: INTERNAL, keys }, rooms: [] })
  assert.deepEqual(res, { rooms: [] })
})

test('una fila ya guardada con otro destino no se envía y se borra', async () => {
  let calls = 0
  pushTransport.send = async () => { calls++ }
  savePushSubscription('ssrf', { endpoint: INTERNAL, keys })
  const [sub] = getRoomSubscriptions('ssrf')
  assert.deepEqual(await deliver(sub, {}, { ttl: 60 }), { ok: false })
  assert.equal(calls, 0)
  assert.deepEqual(getRoomSubscriptions('ssrf'), [])
})
