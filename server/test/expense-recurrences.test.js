import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { getExpenses, getRecurrences } from '../db/index.js'
import { nextOccurrence, runRecurringExpenses } from '../services/recurringExpenses.js'
import { cleanInactiveRooms } from '../services/cleanup.js'
import { todayIn } from '../lib/time.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
let ips = 0
const sockets = []
before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

const io = { to: () => ({ emit: () => {} }) } // la pasada solo difunde
const today = todayIn('Europe/Madrid')
const later = months => new Date(Date.now() + months * 31 * 24 * 3600 * 1000)

async function client() {
  const s = connect(server.url, `10.83.0.${++ips}`)
  sockets.push(s)
  await once(s, 'connect')
  return s
}

async function setup() {
  const name = 'rec-' + randomUUID().slice(0, 8)
  const s = await client()
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  const ids = []
  for (const n of ['Ana', 'Luis']) ids.push((await emitAck(s, 'create-expense-person', { room: name, name: n })).person.id)
  const { account } = await emitAck(s, 'create-expense-account', { room: name, name: 'Piso', person_ids: ids })
  return { s, name, ids, account }
}

async function repeat({ s, name, ids, account }, extra = {}) {
  return emitAck(s, 'create-expense', {
    room: name,
    expense: {
      account_id: account.id, description: 'Alquiler', amount_cents: 90000, paid_by: ids[0], date: today,
      split_mode: 'equal', participants: ids, repeat: 'monthly', ...extra,
    },
  })
}
const change = (s, room, recurrence) => emitAck(s, 'update-expense-recurrence', { room, recurrence })

test('el día se conserva; en meses cortos cae al último', () => {
  assert.equal(nextOccurrence('2026-01-31', '2026-01-31', 'monthly'), '2026-02-28')
  assert.equal(nextOccurrence('2026-01-31', '2026-02-28', 'monthly'), '2026-03-31')
  assert.equal(nextOccurrence('2026-12-05', '2026-12-05', 'monthly'), '2027-01-05')
  assert.equal(nextOccurrence('2028-02-29', '2028-02-29', 'yearly'), '2029-02-28')
})

test('crea los que tocan, sin duplicar al repetir la pasada; el borrado no vuelve', async () => {
  const room = await setup()
  assert.equal((await repeat(room)).status, 'ok')
  assert.equal(getExpenses(room.name).length, 1)
  runRecurringExpenses(io, later(3))
  const count = getExpenses(room.name).length
  assert.ok(count >= 4)
  runRecurringExpenses(io, later(3))
  assert.equal(getExpenses(room.name).length, count)
  const [last] = getExpenses(room.name)
  await emitAck(room.s, 'delete-expense', { room: room.name, id: last.id })
  runRecurringExpenses(io, later(3))
  assert.equal(getExpenses(room.name).length, count - 1)
})

test('una fecha atrasada recupera los meses; más de un año se rechaza', async () => {
  const room = await setup()
  const [y, m] = today.split('-').map(Number)
  const past = new Date(Date.UTC(y, m - 3, 1)).toISOString().slice(0, 10)
  await repeat(room, { date: past })
  assert.equal(getExpenses(room.name).length, 3)
  assert.equal((await repeat(room, { date: '2020-01-01' })).status, 'invalid')
  assert.equal((await repeat(room, { repeat: 'daily' })).status, 'invalid')
})

test('editar o borrar la repetición no toca lo creado; deshacer la recupera', async () => {
  const room = await setup()
  await repeat(room)
  const [rec] = getRecurrences(room.name)
  const edited = await change(room.s, room.name, { id: rec.id, updated_at: rec.updated_at, amount_cents: 95000 })
  assert.equal(edited.recurrence.amount_cents, 95000)
  assert.deepEqual(edited.recurrence.shares.map(x => x.share_cents), [47500, 47500])
  assert.equal(getExpenses(room.name)[0].amount_cents, 90000)
  assert.equal((await change(room.s, room.name, { id: rec.id, updated_at: rec.updated_at, paused: true })).status, 'conflict')
  assert.equal((await change(room.s, room.name, { id: rec.id, next_date: '2020-01-01' })).status, 'invalid')

  const { undoToken } = await emitAck(room.s, 'delete-expense-recurrence', { room: room.name, id: rec.id })
  assert.equal(getRecurrences(room.name).length, 0)
  assert.equal(getExpenses(room.name).length, 1)
  await emitAck(room.s, 'undo-delete', { room: room.name, token: undoToken })
  assert.equal(getRecurrences(room.name)[0].id, rec.id)
})

test('cuenta cerrada o persona archivada: queda en pausa; reanudar no recupera', async () => {
  for (const block of [
    ({ s, name, account }) => emitAck(s, 'update-expense-account', { room: name, id: account.id, closed: true }),
    ({ s, name, ids }) => emitAck(s, 'update-expense-person', { room: name, id: ids[1], archived: true }),
  ]) {
    const room = await setup()
    await repeat(room)
    await block(room)
    runRecurringExpenses(io, later(2))
    assert.equal(getRecurrences(room.name)[0].paused, true)
    assert.equal(getExpenses(room.name).length, 1)
    const [rec] = getRecurrences(room.name)
    assert.equal((await change(room.s, room.name, { id: rec.id, paused: false })).status, 'invalid')
  }
  const room = await setup()
  await repeat(room)
  const [rec] = getRecurrences(room.name)
  await change(room.s, room.name, { id: rec.id, paused: true })
  runRecurringExpenses(io, later(2))
  db.prepare("UPDATE expense_recurrence SET start_date = '2020-01-10', next_date = '2020-02-10' WHERE id = ?").run(rec.id)
  const resumed = await change(room.s, room.name, { id: rec.id, paused: false })
  assert.ok(resumed.recurrence.next_date >= today)
  assert.ok(getExpenses(room.name).length <= 2) // como mucho, el de hoy
})

test('borrar la cuenta y deshacer recupera sus repeticiones', async () => {
  const room = await setup()
  await repeat(room)
  const { undoToken } = await emitAck(room.s, 'delete-expense-account', { room: room.name, id: room.account.id })
  assert.equal(getRecurrences(room.name).length, 0)
  await emitAck(room.s, 'undo-delete', { room: room.name, token: undoToken })
  assert.equal(getRecurrences(room.name).length, 1)
})

test('desde otra sala no se puede tocar una repetición', async () => {
  const room = await setup()
  const other = await setup()
  await repeat(room)
  const [rec] = getRecurrences(room.name)
  assert.equal((await change(other.s, other.name, { id: rec.id, paused: true })).status, 'not-found')
})

test('los gastos generados no cuentan como actividad de la sala', async () => {
  const room = await setup()
  await repeat(room)
  const old = '2020-01-01T00:00:00.000Z'
  db.prepare('UPDATE room SET created_at = ? WHERE name = ?').run(old, room.name)
  db.prepare('UPDATE expense SET updated_at = ? WHERE room = ?').run(old, room.name)
  db.prepare('UPDATE expense_recurrence SET updated_at = ? WHERE room = ?').run(old, room.name)
  runRecurringExpenses(io, later(2))
  assert.ok(getExpenses(room.name).length >= 2)
  cleanInactiveRooms()
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM room WHERE name = ?').get(room.name).n, 0)
})
