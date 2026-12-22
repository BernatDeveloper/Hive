import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../db/connection.js'
import { getExpensePeople, getExpenseAccounts, upsertRoomMember } from '../db/index.js'
import { todayIn } from '../lib/time.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
let ips = 0
const sockets = []
before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function setup() {
  const name = 'per-' + randomUUID().slice(0, 8)
  const s = connect(server.url, `10.84.0.${++ips}`)
  sockets.push(s)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  const ids = []
  for (const n of ['Ana', 'Luis', 'Eva']) ids.push((await emitAck(s, 'create-expense-person', { room: name, name: n })).person.id)
  return { s, name, ids }
}

const account = ({ s, name }, person_ids) => emitAck(s, 'create-expense-account', { room: name, name: 'Piso', person_ids })
const remove = ({ s, name }, id) => emitAck(s, 'delete-expense-person', { room: name, id })
const exists = (name, id) => getExpensePeople(name).some(p => p.id === id)

function spend({ s, name, ids }, account_id, extra = {}) {
  return emitAck(s, 'create-expense', {
    room: name,
    expense: {
      account_id, description: 'Cena', amount_cents: 3000, paid_by: ids[0], date: todayIn('Europe/Madrid'),
      split_mode: 'equal', participants: [ids[0], ids[1]], ...extra,
    },
  })
}

test('sin gastos se borra y sale de sus cuentas', async () => {
  const room = await setup()
  const { name, ids } = room
  await account(room, ids)
  const deleted = once(room.s, 'expense-person-deleted')
  const updated = once(room.s, 'expense-account-updated')
  assert.equal((await remove(room, ids[2])).status, 'ok')
  assert.equal(await deleted, ids[2])
  assert.deepEqual((await updated).person_ids, [ids[0], ids[1]].sort())
  assert.equal(exists(name, ids[2]), false)
})

test('quien paga o tiene parte no se borra', async () => {
  const room = await setup()
  const { account: a } = await account(room, room.ids)
  await spend(room, a.id)
  for (const id of room.ids.slice(0, 2)) {
    assert.equal((await remove(room, id)).status, 'invalid')
    assert.ok(exists(room.name, id))
  }
})

test('en un gasto que se repite no se borra, aunque no queden gastos', async () => {
  const room = await setup()
  const { account: a } = await account(room, room.ids)
  const { expense } = await spend(room, a.id, { repeat: 'monthly' })
  await emitAck(room.s, 'delete-expense', { room: room.name, id: expense.id })
  const res = await remove(room, room.ids[1])
  assert.equal(res.status, 'invalid')
  assert.ok(exists(room.name, room.ids[1]))
})

test('la única participante de una cuenta no se borra', async () => {
  const room = await setup()
  await account(room, [room.ids[2]])
  assert.equal((await remove(room, room.ids[2])).status, 'invalid')
  assert.equal(getExpenseAccounts(room.name)[0].person_ids.length, 1)
})

test('mientras se pueda deshacer un borrado suyo, no se borra', async () => {
  const room = await setup()
  const { account: a } = await account(room, room.ids)
  const { expense } = await spend(room, a.id)
  const { undoToken } = await emitAck(room.s, 'delete-expense', { room: room.name, id: expense.id })
  assert.equal((await remove(room, room.ids[1])).status, 'invalid')
  assert.equal((await emitAck(room.s, 'undo-delete', { room: room.name, token: undoToken })).ok, true)
})

test('no alcanza a personas de otra sala', async () => {
  const mine = await setup()
  const other = await setup()
  assert.equal((await remove(mine, other.ids[0])).status, 'not-found')
  assert.ok(exists(other.name, other.ids[0]))
})

test('quien se llama como un miembro de la sala no se borra', async () => {
  const room = await setup()
  upsertRoomMember(room.name, 'dispositivo-1', ' eva ', '#0071e3')
  assert.equal((await remove(room, room.ids[2])).status, 'invalid')
  assert.ok(exists(room.name, room.ids[2]))
  assert.equal((await remove(room, room.ids[1])).status, 'ok')
})

test('un "Invitado" en la sala no protege a nadie', async () => {
  const room = await setup()
  const { person } = await emitAck(room.s, 'create-expense-person', { room: room.name, name: 'Invitado' })
  upsertRoomMember(room.name, 'dispositivo-2', 'Invitado', '#0071e3')
  assert.equal((await remove(room, person.id)).status, 'ok')
})
