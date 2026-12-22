import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
const open = []

before(async () => { server = await startTestServer() })
after(async () => {
  for (const s of open) s.close()
  await server.close()
})

function client(ip) {
  const s = connect(server.url, ip)
  open.push(s)
  return s
}

async function createRoom(s, name) {
  s.emit('create-room', { name, password: 'password-123' })
  await once(s, 'room-created')
}

async function join(s, name, extra = {}) {
  const granted = once(s, 'access-granted')
  s.emit('join-room', { name, password: 'password-123', ...extra })
  return granted
}

const pause = () => new Promise(resolve => setTimeout(resolve, 200))
const event = { title: 'Evento', start: '2027-01-01', end: '2027-01-02' }

test('leave-room: deja de recibir difusiones de la sala y de poder escribir en ella', async () => {
  const stays = client('10.1.0.1')
  const leaves = client('10.1.0.2')
  await createRoom(stays, 'leave-a')
  await createRoom(stays, 'leave-b')
  await join(leaves, 'leave-a')

  await emitAck(leaves, 'leave-room', { name: 'leave-a' })
  await join(leaves, 'leave-b')

  const received = []
  leaves.on('event-created', e => received.push(e.room))
  stays.emit('create-event', { room: 'leave-a', event })
  await once(stays, 'event-created')
  await pause()
  assert.deepEqual(received, [])

  const seen = []
  stays.on('event-created', e => seen.push(e.room))
  leaves.emit('create-event', { room: 'leave-a', event })
  await pause()
  assert.deepEqual(seen, [])
})

test('leave-room: quien sale deja de figurar como conectado', async () => {
  const stays = client('10.2.0.1')
  const leaves = client('10.2.0.2')
  await createRoom(stays, 'leave-presence')
  await join(stays, 'leave-presence', { editor_name: 'Ana', device_id: 'device-ana-1' })
  await join(leaves, 'leave-presence', { editor_name: 'Berto', device_id: 'device-berto' })
  await pause()

  const presence = once(stays, 'presence')
  await emitAck(leaves, 'leave-room', { name: 'leave-presence' })
  const { people } = await presence
  assert.deepEqual(people.map(p => [p.name, p.online]), [['Ana', true], ['Berto', false]])
})

test('access-denied: solo el rechazo por credenciales lleva reason "credentials"', async () => {
  const s = client('10.3.0.1')
  const denied = () => new Promise(resolve =>
    s.once('access-denied', (message, details) => resolve({ message, details })))

  let next = denied()
  s.emit('join-room', { name: 'no-existe', password: 'password-123' })
  assert.deepEqual((await next).details, { reason: 'credentials' })

  // 10 intentos por IP y minuto: a partir del 11º es el límite, no la contraseña.
  for (let i = 0; i < 10; i++) {
    next = denied()
    s.emit('join-room', { name: 'no-existe', password: 'password-123' })
    await next
  }
  const limited = await next
  assert.match(limited.message, /demasiados/i)
  assert.equal(limited.details, undefined)
})
