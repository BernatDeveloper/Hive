import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once } from './helpers.js'
import { db } from '../db/connection.js'

let server, socket

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.4.1')
  socket.emit('create-room', { name: 'horas', password: 'password-123', timezone: 'Europe/Madrid' })
  await once(socket, 'room-created')
})
after(async () => { socket.close(); await server.close() })

// Semanal a las 18:00 de Madrid; la 2.ª repetición ya cae en horario de verano.
async function weekly(extra = {}) {
  const created = once(socket, 'events-created')
  socket.emit('create-event', { room: 'horas', event: {
    title: 'clase', start: '2027-03-22T17:00:00.000Z', end: '2027-03-22T18:00:00.000Z',
    recurrence_rule: 'weekly', timezone: 'Europe/Madrid', reminder_offset: 30, ...extra,
  } })
  return (await created).sort((a, b) => a.start.localeCompare(b.start))
}

const TIME = { start: '19:00', end: '20:30', timezone: 'Europe/Madrid' }
const rowsOf = ids => ids.map(id => db.prepare('SELECT * FROM event WHERE id = ?').get(id))

async function update(event, series_time, scope) {
  const done = once(socket, 'series-updated')
  socket.emit('update-event', { room: 'horas', event: { ...event, series_time }, scope })
  return (await done).events
}

test('toda la serie cambia de hora y conserva cada día, con y sin horario de verano', async () => {
  const all = await weekly()
  db.prepare('UPDATE event SET reminder_sent = 1 WHERE recurrence_id = ?').run(all[0].recurrence_id)
  const updated = await update(all[2], TIME, 'all')
  assert.equal(updated.length, all.length)
  const [first, second] = rowsOf([all[0].id, all[1].id])
  assert.equal(first.start, '2027-03-22T18:00:00.000Z')
  assert.equal(first.end, '2027-03-22T19:30:00.000Z')
  assert.equal(second.start, '2027-03-29T17:00:00.000Z')
  assert.equal(second.end, '2027-03-29T18:30:00.000Z')
  assert.equal(second.reminder_sent, 0)
  assert.deepEqual(updated.find(e => e.id === second.id), second)
})

test('«este y los siguientes» no toca las anteriores', async () => {
  const all = await weekly()
  const updated = await update(all[2], TIME, 'future')
  assert.equal(updated.length, all.length - 2)
  const [before, from] = rowsOf([all[1].id, all[2].id])
  assert.equal(before.start, all[1].start)
  assert.equal(from.start, '2027-04-05T17:00:00.000Z')
})

test('sin series_time las horas no cambian', async () => {
  const all = await weekly()
  await update({ ...all[0], title: 'otro' }, undefined, 'all')
  assert.equal(rowsOf([all[1].id])[0].start, all[1].start)
})

test('una serie de día completo no gana hora', async () => {
  const all = await weekly({ start: '2027-03-22', end: '2027-03-23' })
  await update(all[0], TIME, 'all')
  assert.equal(rowsOf([all[1].id])[0].start, all[1].start)
})

test('una hora no válida descarta el cambio entero', async () => {
  const all = await weekly()
  for (const series_time of [{ ...TIME, start: '25:00' }, { ...TIME, end: '19:00' }, { ...TIME, timezone: 'Marte/Base' }, 'x']) {
    socket.emit('update-event', { room: 'horas', event: { ...all[0], title: 'malo', series_time }, scope: 'all' })
  }
  await update({ ...all[0], title: 'bueno' }, undefined, 'future') // sirve de barrera
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM event WHERE title = 'malo'").get().n, 0)
})
