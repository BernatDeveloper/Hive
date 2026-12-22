import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, onceAny, emitAck } from './helpers.js'
import { db } from '../db/connection.js'

let server
const open = []
let ips = 0

before(async () => { server = await startTestServer() })
after(async () => {
  for (const s of open) s.close()
  await server.close()
})

function client() {
  const s = connect(server.url, `10.9.0.${++ips}`)
  open.push(s)
  return s
}

async function createRoom(name) {
  const s = client()
  s.emit('create-room', { name, password: 'password-123' })
  await once(s, 'room-created')
}

function join(payload, s = client()) {
  const answer = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('join-room sin respuesta')), 3000)
    s.once('access-granted', data => { clearTimeout(t); resolve({ ok: true, data }) })
    s.once('access-denied', (message, details) => { clearTimeout(t); resolve({ ok: false, message, details }) })
  })
  s.emit('join-room', payload)
  return answer
}

const byPassword = (name, extra = {}) => join({ name, password: 'password-123', ...extra })
const rows = name => db.prepare('SELECT * FROM room_session WHERE room = ?').all(name)

test('entrar con contraseña devuelve un token que sirve para volver a entrar', async () => {
  await createRoom('s-basic')
  const first = await byPassword('s-basic')
  assert.match(first.data.session_token, /^[A-Za-z0-9_-]{43}$/)

  const s = client()
  const again = await join({ name: 's-basic', token: first.data.session_token }, s)
  assert.equal(again.ok, true)
  assert.equal(again.data.session_token, undefined)

  // Con token se puede escribir como con contraseña.
  s.emit('create-event', { room: 's-basic', event: { title: 'E', start: '2027-01-01', end: '2027-01-02' } })
  assert.equal((await onceAny(s, ['event-created'])).data.title, 'E')
})

test('en la base de datos no está el token, solo su hash', async () => {
  await createRoom('s-hash')
  const { data } = await byPassword('s-hash')
  const [row] = rows('s-hash')
  assert.notEqual(row.token_hash, data.session_token)
  assert.match(row.token_hash, /^[0-9a-f]{64}$/)
})

test('un token inventado o de otra sala se rechaza como credencial no válida', async () => {
  await createRoom('s-one')
  await createRoom('s-two')
  const { data } = await byPassword('s-one')
  for (const token of ['inventado', data.session_token]) {
    const res = await join({ name: 's-two', token })
    assert.equal(res.ok, false)
    assert.deepEqual(res.details, { reason: 'credentials' })
  }
})

test('volver a entrar con contraseña desde el mismo dispositivo sustituye el token', async () => {
  await createRoom('s-device')
  const old = await byPassword('s-device', { device_id: 'device-ana-1' })
  const fresh = await byPassword('s-device', { device_id: 'device-ana-1' })
  await byPassword('s-device', { device_id: 'device-berto' })
  assert.equal(rows('s-device').length, 2)
  assert.equal((await join({ name: 's-device', token: old.data.session_token })).ok, false)
  assert.equal((await join({ name: 's-device', token: fresh.data.session_token })).ok, true)
})

test('leave-room con token lo borra, aunque el socket sea nuevo (salió sin conexión)', async () => {
  await createRoom('s-leave')
  const { data } = await byPassword('s-leave')
  await emitAck(client(), 'leave-room', { name: 's-leave', token: data.session_token })
  assert.equal((await join({ name: 's-leave', token: data.session_token })).ok, false)
})

test('leave-room con un token ajeno no borra nada', async () => {
  await createRoom('s-keep')
  const { data } = await byPassword('s-keep')
  await emitAck(client(), 'leave-room', { name: 's-keep', token: 'otro' })
  assert.equal((await join({ name: 's-keep', token: data.session_token })).ok, true)
})

test('las sesiones desaparecen con la sala', async () => {
  await createRoom('s-gone')
  await byPassword('s-gone')
  db.prepare('DELETE FROM room WHERE name = ?').run('s-gone')
  assert.equal(rows('s-gone').length, 0)
})

test('dos joins con contraseña seguidos en el mismo socket devuelven el mismo token', async () => {
  await createRoom('s-twice')
  const s = client()
  const tokens = []
  s.on('access-granted', d => tokens.push(d.session_token))
  const payload = { name: 's-twice', password: 'password-123', device_id: 'device-ana-1' }
  s.emit('join-room', payload)
  s.emit('join-room', payload)
  while (tokens.length < 2) await once(s, 'access-granted')
  assert.equal(tokens[0], tokens[1])
  assert.equal((await join({ name: 's-twice', token: tokens[0] })).ok, true)
})

test('salir y volver a entrar en el mismo socket da un token nuevo y válido', async () => {
  await createRoom('s-again')
  const s = client()
  const first = await join({ name: 's-again', password: 'password-123' }, s)
  await emitAck(s, 'leave-room', { name: 's-again', token: first.data.session_token })
  const second = await join({ name: 's-again', password: 'password-123' }, s)
  assert.notEqual(second.data.session_token, first.data.session_token)
  assert.equal((await join({ name: 's-again', token: second.data.session_token })).ok, true)
})
