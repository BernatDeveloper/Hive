import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { isSubscribedToRoom, savePushSubscription } from '../db/index.js'
import { LIMITS } from '../config/limits.js'

let server, socket
const tokens = {}
const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/phone', keys: { p256dh: 'k', auth: 'a' } }

async function makeRoom(name, ip) {
  const creator = connect(server.url, ip)
  creator.emit('create-room', { name, password: 'password-123' })
  await once(creator, 'room-created')
  creator.emit('join-room', { name, password: 'password-123' })
  tokens[name] = (await once(creator, 'access-granted')).session_token
  creator.close()
}

before(async () => {
  server = await startTestServer()
  await makeRoom('casa', '10.9.0.1')
  await makeRoom('piso', '10.9.0.2')
  await makeRoom('ajena', '10.9.0.3')
  socket = connect(server.url, '10.9.0.4') // no entra en ninguna sala
})
after(async () => { socket.close(); await server.close() })

const register = (rooms, sub = subscription) => emitAck(socket, 'subscribe-push-saved', { subscription: sub, rooms })

test('registra el aviso en las salas guardadas sin entrar en ellas', async () => {
  const res = await register([{ name: 'casa', token: tokens.casa }, { name: 'piso', token: tokens.piso }])
  assert.deepEqual(res, { rooms: ['casa', 'piso'] })
  assert.ok(isSubscribedToRoom('casa', subscription.endpoint))
  assert.ok(isSubscribedToRoom('piso', subscription.endpoint))
})

test('sin una sesión válida de esa sala no registra nada', async () => {
  const res = await register([
    { name: 'ajena', token: 'inventado' }, { name: 'ajena', token: tokens.casa },
    { name: 'ajena' }, null, { name: 'no-existe', token: tokens.casa },
  ])
  assert.deepEqual(res, { rooms: [] })
  assert.ok(!isSubscribedToRoom('ajena', subscription.endpoint))
})

test('no da acceso a la sala', async () => {
  await register([{ name: 'casa', token: tokens.casa }])
  let answered = false
  socket.emit('push-status', { room: 'casa', endpoint: subscription.endpoint }, () => { answered = true })
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(answered, false)
})

test('respeta el cupo de dispositivos de cada sala', async () => {
  const before = LIMITS.maxPerRoom.push_subscription
  LIMITS.maxPerRoom.push_subscription = 1
  savePushSubscription('ajena', { ...subscription, endpoint: 'https://fcm.googleapis.com/fcm/send/otro' })
  const res = await register([{ name: 'ajena', token: tokens.ajena }, { name: 'casa', token: tokens.casa }])
  LIMITS.maxPerRoom.push_subscription = before
  assert.deepEqual(res, { rooms: ['casa'] }) // casa ya lo tenía: no ocupa cupo
})

test('payload inválido o demasiado grande: no hace nada', async () => {
  assert.deepEqual(await register('casa'), { rooms: [] })
  assert.deepEqual(await register(Array(51).fill({ name: 'casa', token: tokens.casa })), { rooms: [] })
  assert.deepEqual(await register([{ name: 'casa', token: tokens.casa }], { endpoint: 'x' }), { rooms: [] })
})
