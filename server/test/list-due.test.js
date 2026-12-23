import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { getListItems } from '../db/index.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

// Fecha límite de los ítems de lista.

let server
const sockets = []

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function send(s, event, payload, reply) {
  const p = once(s, reply)
  s.emit(event, payload)
  return p
}

async function setup(ip) {
  const name = 'due-' + Math.random().toString(36).slice(2, 9)
  const s = connect(server.url, ip)
  sockets.push(s)
  await once(s, 'connect')
  await send(s, 'create-room', { name, password: 'test1234' }, 'room-created')
  await send(s, 'join-room', { name, password: 'test1234' }, 'access-granted')
  const list = await send(s, 'create-list', { room: name, title: 'L' }, 'list-created')
  const item = await send(s, 'create-list-item', { room: name, listId: list.id, text: 'x' }, 'list-item-created')
  return { s, name, list, item }
}

const due = (room, id) => getListItems(room).find(i => i.id === id)?.due_date
const setDue = (s, room, id, date) => send(s, 'set-list-item-due', { room, id, due_date: date, editor_name: 'Ana' }, 'list-item-updated')

test('se pone, se difunde, marca la lista como modificada y se quita', async () => {
  const { s, name, item } = await setup('10.82.0.1')
  assert.equal(item.due_date, null)

  const listP = once(s, 'list-updated')
  assert.equal((await setDue(s, name, item.id, '2027-01-12')).due_date, '2027-01-12')
  assert.equal((await listP).last_editor_name, 'Ana')
  assert.equal(due(name, item.id), '2027-01-12')

  assert.equal((await setDue(s, name, item.id, null)).due_date, null)
})

test('rechaza formatos inválidos y fechas que no existen', async () => {
  const { s, name, item } = await setup('10.82.0.2')
  await setDue(s, name, item.id, '2028-02-29') // bisiesto: válida
  for (const bad of ['2027-02-30', '2027-13-01', '12/01/2027', '2027-01-12T10:00', '', 20270112, undefined]) {
    s.emit('set-list-item-due', { room: name, id: item.id, due_date: bad })
  }
  // Los mensajes se procesan en orden: cuando llega este, los anteriores ya pasaron.
  await send(s, 'create-list', { room: name, title: 'fin' }, 'list-created')
  assert.equal(due(name, item.id), '2028-02-29')
})

test('desde otra sala no se puede cambiar', async () => {
  const a = await setup('10.82.0.3')
  const b = await setup('10.82.0.4')
  b.s.emit('set-list-item-due', { room: b.name, id: a.item.id, due_date: '2027-01-12' })
  await send(b.s, 'create-list', { room: b.name, title: 'fin' }, 'list-created')
  assert.equal(due(a.name, a.item.id), null)
})

test('deshacer (ítem, vaciar completados y lista) conserva la fecha; la copia no la lleva', async () => {
  const { s, name, list, item } = await setup('10.82.0.5')
  await setDue(s, name, item.id, '2027-01-12')
  const undo = async (event, payload) => {
    const offer = await emitAck(s, event, { room: name, ...payload })
    await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })
    assert.equal(due(name, item.id), '2027-01-12', event)
  }
  await undo('delete-list-item', { id: item.id })
  await send(s, 'toggle-list-item', { room: name, id: item.id, checked: true }, 'list-item-updated')
  await undo('clear-completed-items', { listId: list.id })
  await undo('delete-list', { id: list.id })

  const copy = await send(s, 'clone-list', { room: name, id: list.id }, 'list-cloned')
  assert.deepEqual(copy.items.map(i => i.due_date), [null])
})
