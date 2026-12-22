import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { cleanInactiveRooms } from '../services/cleanup.js'
import { splitEqual } from '../sockets/expenses.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

const PERSON_KEYS = ['id', 'room', 'name', 'color', 'archived', 'created_at']
const EXPENSE_KEYS = ['id', 'room', 'kind', 'description', 'amount_cents', 'paid_by', 'date', 'split_mode', 'shares', 'created_at', 'updated_at', 'last_editor_name', 'last_editor_color', 'account_id', 'tag', 'recurrence_id']

let server
let ips = 0
const sockets = []
before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function client() {
  const s = connect(server.url, `10.80.0.${++ips}`)
  sockets.push(s)
  await once(s, 'connect')
  return s
}

async function join(s, name) {
  s.emit('join-room', { name, password: 'test1234' })
  return once(s, 'access-granted')
}

// Sala nueva con dos o más personas.
async function setup(...names) {
  const name = 'gastos-' + randomUUID().slice(0, 8)
  const s = await client()
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  await join(s, name)
  const people = []
  for (const n of names.length ? names : ['Ana', 'Luis']) {
    people.push((await emitAck(s, 'create-expense-person', { room: name, name: n })).person)
  }
  return { s, name, ids: people.map(p => p.id), people }
}

const draft = (ids, extra = {}) => ({
  description: 'Cena', amount_cents: 1000, paid_by: ids[0], date: '2026-12-22',
  split_mode: 'equal', participants: ids, ...extra,
})
const create = (s, room, expense) => emitAck(s, 'create-expense', { room, expense })

test('splitEqual: suma el importe y no depende del orden', () => {
  const shares = splitEqual(1000, ['c', 'a', 'b'])
  assert.deepEqual(shares.map(x => x.share_cents), [334, 333, 333])
  assert.deepEqual(shares, splitEqual(1000, ['b', 'c', 'a']))
})

test('crear: claves del contrato, difusión y access-granted', async () => {
  const { s, name, ids, people } = await setup()
  assert.deepEqual(Object.keys(people[0]).sort(), [...PERSON_KEYS].sort())
  const other = await client()
  await join(other, name)
  const received = once(other, 'expense-created')
  const ack = await create(s, name, draft(ids))
  assert.equal(ack.status, 'ok')
  assert.deepEqual(Object.keys(await received).sort(), [...EXPENSE_KEYS].sort())
  const granted = await join(other, name)
  assert.deepEqual(granted.expenses, [ack.expense])
  assert.equal(granted.expensePeople.length, 2)
})

test('se rechazan importes, partes, fechas y personas no válidas', async () => {
  const { s, name, ids } = await setup()
  const foreign = await setup()
  const exact = shares => draft(ids, { split_mode: 'exact', shares })
  const bad = [
    draft(ids, { amount_cents: 10.5 }),
    draft(ids, { amount_cents: 0 }),
    draft(ids, { amount_cents: -100 }),
    draft(ids, { amount_cents: '1000' }),
    draft(ids, { amount_cents: 1 }),
    draft(ids, { date: '2026-02-30' }),
    draft(ids, { description: '  ' }),
    draft(ids, { paid_by: foreign.ids[0] }),
    draft(ids, { participants: [ids[0], foreign.ids[0]] }),
    draft(ids, { participants: [ids[0], ids[0]] }),
    draft(ids, { participants: [] }),
    exact([{ person_id: ids[0], share_cents: 999 }]),
    exact([{ person_id: ids[0], share_cents: 1100 }, { person_id: ids[1], share_cents: -100 }]),
    exact([null]),
    draft(ids, { kind: 'payment' }),
  ]
  for (const expense of bad) {
    assert.equal((await create(s, name, expense)).status, 'invalid', JSON.stringify(expense))
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM expense WHERE room = ?').get(name).n, 0)
})

test('pago entre dos personas', async () => {
  const { s, name, ids } = await setup()
  const ack = await create(s, name, draft(ids, {
    kind: 'payment', description: '', split_mode: 'exact', shares: [{ person_id: ids[1], share_cents: 1000 }],
  }))
  assert.equal(ack.status, 'ok')
})

test('escritura sin ack (cola offline): un error llega por expense-error', async () => {
  const { s, name, ids } = await setup()
  const error = once(s, 'expense-error')
  s.emit('create-expense', { room: name, expense: draft(ids, { amount_cents: 0 }) })
  assert.ok((await error).message)
})

test('editar con una versión antigua devuelve conflicto y no guarda', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids))
  const edit = description => emitAck(s, 'update-expense', {
    room: name, expense: { ...draft(ids), id: expense.id, updated_at: expense.updated_at, description },
  })
  assert.equal((await edit('Primera')).status, 'ok')
  const second = await edit('Segunda')
  assert.equal(second.status, 'conflict')
  assert.equal(second.expense.description, 'Primera')
})

