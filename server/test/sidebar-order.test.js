import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { getLists, getNotes, getBookmarks } from '../db/index.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

// Orden manual de las listas y las notas de una sala.

let server
const sockets = []

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function join(ip) {
  const name = 'side-' + Math.random().toString(36).slice(2, 9)
  const s = connect(server.url, ip)
  sockets.push(s)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  await once(s, 'access-granted')
  return { s, name }
}

async function send(s, event, payload, reply) {
  const p = once(s, reply)
  s.emit(event, payload)
  return p
}

const newList = (s, room, title) => send(s, 'create-list', { room, title }, 'list-created')
const newNote = (s, room, title) => send(s, 'create-note', { room, title }, 'note-created')
const listTitles = room => getLists(room).map(l => l.title)
const noteTitles = room => getNotes(room).map(n => n.title)

test('listas: las nuevas al final, reordenar se guarda y se difunde', async () => {
  const { s, name } = await join('10.81.0.1')
  const [a, b, c] = [await newList(s, name, 'a'), await newList(s, name, 'b'), await newList(s, name, 'c')]
  assert.deepEqual(listTitles(name), ['a', 'b', 'c'])

  const { positions } = await send(s, 'reorder-lists', { room: name, ids: [c.id, a.id, b.id] }, 'lists-reordered')
  assert.deepEqual(positions.map(p => p.id), [c.id, a.id, b.id])
  assert.deepEqual(listTitles(name), ['c', 'a', 'b'])

  await newList(s, name, 'd')
  assert.deepEqual(listTitles(name), ['c', 'a', 'b', 'd'])

  const offer = await emitAck(s, 'delete-list', { room: name, id: a.id })
  await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })
  assert.deepEqual(listTitles(name), ['c', 'a', 'b', 'd'])
})

test('notas: nuevas arriba, editar no las mueve y el orden sobrevive a deshacer', async () => {
  const { s, name } = await join('10.81.0.2')
  const [a, b, c] = [await newNote(s, name, 'a'), await newNote(s, name, 'b'), await newNote(s, name, 'c')]
  assert.deepEqual(noteTitles(name), ['c', 'b', 'a'])

  await send(s, 'reorder-notes', { room: name, ids: [a.id, c.id, b.id] }, 'notes-reordered')
  assert.deepEqual(noteTitles(name), ['a', 'c', 'b'])

  await emitAck(s, 'update-note', { room: name, note: { id: b.id, title: 'b', body: 'x', updated_at: b.updated_at } })
  assert.deepEqual(noteTitles(name), ['a', 'c', 'b'])

  const offer = await emitAck(s, 'delete-note', { room: name, id: c.id })
  await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })
  assert.deepEqual(noteTitles(name), ['a', 'c', 'b'])
})

test('notas: fijar o desfijar la pone arriba de su grupo', async () => {
  const { s, name } = await join('10.81.0.3')
  const [a, b, c] = [await newNote(s, name, 'a'), await newNote(s, name, 'b'), await newNote(s, name, 'c')]
  const pin = (id, pinned) => send(s, 'toggle-note-pin', { room: name, id, pinned }, 'note-updated')

  await pin(a.id, true)
  await pin(b.id, true)
  assert.deepEqual(noteTitles(name), ['b', 'a', 'c'])
  await pin(b.id, true) // repetirlo no la mueve
  await pin(a.id, false)
  assert.deepEqual(noteTitles(name), ['b', 'a', 'c'])
})

test('no se tocan listas ni notas de otra sala', async () => {
  const mine = await join('10.81.0.4')
  const theirs = await join('10.81.0.5')
  const [x, y] = [await newList(theirs.s, theirs.name, 'x'), await newList(theirs.s, theirs.name, 'y')]
  const [n, m] = [await newNote(theirs.s, theirs.name, 'n'), await newNote(theirs.s, theirs.name, 'm')]
  const [a, b] = [await newList(mine.s, mine.name, 'a'), await newList(mine.s, mine.name, 'b')]

  mine.s.emit('reorder-lists', { room: theirs.name, ids: [y.id, x.id] })
  mine.s.emit('reorder-notes', { room: mine.name, ids: [n.id, m.id] })
  mine.s.emit('reorder-lists', { room: mine.name, ids: 'no' })
  await send(mine.s, 'reorder-lists', { room: mine.name, ids: [y.id, b.id, x.id, a.id] }, 'lists-reordered')
  assert.deepEqual(listTitles(mine.name), ['b', 'a'])
  assert.deepEqual(listTitles(theirs.name), ['x', 'y'])
  assert.deepEqual(noteTitles(theirs.name), ['m', 'n'])
})

test('marcadores: nuevos arriba, reordenar se guarda, editar no los mueve y deshacer respeta el sitio', async () => {
  const { s, name } = await join('10.81.0.6')
  // IP privada: la vista previa falla sin salir a la red.
  const newBookmark = path => send(s, 'create-bookmark', { room: name, url: `http://10.0.0.1/${path}` }, 'bookmark-created')
  const [a, b, c] = [await newBookmark('a'), await newBookmark('b'), await newBookmark('c')]
  const paths = () => getBookmarks(name).map(x => x.url.split('/').pop())
  assert.deepEqual(paths(), ['c', 'b', 'a'])

  const { positions } = await send(s, 'reorder-bookmarks', { room: name, ids: [a.id, c.id, b.id] }, 'bookmarks-reordered')
  assert.deepEqual(positions.map(p => p.id), [a.id, c.id, b.id])
  assert.deepEqual(paths(), ['a', 'c', 'b'])

  await send(s, 'update-bookmark', { room: name, id: b.id, favorite: true }, 'bookmark-updated')
  const offer = await emitAck(s, 'delete-bookmark', { room: name, id: c.id })
  await emitAck(s, 'undo-delete', { room: name, token: offer.undoToken })
  assert.deepEqual(paths(), ['a', 'c', 'b'])

  const other = await join('10.81.0.7')
  other.s.emit('reorder-bookmarks', { room: name, ids: [b.id, a.id] })
  await send(other.s, 'create-list', { room: other.name, title: 'x' }, 'list-created')
  assert.deepEqual(paths(), ['a', 'c', 'b'])
})
