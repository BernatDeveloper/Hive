import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { getMeals, getMealSlots } from '../db/index.js'
import { LIMITS } from '../config/limits.js'
import { startTestServer, connect, once } from './helpers.js'

// Menú semanal: un texto por sala, día y hueco.

let server
const sockets = []

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

async function send(s, event, payload, reply) {
  const p = once(s, reply)
  s.emit(event, payload)
  return p
}

async function open(ip) {
  const s = connect(server.url, ip)
  sockets.push(s)
  await once(s, 'connect')
  return s
}

async function setup(ip) {
  const name = 'menu-' + Math.random().toString(36).slice(2, 9)
  const s = await open(ip)
  await send(s, 'create-room', { name, password: 'test1234' }, 'room-created')
  const granted = await send(s, 'join-room', { name, password: 'test1234' }, 'access-granted')
  return { s, name, granted }
}

const meal = (room, extra = {}) => ({ room, date: '2027-01-04', slot: 'lunch', text: 'Lentejas', ...extra })
// Los mensajes se procesan en orden: cuando llega la respuesta, los anteriores ya pasaron.
const flush = (s, room) => send(s, 'create-list', { room, title: 'fin' }, 'list-created')

test('una sala nueva empieza sin menú y con comida y cena', async () => {
  const { granted } = await setup('10.90.0.1')
  assert.deepEqual(granted.meals, [])
  assert.deepEqual(granted.mealSlots, ['lunch', 'dinner'])
})

test('apuntar se difunde a la sala, con autor, y repetir no duplica', async () => {
  const { s, name } = await setup('10.90.0.2')
  const other = await open('10.90.0.3')
  await send(other, 'join-room', { name, password: 'test1234' }, 'access-granted')

  const seen = once(other, 'meal-updated')
  s.emit('set-meal', meal(name, { text: '  Lentejas  ', editor_name: 'Ana', editor_color: '#FF0000' }))
  const created = await seen
  assert.deepEqual(Object.keys(created).sort(), ['date', 'last_editor_color', 'last_editor_name', 'room', 'slot', 'text', 'updated_at'])
  assert.equal(created.text, 'Lentejas')
  assert.equal(created.last_editor_name, 'Ana')
  assert.equal(created.last_editor_color, '#ff0000')

  await send(s, 'set-meal', meal(name, { text: 'Arroz' }), 'meal-updated')
  assert.deepEqual(getMeals(name).map(m => m.text), ['Arroz'])
})

test('texto vacío borra el hueco', async () => {
  const { s, name } = await setup('10.90.0.4')
  await send(s, 'set-meal', meal(name), 'meal-updated')
  assert.deepEqual(await send(s, 'set-meal', meal(name, { text: '  ' }), 'meal-deleted'), { date: '2027-01-04', slot: 'lunch' })
  assert.deepEqual(getMeals(name), [])
})

test('rechaza fecha inexistente, hueco desconocido y texto no válido', async () => {
  const { s, name } = await setup('10.90.0.5')
  for (const bad of [{ date: '2027-02-30' }, { date: '4/1/2027' }, { slot: 'brunch' }, { text: 'x'.repeat(201) }, { text: null }, { text: 5 }]) {
    s.emit('set-meal', meal(name, bad))
  }
  await flush(s, name)
  assert.deepEqual(getMeals(name), [])
})

test('huecos: se guardan en orden del día, sin repetidos, y se difunden', async () => {
  const { s, name } = await setup('10.90.0.6')
  const res = await send(s, 'update-meal-slots', { room: name, slots: ['dinner', 'breakfast', 'dinner'] }, 'meal-slots-updated')
  assert.deepEqual(res, { slots: ['breakfast', 'dinner'] })
  const again = await send(s, 'join-room', { name, password: 'test1234' }, 'access-granted')
  assert.deepEqual(again.mealSlots, ['breakfast', 'dinner'])
  assert.equal(again.room.meal_slots, undefined)
})

test('huecos: rechaza lista vacía o con desconocidos', async () => {
  const { s, name } = await setup('10.90.0.7')
  for (const slots of [[], ['lunch', 'brunch'], 'lunch', undefined]) s.emit('update-meal-slots', { room: name, slots })
  await flush(s, name)
  assert.deepEqual(getMealSlots(name), ['lunch', 'dinner'])
})

test('desactivar un hueco no borra lo apuntado', async () => {
  const { s, name } = await setup('10.90.0.8')
  await send(s, 'set-meal', meal(name), 'meal-updated')
  await send(s, 'update-meal-slots', { room: name, slots: ['dinner'] }, 'meal-slots-updated')
  assert.equal(getMeals(name).length, 1)
})

test('sin acceso a la sala no se lee ni se escribe', async () => {
  const a = await setup('10.90.0.9')
  const b = await setup('10.90.0.10')
  await send(a.s, 'set-meal', meal(a.name), 'meal-updated')
  b.s.emit('set-meal', meal(a.name, { text: 'intruso' }))
  b.s.emit('update-meal-slots', { room: a.name, slots: ['breakfast'] })
  await flush(b.s, b.name)
  assert.deepEqual(getMeals(a.name).map(m => m.text), ['Lentejas'])
  assert.deepEqual(getMealSlots(a.name), ['lunch', 'dinner'])
  assert.deepEqual(getMeals(b.name), [])
})

test('la cuota corta las altas pero deja editar', async () => {
  const { s, name } = await setup('10.90.0.11')
  const max = LIMITS.maxPerRoom.meal
  LIMITS.maxPerRoom.meal = 1
  try {
    await send(s, 'set-meal', meal(name), 'meal-updated')
    const error = await send(s, 'set-meal', meal(name, { slot: 'dinner' }), 'meal-error')
    assert.match(error.message, /menú/)
    await send(s, 'set-meal', meal(name, { text: 'Arroz' }), 'meal-updated')
    assert.deepEqual(getMeals(name).map(m => m.text), ['Arroz'])
  } finally {
    LIMITS.maxPerRoom.meal = max
  }
})

test('borrar la sala borra su menú', async () => {
  const { s, name } = await setup('10.90.0.12')
  await send(s, 'set-meal', meal(name), 'meal-updated')
  db.prepare('DELETE FROM room WHERE name = ?').run(name)
  assert.deepEqual(getMeals(name), [])
})
