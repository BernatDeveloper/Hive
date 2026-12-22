import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { LIMITS } from '../config/limits.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

const ACCOUNT_KEYS = ['id', 'room', 'name', 'closed', 'created_at', 'person_ids']

let server
let ips = 0
const sockets = []
before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function client() {
  const s = connect(server.url, `10.81.0.${++ips}`)
  sockets.push(s)
  await once(s, 'connect')
  return s
}

async function join(s, name) {
  s.emit('join-room', { name, password: 'test1234' })
  return once(s, 'access-granted')
}

async function setup() {
  const name = 'cuentas-' + randomUUID().slice(0, 8)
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
const addAccount = (s, room, name, person_ids) => emitAck(s, 'create-expense-account', { room, name, person_ids })
const update = (s, room, id, changes) => emitAck(s, 'update-expense-account', { room, id, ...changes })

test('crear una cuenta: claves, difusión y access-granted', async () => {
  const { s, name, ids } = await setup()
  const other = await client()
  await join(other, name)
  const received = once(other, 'expense-account-created')
  const { status, account } = await addAccount(s, name, '  Viaje a Roma ', [ids[0], ids[1]])
  assert.equal(status, 'ok')
  assert.equal(account.name, 'Viaje a Roma')
  assert.deepEqual(Object.keys(await received).sort(), [...ACCOUNT_KEYS].sort())
  assert.deepEqual((await join(other, name)).expenseAccounts, [account])
})

test('en una cuenta solo entran sus participantes, y no admite gastos cerrada', async () => {
  const { s, name, ids } = await setup()
  const { account } = await addAccount(s, name, 'Cena', [ids[0], ids[1]])
  const inAccount = people => draft(people, { account_id: account.id })
  assert.equal((await create(s, name, inAccount([ids[0], ids[2]]))).status, 'invalid')
  assert.equal((await create(s, name, inAccount([ids[0], ids[1]]))).status, 'ok')
  await update(s, name, account.id, { closed: true })
  assert.equal((await create(s, name, inAccount([ids[0], ids[1]]))).status, 'invalid')
  const payment = draft(ids, {
    account_id: account.id, kind: 'payment', description: '', split_mode: 'exact',
    paid_by: ids[1], shares: [{ person_id: ids[0], share_cents: 500 }], amount_cents: 500,
  })
  assert.equal((await create(s, name, payment)).status, 'ok')
})

test('no se puede quitar de la cuenta a quien tiene gastos en ella', async () => {
  const { s, name, ids } = await setup()
  const { account } = await addAccount(s, name, 'Piso', ids)
  await create(s, name, draft([ids[0], ids[1]], { account_id: account.id }))
  assert.equal((await update(s, name, account.id, { person_ids: [ids[0], ids[2]] })).status, 'invalid')
  assert.equal((await update(s, name, account.id, { person_ids: [ids[0], ids[1]] })).status, 'ok')
})

test('cliente anterior a las cuentas: el gasto va a "General" y se puede editar', async () => {
  const { s, name, ids } = await setup()
  const first = (await create(s, name, draft([ids[0], ids[1]]))).expense
  const second = (await create(s, name, draft(ids))).expense
  assert.equal(second.account_id, first.account_id)
  const accounts = (await join(s, name)).expenseAccounts
  assert.equal(accounts.length, 1)
  assert.equal(accounts[0].name, 'General')
  assert.deepEqual(accounts[0].person_ids, [...ids].sort())
  const edited = await emitAck(s, 'update-expense', { room: name, expense: { ...draft(ids), id: first.id } })
  assert.equal(edited.status, 'ok')
  assert.equal(edited.expense.account_id, first.account_id)
})

test('borrar una cuenta se lleva sus gastos y deshacer los recupera', async () => {
  const { s, name, ids } = await setup()
  const { account } = await addAccount(s, name, 'Regalo', ids)
  const { expense } = await create(s, name, draft(ids, { account_id: account.id }))
  const offer = await emitAck(s, 'delete-expense-account', { room: name, id: account.id })
  let granted = await join(s, name)
  assert.deepEqual([granted.expenses, granted.expenseAccounts], [[], []])
  assert.equal((await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })).ok, true)
  granted = await join(s, name)
  assert.deepEqual(granted.expenses, [expense])
  assert.deepEqual(granted.expenseAccounts, [account])
})

test('deshacer un gasto cuya cuenta ya no existe no lo recupera', async () => {
  const { s, name, ids } = await setup()
  const { account } = await addAccount(s, name, 'Regalo', ids)
  const { expense } = await create(s, name, draft(ids, { account_id: account.id }))
  const offer = await emitAck(s, 'delete-expense', { room: name, id: expense.id })
  await emitAck(s, 'delete-expense-account', { room: name, id: account.id })
  assert.equal((await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })).ok, false)
})

test('aislamiento: otra sala no puede tocar ni usar la cuenta', async () => {
  const victim = await setup()
  const { account } = await addAccount(victim.s, victim.name, 'Privada', victim.ids)
  const other = await setup()
  other.s.emit('delete-expense-account', { room: other.name, id: account.id })
  assert.equal((await update(other.s, other.name, account.id, { name: 'X' })).status, 'not-found')
  assert.equal((await create(other.s, other.name, draft(other.ids, { account_id: account.id }))).status, 'invalid')
  assert.equal((await addAccount(other.s, other.name, 'Mezcla', victim.ids)).status, 'invalid')

  const stranger = await client()
  stranger.emit('create-expense-account', { room: victim.name, name: 'X', person_ids: victim.ids })
  stranger.emit('delete-expense-account', { room: victim.name, id: account.id })
  assert.deepEqual((await join(victim.s, victim.name)).expenseAccounts, [account])
})

test('cuota de cuentas por sala', async () => {
  const { s, name, ids } = await setup()
  const max = LIMITS.maxPerRoom.expense_account
  LIMITS.maxPerRoom.expense_account = 1
  try {
    await addAccount(s, name, 'Una', ids)
    assert.equal((await addAccount(s, name, 'Dos', ids)).status, 'invalid')
  } finally {
    LIMITS.maxPerRoom.expense_account = max
  }
})

test('migración: los gastos anteriores pasan a "General" una sola vez', async () => {
  const { s, name, ids } = await setup()
  const { expense } = await create(s, name, draft(ids))
  // Como estaba antes de las cuentas: el gasto sin cuenta y ninguna creada.
  db.prepare('UPDATE expense SET account_id = NULL WHERE room = ?').run(name)
  db.prepare('DELETE FROM expense_account WHERE room = ?').run(name)
  runMigrations()
  runMigrations()
  const granted = await join(s, name)
  assert.equal(granted.expenseAccounts.length, 1)
  assert.deepEqual(granted.expenseAccounts[0].person_ids, [...ids].sort())
  assert.deepEqual(granted.expenses, [{ ...expense, account_id: granted.expenseAccounts[0].id }])
})
