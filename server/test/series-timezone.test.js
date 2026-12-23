import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once } from './helpers.js'

let server, socket

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.3.1')
  socket.emit('create-room', { name: 'zona', password: 'password-123', timezone: 'Europe/Madrid' })
  await once(socket, 'room-created')
})
after(async () => { socket.close(); await server.close() })

// 10:00 UTC del 27-03-2027, la víspera del cambio de horario en Madrid.
async function secondStart(timezone) {
  const created = once(socket, 'events-created')
  socket.emit('create-event', { room: 'zona', event: { title: 'x', start: '2027-03-27T10:00:00.000Z', end: '2027-03-27T11:00:00.000Z', recurrence_rule: 'weekly', timezone } })
  return (await created).map(e => e.start).sort()[1]
}

test('la serie se genera en la zona que manda el cliente', async () => {
  assert.equal(await secondStart('UTC'), '2027-04-03T10:00:00.000Z')
})

test('sin zona o con una no válida usa la de la sala', async () => {
  assert.equal(await secondStart(undefined), '2027-04-03T09:00:00.000Z')
  assert.equal(await secondStart('Marte/Base'), '2027-04-03T09:00:00.000Z')
})
