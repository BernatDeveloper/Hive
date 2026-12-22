import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { LIMITS } from '../config/limits.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
const sockets = []
let ipN = 0

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function room() {
  const name = 'imp-' + Math.random().toString(36).slice(2, 9)
  const s = connect(server.url, `10.70.0.${++ipN}`)
  sockets.push(s)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  return { s, name }
}

const events = async (s, name) => {
  s.emit('join-room', { name, password: 'test1234' })
  return (await once(s, 'access-granted')).events
}

const single = (uid, extra = {}) => ({
  uid, key: '', title: 'Cita', start: '2027-01-10T09:00:00.000Z', end: '2027-01-10T10:00:00.000Z', ...extra,
})
const occurrence = (uid, day) => ({ uid, key: day, series: true, title: 'Clase', start: day, end: day })
const importId = () => 'imp-' + Math.random().toString(36).slice(2, 12)

test('importa eventos sueltos y los difunde, sin recordatorio ni color', async () => {
  const { s, name } = await room()
  const created = once(s, 'events-created')
  const res = await emitAck(s, 'import-events', {
    room: name, importId: importId(), events: [single('a@g', { description: 'Sala 3', reminder_offset: 15 })],
  })
  assert.deepEqual(res, { ok: true, added: 1, skipped: 0 })
  const [ev] = await created
  assert.equal(ev.title, 'Cita')
  assert.equal(ev.description, 'Sala 3')
  assert.equal(ev.reminder_offset, null)
  assert.equal(ev.color, null)
  assert.equal(ev.recurrence_id, null)
})

test('las repeticiones comparten serie aunque lleguen en bloques distintos', async () => {
  const { s, name } = await room()
  const id = importId()
  await emitAck(s, 'import-events', { room: name, importId: id, events: [occurrence('r@g', '2027-01-04')] })
  await emitAck(s, 'import-events', { room: name, importId: id, events: [occurrence('r@g', '2027-01-11')] })
  const all = await events(s, name)
  assert.equal(all.length, 2)
  assert.ok(all[0].recurrence_id)
  assert.equal(all[0].recurrence_id, all[1].recurrence_id)
  assert.equal(all[0].recurrence_rule, null)
})

test('la misma serie en otra sala usa otro identificador', async () => {
  const a = await room()
  const b = await room()
  for (const r of [a, b]) {
    await emitAck(r.s, 'import-events', { room: r.name, importId: importId(), events: [occurrence('r@g', '2027-01-04')] })
  }
  assert.notEqual((await events(a.s, a.name))[0].recurrence_id, (await events(b.s, b.name))[0].recurrence_id)
})

test('volver a importar no duplica', async () => {
  const { s, name } = await room()
  const batch = [single('a@g'), occurrence('r@g', '2027-01-04')]
  await emitAck(s, 'import-events', { room: name, importId: importId(), events: batch })
  const res = await emitAck(s, 'import-events', {
    room: name, importId: importId(), events: [...batch, single('b@g'), single('b@g')],
  })
  assert.deepEqual(res, { ok: true, added: 1, skipped: 3 })
  assert.equal((await events(s, name)).length, 3)
})

test('un .ics exportado por la propia sala no duplica sus eventos', async () => {
  const { s, name } = await room()
  s.emit('create-event', { room: name, event: { title: 'Propio', start: '2027-02-01', end: '2027-02-02' } })
  const own = await once(s, 'event-created')
  const res = await emitAck(s, 'import-events', {
    room: name, importId: importId(), events: [single(`${own.id}@hive`)],
  })
  assert.deepEqual(res, { ok: true, added: 0, skipped: 1 })
})

test('deshacer quita solo lo de esa importación y permite repetirla', async () => {
  const { s, name } = await room()
  const first = importId()
  const second = importId()
  await emitAck(s, 'import-events', { room: name, importId: first, events: [single('a@g')] })
  await emitAck(s, 'import-events', { room: name, importId: second, events: [single('b@g'), single('c@g')] })
  const deleted = once(s, 'events-deleted')
  assert.deepEqual(await emitAck(s, 'undo-import', { room: name, importId: second }), { ok: true, removed: 2 })
  assert.equal((await deleted).ids.length, 2)
  assert.equal((await events(s, name)).length, 1)
  const again = await emitAck(s, 'import-events', { room: name, importId: importId(), events: [single('b@g')] })
  assert.equal(again.added, 1)
})

test('no se puede deshacer la importación de otra sala', async () => {
  const a = await room()
  const b = await room()
  const id = importId()
  await emitAck(a.s, 'import-events', { room: a.name, importId: id, events: [single('a@g')] })
  assert.equal((await emitAck(b.s, 'undo-import', { room: b.name, importId: id })).removed, 0)
  assert.equal((await events(a.s, a.name)).length, 1)
})

test('un bloque con algo inválido se rechaza entero', async () => {
  const { s, name } = await room()
  for (const bad of [
    [single('a@g'), single('b@g', { start: 'ayer' })],
    [single('a@g', { title: '' })],
    [single('', {})],
    Array.from({ length: 201 }, (_, i) => single(`n${i}@g`)),
  ]) {
    const res = await emitAck(s, 'import-events', { room: name, importId: importId(), events: bad })
    assert.equal(res.ok, false)
  }
  assert.equal((await events(s, name)).length, 0)
})

test('la cuota de eventos de la sala se respeta', async () => {
  const { s, name } = await room()
  const max = LIMITS.maxPerRoom.event
  LIMITS.maxPerRoom.event = 1
  try {
    const res = await emitAck(s, 'import-events', { room: name, importId: importId(), events: [single('a@g'), single('b@g')] })
    assert.equal(res.ok, false)
    assert.match(res.error, /límite/)
    assert.equal((await events(s, name)).length, 0)
  } finally {
    LIMITS.maxPerRoom.event = max
  }
})
