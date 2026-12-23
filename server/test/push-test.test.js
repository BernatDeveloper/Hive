import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { pushTransport } from '../services/reminders.js'
import { getRoomSubscriptions } from '../db/index.js'

let server, socket
const sent = []
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/phone'

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.0.1')
  socket.emit('create-room', { name: 'prueba', password: 'password-123' })
  await once(socket, 'room-created')
  socket.emit('join-room', { name: 'prueba', password: 'password-123' })
  await once(socket, 'access-granted')
  socket.emit('subscribe-push', { room: 'prueba', subscription: { endpoint: ENDPOINT, keys: { p256dh: 'k', auth: 'a' } } })
  await once(socket, 'push-subscribed')
})
after(async () => { socket.close(); await server.close() })

const ask = endpoint => emitAck(socket, 'test-push', { room: 'prueba', endpoint })

test('test-push: envía solo a este dispositivo', async () => {
  pushTransport.send = async (sub, body) => { sent.push({ sub, body: JSON.parse(body) }) }
  assert.deepEqual(await ask(ENDPOINT), { ok: true })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].sub.endpoint, ENDPOINT)
  assert.match(sent[0].body.body, /prueba/)
})

test('test-push: un dispositivo no registrado recibe el motivo', async () => {
  const res = await ask('https://fcm.googleapis.com/fcm/send/otro')
  assert.equal(res.ok, false)
  assert.match(res.error, /registrado/)
})

test('test-push: si el servicio dice que el registro caducó, se borra y se avisa', async () => {
  pushTransport.send = async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }) }
  const res = await ask(ENDPOINT)
  assert.equal(res.ok, false)
  assert.match(res.error, /caducado/)
  assert.deepEqual(getRoomSubscriptions('prueba'), [])
})
