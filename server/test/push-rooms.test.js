import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { getRoomSubscriptions } from '../db/index.js'

let server
const open = []
let ips = 0

before(async () => { server = await startTestServer() })
after(async () => {
  for (const s of open) s.close()
  await server.close()
})

const PASSWORD = 'password-123'
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device'
const subscription = { endpoint: ENDPOINT, keys: { p256dh: 'k', auth: 'a' } }

function client() {
  const s = connect(server.url, `10.9.0.${++ips}`)
  open.push(s)
  return s
}

// Sala nueva con un socket dentro y el dispositivo suscrito a sus avisos.
async function subscribedRoom(name) {
  const s = client()
  s.emit('create-room', { name, password: PASSWORD })
  await once(s, 'room-created')
  const granted = once(s, 'access-granted')
  s.emit('join-room', { name, password: PASSWORD })
  const { session_token: token } = await granted
  s.emit('subscribe-push', { room: name, subscription })
  await once(s, 'push-subscribed')
  return { s, token }
}

const endpoints = room => getRoomSubscriptions(room).map(x => x.endpoint)

test('un dispositivo puede tener avisos en varias salas a la vez', async () => {
  await subscribedRoom('m-a')
  await subscribedRoom('m-b')
  assert.deepEqual(endpoints('m-a'), [ENDPOINT])
  assert.deepEqual(endpoints('m-b'), [ENDPOINT])
})

test('desactivar en una sala no toca las demás', async () => {
  await subscribedRoom('u-a')
  const b = await subscribedRoom('u-b')
  b.s.emit('unsubscribe-push', { room: 'u-b', endpoint: ENDPOINT })
  await once(b.s, 'push-unsubscribed')
  assert.deepEqual(endpoints('u-b'), [])
  assert.deepEqual(endpoints('u-a'), [ENDPOINT])
})

test('no se pueden quitar los avisos de una sala en la que no se ha entrado', async () => {
  await subscribedRoom('x-a')
  const b = await subscribedRoom('x-b')
  b.s.emit('unsubscribe-push', { room: 'x-a', endpoint: ENDPOINT })
  await assert.rejects(once(b.s, 'push-unsubscribed', 300))
  assert.deepEqual(endpoints('x-a'), [ENDPOINT])
})

test('salir de la sala borra sus avisos, también si se salió sin conexión', async () => {
  const a = await subscribedRoom('l-a')
  const b = await subscribedRoom('l-b')
  await emitAck(a.s, 'leave-room', { name: 'l-a', token: a.token, pushEndpoint: ENDPOINT })
  assert.deepEqual(endpoints('l-a'), [])
  assert.deepEqual(endpoints('l-b'), [ENDPOINT])
  // Un socket que no ha entrado demuestra que es suyo con el token.
  await emitAck(client(), 'leave-room', { name: 'l-b', token: b.token, pushEndpoint: ENDPOINT })
  assert.deepEqual(endpoints('l-b'), [])
})

test('sin token ni acceso, leave-room no borra avisos ajenos', async () => {
  await subscribedRoom('n-a')
  await emitAck(client(), 'leave-room', { name: 'n-a', token: 'inventado', pushEndpoint: ENDPOINT })
  assert.deepEqual(endpoints('n-a'), [ENDPOINT])
})
