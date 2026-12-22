import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
let ips = 0
const sockets = []
before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function client() {
  const s = connect(server.url, `10.82.0.${++ips}`)
  sockets.push(s)
  await once(s, 'connect')
  return s
}

async function join(s, name) {
  s.emit('join-room', { name, password: 'test1234' })
  return once(s, 'access-granted')
}

async function setup() {
  const name = 'tags-' + randomUUID().slice(0, 8)
  const s = await client()
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  await join(s, name)
  const ids = []
  for (const n of ['Ana', 'Luis', 'Marta']) {
    ids.push((await emitAck(s, 'create-expense-person', { room: name, name: n })).person.id)
  }
  return { s, name, ids }
}

const draft = (ids, extra = {}) => ({
  description: 'Cena', amount_cents: 1000, paid_by: ids[0], date: '2026-12-22',
  split_mode: 'equal', participants: ids, ...extra,
})
const create = (s, room, expense) => emitAck(s, 'create-expense', { room, expense })
const update = (s, room, expense) => emitAck(s, 'update-expense', { room, expense })

test('un gasto sin etiqueta queda con null; la etiqueta se normaliza', async () => {
  const { s, name, ids } = await setup()
  assert.equal((await create(s, name, draft(ids))).expense.tag, null)
  assert.equal((await create(s, name, draft(ids, { tag: '  #Comida   Fuera ' }))).expense.tag, 'comida fuera')
  assert.equal((await create(s, name, draft(ids, { tag: '' }))).expense.tag, null)
  assert.equal((await create(s, name, draft(ids, { tag: 'x'.repeat(31) }))).status, 'invalid')
  assert.equal((await create(s, name, draft(ids, { tag: 5 }))).status, 'invalid')
})

test('editar sin enviar etiqueta la conserva; vacía la quita', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids, { tag: 'comida' }))
  const kept = (await update(s, name, draft(ids, { id: expense.id, updated_at: expense.updated_at, description: 'Otra' }))).expense
  assert.equal(kept.tag, 'comida')
  const cleared = (await update(s, name, draft(ids, { id: expense.id, updated_at: kept.updated_at, tag: '' }))).expense
  assert.equal(cleared.tag, null)
})

test('deshacer un borrado recupera la etiqueta', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids, { tag: 'comida' }))
  const { undoToken } = await emitAck(s, 'delete-expense', { room: name, id: expense.id })
  const restored = once(s, 'expense-created')
  await emitAck(s, 'undo-delete', { room: name, token: undoToken })
  assert.equal((await restored).tag, 'comida')
})
