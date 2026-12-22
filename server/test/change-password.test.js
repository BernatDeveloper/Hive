import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { db } from '../db/connection.js'
import { savePushSubscription, getRoomSubscriptions } from '../db/index.js'

let server
const open = []
let ips = 0

before(async () => { server = await startTestServer() })
after(async () => {
  for (const s of open) s.close()
  await server.close()
})

const OLD = 'password-123'
const NEW = 'otra-clave-456'

function client(ip = `10.8.0.${++ips}`) {
  const s = connect(server.url, ip)
  open.push(s)
  return s
}

function join(payload, s = client()) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('join-room sin respuesta')), 3000)
    s.once('access-granted', data => { clearTimeout(t); resolve({ ok: true, s, data }) })
    s.once('access-denied', (message, details) => { clearTimeout(t); resolve({ ok: false, s, message, details }) })
    s.emit('join-room', payload)
  })
}

async function room(name) {
  const s = client()
  s.emit('create-room', { name, password: OLD })
  await once(s, 'room-created')
  return join({ name, password: OLD, editor_name: 'Ana', device_id: 'device-ana-1' }, s)
}

const change = (s, name, extra = {}) => emitAck(s, 'change-room-password',
  { name, currentPassword: OLD, newPassword: NEW, device_id: 'device-ana-1', ...extra })
const pause = () => new Promise(resolve => setTimeout(resolve, 200))
const event = { title: 'Evento', start: '2027-01-01', end: '2027-01-02' }

test('tras el cambio solo valen la contraseña nueva y el token nuevo', async () => {
  const ana = await room('p-basic')
  const berto = await join({ name: 'p-basic', password: OLD })
  const res = await change(ana.s, 'p-basic')
  assert.equal(res.ok, true)

  assert.equal((await join({ name: 'p-basic', password: OLD })).ok, false)
  assert.equal((await join({ name: 'p-basic', token: ana.data.session_token })).ok, false)
  assert.equal((await join({ name: 'p-basic', token: berto.data.session_token })).ok, false)
  assert.equal((await join({ name: 'p-basic', token: res.session_token })).ok, true)
  assert.equal((await join({ name: 'p-basic', password: NEW })).ok, true)
})

test('los demás conectados reciben access-revoked y dejan de leer y escribir', async () => {
  const ana = await room('p-kick')
  const berto = await join({ name: 'p-kick', password: OLD, editor_name: 'Berto', device_id: 'device-berto' })
  await pause()

  const received = []
  berto.s.on('event-created', () => received.push('berto'))
  const revoked = once(berto.s, 'access-revoked')
  const presence = once(ana.s, 'presence')
  await change(ana.s, 'p-kick')
  assert.deepEqual(await revoked, { name: 'p-kick' })
  assert.deepEqual((await presence).people.map(p => [p.name, p.online]), [['Ana', true], ['Berto', false]])

  berto.s.emit('create-event', { room: 'p-kick', event })
  await pause()
  assert.equal(db.prepare('SELECT COUNT(*) n FROM event WHERE room = ?').get('p-kick').n, 0)

  // Quien la cambia sigue dentro.
  const mine = once(ana.s, 'event-created')
  ana.s.emit('create-event', { room: 'p-kick', event })
  await mine
  await pause()
  assert.deepEqual(received, [])
})

test('se borran los avisos push de la sala, no los de otras', async () => {
  const ana = await room('p-push')
  await room('p-push-other')
  const sub = id => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: 'k', auth: 'a' } })
  savePushSubscription('p-push', sub(1))
  savePushSubscription('p-push-other', sub(2))
  await change(ana.s, 'p-push')
  assert.equal(getRoomSubscriptions('p-push').length, 0)
  assert.equal(getRoomSubscriptions('p-push-other').length, 1)
})

test('con datos no válidos no cambia nada y responde con un error', async () => {
  const ana = await room('p-bad')
  const cases = [
    [{ currentPassword: 'no-es-esta' }, /actual/i],
    [{ newPassword: 'corta' }, /al menos 8/i],
    [{ newPassword: OLD }, /distinta/i],
    [{ newPassword: 'x'.repeat(201) }, /demasiado larga/i],
  ]
  for (const [extra, expected] of cases) {
    const res = await change(ana.s, 'p-bad', extra)
    assert.equal(res.ok, false)
    assert.match(res.error, expected)
  }
  assert.equal((await join({ name: 'p-bad', token: ana.data.session_token })).ok, true)
})

test('quien no ha entrado en la sala no puede cambiarla', async () => {
  await room('p-outsider')
  const res = await change(client(), 'p-outsider')
  assert.equal(res.ok, false)
  assert.equal((await join({ name: 'p-outsider', password: OLD })).ok, true)
})

test('el límite de intentos también cubre el cambio', async () => {
  const s = client('10.8.9.9')
  s.emit('create-room', { name: 'p-limit', password: OLD })
  await once(s, 'room-created')
  let res
  for (let i = 0; i < 10; i++) res = await change(s, 'p-limit', { currentPassword: 'mala-mala' })
  assert.match(res.error, /demasiados/i)
})

test('un join que verificaba la contraseña antigua mientras se cambiaba no entra', async () => {
  await room('p-race')
  // Cambia el hash justo después de que join-room lo lea, con scrypt en marcha.
  const original = db.prepare
  db.prepare = sql => {
    const statement = original.call(db, sql)
    if (sql !== 'SELECT * FROM room WHERE name = ?') return statement
    return {
      get: name => {
        const row = statement.get(name)
        db.prepare = original
        queueMicrotask(() => original.call(db, "UPDATE room SET password_hash = 'otro:hash' WHERE name = ?").run(name))
        return row
      },
    }
  }
  try {
    const res = await join({ name: 'p-race', password: OLD })
    assert.equal(res.ok, false)
    assert.deepEqual(res.details, { reason: 'credentials' })
  } finally {
    db.prepare = original
  }
})

const subscription = id => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: 'k', auth: 'a' } })

test('quien la cambia conserva los avisos de su dispositivo', async () => {
  const ana = await room('p-keep')
  savePushSubscription('p-keep', subscription('mine'))
  savePushSubscription('p-keep', subscription('theirs'))
  await change(ana.s, 'p-keep', { pushEndpoint: 'https://fcm.googleapis.com/fcm/send/mine' })
  assert.deepEqual(getRoomSubscriptions('p-keep').map(s => s.endpoint), ['https://fcm.googleapis.com/fcm/send/mine'])
})

test('push-status dice si el servidor avisa a este dispositivo en esta sala', async () => {
  const ana = await room('p-status')
  await room('p-status-other')
  savePushSubscription('p-status', subscription('s1'))
  savePushSubscription('p-status-other', subscription('s2'))
  const status = (endpoint, name = 'p-status') => emitAck(ana.s, 'push-status', { room: name, endpoint })
  assert.deepEqual(await status('https://fcm.googleapis.com/fcm/send/s1'), { subscribed: true })
  assert.deepEqual(await status('https://fcm.googleapis.com/fcm/send/s2'), { subscribed: false })
  // Sin haber entrado en la sala no se responde.
  await assert.rejects(emitAck(client(), 'push-status', { room: 'p-status', endpoint: 'https://fcm.googleapis.com/fcm/send/s1' }, 300))
})
