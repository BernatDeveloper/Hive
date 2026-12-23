import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once } from './helpers.js'
import { db } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'

let server, socket
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.4.1')
  socket.emit('create-room', { name: 'fechas', password: 'password-123' })
  await once(socket, 'room-created')
})
after(async () => { socket.close(); await server.close() })

async function series() {
  const created = once(socket, 'events-created')
  socket.emit('create-event', { room: 'fechas', event: { title: 'x', start: '2027-01-01', end: '2027-01-02', recurrence_rule: 'weekly' } })
  return (await created).sort((a, b) => a.start.localeCompare(b.start))
}

async function edit(event, scope, reply) {
  const answer = once(socket, reply)
  socket.emit('update-event', { room: 'fechas', event: { ...event, title: 'y' }, scope })
  return answer
}

for (const [scope, reply] of [['all', 'series-updated'], ['future', 'series-updated'], ['single', 'event-updated']]) {
  test(`editar una serie (${scope}) guarda updated_at en ISO con zona`, async () => {
    const [, second] = await series()
    const res = await edit(second, scope, reply)
    for (const e of res.events ?? [res]) assert.match(e.updated_at, ISO)
  })
}

test('la migración convierte las fechas antiguas sin zona (eran UTC) y no toca las demás', async () => {
  const [a, b] = await series()
  db.prepare('UPDATE event SET updated_at = ? WHERE id = ?').run('2026-12-23 10:11:12', a.id)
  runMigrations()
  runMigrations()
  const read = id => db.prepare('SELECT updated_at FROM event WHERE id = ?').get(id).updated_at
  assert.equal(read(a.id), '2026-12-23T10:11:12.000Z')
  assert.equal(read(b.id), b.updated_at)
})
