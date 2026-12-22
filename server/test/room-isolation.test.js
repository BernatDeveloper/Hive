import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { startTestServer, connect, once } from './helpers.js'

// Estar dentro de una sala no da ningún poder sobre otra, ni sabiendo su
// nombre ni los ids de sus cosas. `intruder` está autenticado en SU sala e
// intenta tocar las de `owner`; después, nada de `owner` debe haber cambiado.

let server, owner, intruder, data
const A = 'iso-a'
const B = 'iso-b'
const TABLES = ['event', 'list', 'list_item', 'note', 'bookmark']
const snapshot = () => Object.fromEntries(TABLES.map(t =>
  [t, db.prepare(`SELECT * FROM ${t} WHERE room = ? ORDER BY id`).all(A)]))

async function enter(name, ip) {
  const s = connect(server.url, ip)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  return s
}

// El servidor procesa los mensajes de un socket en orden: cuando contesta a
// este, ya ha procesado los anteriores.
const settle = s => new Promise(resolve => { s.once('presence', resolve); s.emit('get-presence') })

async function send(s, event, payload, reply) {
  const answer = once(s, reply)
  s.emit(event, payload)
  return answer
}

before(async () => {
  server = await startTestServer()
  owner = await enter(A, '10.90.0.1')
  intruder = await enter(B, '10.90.0.2')
  const event = await send(owner, 'create-event', { room: A, event: { title: 'E', start: '2026-08-01', end: '2026-08-01' } }, 'event-created')
  const series = await send(owner, 'create-event', { room: A, event: { title: 'S', start: '2026-08-02', end: '2026-08-02', recurrence_rule: 'annual' } }, 'events-created')
  const list = await send(owner, 'create-list', { room: A, title: 'L' }, 'list-created')
  const item = await send(owner, 'create-list-item', { room: A, listId: list.id, text: 'x' }, 'list-item-created')
  const done = await send(owner, 'create-list-item', { room: A, listId: list.id, text: 'hecho' }, 'list-item-created')
  await send(owner, 'toggle-list-item', { room: A, id: done.id, checked: true }, 'list-item-updated')
  const note = await send(owner, 'create-note', { room: A, title: 'N' }, 'note-created')
  await settle(owner)
  data = { event, series, list, item, note }
})

after(async () => {
  owner.close()
  intruder.close()
  await server.close()
  db.close()
})

async function attempt(event, payload) {
  const before = snapshot()
  intruder.emit(event, payload)
  await settle(intruder)
  assert.deepEqual(snapshot(), before)
}

const fields = { title: 'intruso', description: '', start: '2030-01-01', end: '2030-01-01' }

test('create-event: el room o el id del evento no sustituyen a los del servidor', async () => {
  await attempt('create-event', { room: B, event: { ...fields, room: A } })
  const id = randomUUID()
  intruder.emit('create-event', { room: B, event: { ...fields, id } })
  await settle(intruder)
  assert.equal(db.prepare('SELECT 1 FROM event WHERE id = ?').get(id), undefined)
})

test('update-event: suelto e instancias de serie', async () => {
  await attempt('update-event', { room: B, event: { ...fields, id: data.event.id } })
  for (const scope of ['single', 'future', 'all']) {
    await attempt('update-event', { room: B, event: { ...fields, id: data.series[0].id }, scope })
  }
})

test('delete-event: suelto y series', async () => {
  await attempt('delete-event', { room: B, id: data.event.id })
  for (const scope of ['single', 'future', 'all']) {
    await attempt('delete-event', { room: B, id: data.series[0].id, scope })
  }
})

test('notas', async () => {
  const { id } = data.note
  await attempt('update-note', { room: B, note: { id, title: 'intruso', body: 'intruso' } })
  await attempt('toggle-note-pin', { room: B, id, pinned: true })
  await attempt('delete-note', { room: B, id })
})

test('listas', async () => {
  const { id } = data.list
  await attempt('update-list', { room: B, id, title: 'intruso' })
  await attempt('clone-list', { room: B, id })
  await attempt('create-list-item', { room: B, listId: id, text: 'intruso' })
  await attempt('delete-list', { room: B, id })
})

test('ítems de lista', async () => {
  const { id } = data.item
  await attempt('toggle-list-item', { room: B, id, checked: true })
  await attempt('update-list-item', { room: B, id, text: 'intruso' })
  await attempt('delete-list-item', { room: B, id })
  await attempt('clear-completed-items', { room: B, listId: data.list.id })
})
