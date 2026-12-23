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
const EXPENSE_TABLES = ['expense_person', 'expense_account', 'expense', 'expense_recurrence']
const snapshot = () => ({
  ...Object.fromEntries([...TABLES, ...EXPENSE_TABLES].map(t =>
    [t, db.prepare(`SELECT * FROM ${t} WHERE room = ? ORDER BY id`).all(A)])),
  expense_share: db.prepare('SELECT s.* FROM expense_share s JOIN expense e ON e.id = s.expense_id WHERE e.room = ? ORDER BY 1, 2').all(A),
  expense_account_person: db.prepare('SELECT p.* FROM expense_account_person p JOIN expense_account a ON a.id = p.account_id WHERE a.room = ? ORDER BY 1, 2').all(A),
})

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
  const person = async name => (await send(owner, 'create-expense-person', { room: A, name }, 'expense-person-created')).id
  const ana = await person('Ana')
  const beto = await person('Beto')
  const account = await send(owner, 'create-expense-account', { room: A, name: 'Piso', person_ids: [ana, beto] }, 'expense-account-created')
  const draft = { account_id: account.id, description: 'Luz', amount_cents: 1000, paid_by: ana, date: new Date().toISOString().slice(0, 10), split_mode: 'equal', participants: [ana, beto] }
  const recurring = once(owner, 'expense-recurrence-created')
  const expense = await send(owner, 'create-expense', { room: A, expense: { ...draft, repeat: 'monthly' } }, 'expense-created')
  const recurrence = await recurring
  await settle(owner)
  data = { event, series, list, item, note, ana, beto, account, draft, expense, recurrence }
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

test('gastos: personas', async () => {
  const id = data.ana
  await attempt('update-expense-person', { room: B, id, name: 'intruso', archived: true })
  await attempt('delete-expense-person', { room: B, id: data.beto })
})

test('gastos: cuentas', async () => {
  const { id } = data.account
  await attempt('create-expense-account', { room: B, name: 'intrusa', person_ids: [data.ana] })
  await attempt('update-expense-account', { room: B, id, name: 'intruso', closed: true })
  await attempt('delete-expense-account', { room: B, id })
})

test('gastos y repeticiones', async () => {
  const { id, updated_at } = data.expense
  await attempt('create-expense', { room: B, expense: data.draft })
  await attempt('update-expense', { room: B, expense: { ...data.draft, id, updated_at, description: 'intruso' } })
  await attempt('delete-expense', { room: B, id })
  await attempt('update-expense-recurrence', { room: B, recurrence: { id: data.recurrence.id, paused: true } })
  await attempt('delete-expense-recurrence', { room: B, id: data.recurrence.id })
})
