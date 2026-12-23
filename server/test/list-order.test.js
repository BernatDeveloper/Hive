import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { getListItems } from '../db/index.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

// Orden manual de los ítems de una lista.

let server
const sockets = []

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function join(ip, name = 'ord-' + Math.random().toString(36).slice(2, 9)) {
  const s = connect(server.url, ip)
  sockets.push(s)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  return { s, name }
}

async function listWith(s, room, texts) {
  const listP = once(s, 'list-created')
  s.emit('create-list', { room, title: 'Compra' })
  const list = await listP
  const items = []
  for (const text of texts) items.push(await add(s, room, list.id, text))
  return { list, items }
}

async function add(s, room, listId, text) {
  const p = once(s, 'list-item-created')
  s.emit('create-list-item', { room, listId, text })
  return p
}

const order = (room, listId) => getListItems(room).filter(i => i.list_id === listId).map(i => i.text)

async function reorder(s, room, listId, ids) {
  const p = once(s, 'list-items-reordered')
  s.emit('reorder-list-items', { room, listId, ids, editor_name: 'Ana', editor_color: '#ff0000' })
  return p
}

test('reordena, se guarda, lo ven los demás y cuenta como modificación', async () => {
  const { s, name } = await join('10.80.0.1')
  const { list, items: [a, b, c] } = await listWith(s, name, ['a', 'b', 'c'])
  const other = connect(server.url, '10.80.0.2')
  sockets.push(other)
  await once(other, 'connect')
  other.emit('join-room', { name, password: 'test1234' })
  await once(other, 'access-granted')

  const seen = once(other, 'list-items-reordered')
  const updated = once(s, 'list-updated')
  s.emit('reorder-list-items', { room: name, listId: list.id, ids: [c.id, a.id, b.id], editor_name: 'Ana' })
  const { items } = await seen
  assert.deepEqual([...items].sort((x, y) => x.position - y.position).map(i => i.text), ['c', 'a', 'b'])
  assert.deepEqual(order(name, list.id), ['c', 'a', 'b'])
  assert.equal((await updated).last_editor_name, 'Ana')
})

test('los no incluidos conservan su sitio y los nuevos van al final', async () => {
  const { s, name } = await join('10.80.0.3')
  const { list, items: [a, , c] } = await listWith(s, name, ['a', 'hecho', 'c'])
  await reorder(s, name, list.id, [c.id, a.id])
  assert.deepEqual(order(name, list.id), ['c', 'hecho', 'a'])
  await add(s, name, list.id, 'nuevo')
  assert.deepEqual(order(name, list.id), ['c', 'hecho', 'a', 'nuevo'])
})

test('ignora ids ajenos o repetidos y no toca listas de otra sala', async () => {
  const mine = await join('10.80.0.4')
  const theirs = await join('10.80.0.5')
  const own = await listWith(mine.s, mine.name, ['a', 'b'])
  const foreign = await listWith(theirs.s, theirs.name, ['x', 'y'])
  const [a, b] = own.items
  const [x, y] = foreign.items

  mine.s.emit('reorder-list-items', { room: mine.name, listId: foreign.list.id, ids: [y.id, x.id] })
  mine.s.emit('reorder-list-items', { room: mine.name, listId: own.list.id, ids: 'no' })
  await reorder(mine.s, mine.name, own.list.id, [y.id, b.id, b.id, x.id, a.id])
  assert.deepEqual(order(mine.name, own.list.id), ['b', 'a'])
  assert.deepEqual(order(theirs.name, foreign.list.id), ['x', 'y'])
})

test('clonar y deshacer respetan el orden', async () => {
  const { s, name } = await join('10.80.0.6')
  const { list, items: [a, b, c] } = await listWith(s, name, ['a', 'b', 'c'])
  await reorder(s, name, list.id, [c.id, b.id, a.id])

  const cloneP = once(s, 'list-cloned')
  s.emit('clone-list', { room: name, id: list.id })
  const clone = await cloneP
  assert.deepEqual(order(name, clone.list.id), ['c', 'b', 'a'])

  const item = await emitAck(s, 'delete-list-item', { room: name, id: b.id })
  await emitAck(s, 'undo-delete', { room: name, token: item.undoToken })
  assert.deepEqual(order(name, list.id), ['c', 'b', 'a'])

  const whole = await emitAck(s, 'delete-list', { room: name, id: list.id })
  await emitAck(s, 'undo-delete', { room: name, token: whole.undoToken })
  assert.deepEqual(order(name, list.id), ['c', 'b', 'a'])
})
