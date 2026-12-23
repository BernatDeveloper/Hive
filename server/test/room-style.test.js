import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { startTestServer, connect, once, emitAck } from './helpers.js'
import { getRoom, updateRoomStyle } from '../db/index.js'

let server, socket
const EMPTY = { primary_color: null, background_color: null, text_color: null, sidebar_color: null }
const VALID = { ...EMPTY, primary_color: '#AbC123' }
const stored = () => {
  const { primary_color, background_color, text_color, sidebar_color } = getRoom('estilo')
  return { primary_color, background_color, text_color, sidebar_color }
}

before(async () => {
  server = await startTestServer()
  socket = connect(server.url, '10.8.2.1')
  socket.emit('create-room', { name: 'estilo', password: 'password-123' })
  await once(socket, 'room-created')
})
after(async () => { socket.close(); await server.close() })

test('update-room-style: guarda hex y trata lo ausente como null', async () => {
  socket.emit('update-room-style', { name: 'estilo', styles: { primary_color: '#AbC123' } })
  await once(socket, 'style-updated')
  assert.deepEqual(stored(), VALID)
})

test('update-room-style: un valor que no es #rrggbb descarta el mensaje entero', async () => {
  for (const bad of ['url(https://example.com/x)', 'red', '#fff', '#12345g', '#123456;', 'x'.repeat(100_000), 5, {}]) {
    socket.emit('update-room-style', { name: 'estilo', styles: { primary_color: '#000000', background_color: bad } })
  }
  await emitAck(socket, 'leave-room', {}) // barrera: los anteriores ya se han procesado
  assert.deepEqual(stored(), VALID)
})

test('un color no válido ya guardado se entrega como null', () => {
  updateRoomStyle('estilo', { ...EMPTY, primary_color: 'url(x)', text_color: '#111111' })
  assert.deepEqual(stored(), { ...EMPTY, text_color: '#111111' })
})