test('una persona archivada sigue en sus gastos, pero no entra en nuevos', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids))
  await emitAck(s, 'update-expense-person', { room: name, id: ids[1], archived: true })
  assert.equal((await create(s, name, draft(ids))).status, 'invalid')
  const edited = await emitAck(s, 'update-expense', {
    room: name, expense: { ...draft(ids), id: expense.id, updated_at: expense.updated_at },
  })
  assert.equal(edited.status, 'ok')
})

test('se puede saldar con una persona archivada', async () => {
  const { s, name, ids } = await setup()
  await emitAck(s, 'update-expense-person', { room: name, id: ids[1], archived: true })
  const ack = await create(s, name, {
    kind: 'payment', amount_cents: 500, paid_by: ids[1], date: '2026-12-22',
    split_mode: 'exact', shares: [{ person_id: ids[0], share_cents: 500 }],
  })
  assert.equal(ack.status, 'ok')
})

test('nombres repetidos en la sala se rechazan', async () => {
  const { s, name } = await setup()
  assert.equal((await emitAck(s, 'create-expense-person', { room: name, name: ' ana ' })).status, 'invalid')
})

test('deshacer restaura el gasto con sus partes', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids))
  const offer = await emitAck(s, 'delete-expense', { room: name, id: expense.id })
  const restored = once(s, 'expense-created')
  assert.equal((await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })).ok, true)
  assert.deepEqual(await restored, expense)
})

test('aislamiento: ni un socket sin acceso ni otra sala pueden tocar los gastos', async () => {
  const victim = await setup()
  const { expense } = await create(victim.s, victim.name, draft(victim.ids))

  const stranger = await client()
  stranger.emit('create-expense', { room: victim.name, expense: draft(victim.ids) })
  stranger.emit('delete-expense', { room: victim.name, id: expense.id })

  const other = await setup()
  other.s.emit('delete-expense', { room: other.name, id: expense.id })
  const edit = await emitAck(other.s, 'update-expense', { room: other.name, expense: { ...draft(other.ids), id: expense.id } })
  assert.equal(edit.status, 'not-found')
  const rename = await emitAck(other.s, 'update-expense-person', { room: other.name, id: victim.ids[0], name: 'X' })
  assert.equal(rename.status, 'not-found')

  const granted = await join(victim.s, victim.name)
  assert.deepEqual(granted.expenses, [expense])
  assert.equal(granted.expensePeople[0].name, 'Ana')
})

test('borrar la sala borra personas, gastos y partes', async () => {
  const { s, name, ids } = await setup()
  await create(s, name, draft(ids))
  db.prepare('DELETE FROM room WHERE name = ?').run(name)
  for (const table of ['expense', 'expense_person']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE room = ?`).get(name).n, 0)
  }
  assert.equal(
    db.prepare('SELECT COUNT(*) AS n FROM expense_share WHERE expense_id NOT IN (SELECT id FROM expense)').get().n, 0,
  )
})

test('una sala antigua con un gasto reciente sobrevive a la limpieza', async () => {
  const { s, name, ids } = await setup()
  await create(s, name, draft(ids))
  db.prepare("UPDATE room SET created_at = '2019-01-01T00:00:00.000Z' WHERE name = ?").run(name)
  cleanInactiveRooms()
  assert.ok(db.prepare('SELECT 1 FROM room WHERE name = ?').get(name))
})
