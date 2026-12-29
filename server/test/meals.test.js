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

const copy = (s, room, from = '2026-12-28', to = '2027-01-04') => s.timeout(2000).emitWithAck('copy-meal-week', { room, from, to })
const byDay = name => getMeals(name).map(m => `${m.date} ${m.slot} ${m.text}`)

test('copiar semana rellena solo los huecos vacíos y visibles, cruzando de año', async () => {
  const { s, name } = await setup('10.90.0.13')
  for (const extra of [
    { date: '2026-12-28', text: 'Lentejas' },
    { date: '2027-01-03', slot: 'dinner', text: 'Sopa' },
    { date: '2026-12-29', text: 'Arroz' },
    { date: '2026-12-28', slot: 'breakfast', text: 'Oculto' },
    { date: '2027-01-05', text: 'Ya estaba' },
  ]) await send(s, 'set-meal', meal(name, extra), 'meal-updated')

  const res = await copy(s, name)
  assert.equal(res.ok, true)
  assert.equal(res.copied, 2)
  assert.deepEqual(byDay(name).filter(m => m >= '2027-01-04'), [
    '2027-01-04 lunch Lentejas', '2027-01-05 lunch Ya estaba', '2027-01-10 dinner Sopa',
  ])
  assert.equal((await copy(s, name)).copied, 0)
})

test('copiar semana avisa si la anterior está vacía y rechaza fechas que no son lunes', async () => {
  const { s, name } = await setup('10.90.0.14')
  assert.deepEqual(await copy(s, name), { ok: true, copied: 0, sourceEmpty: true })
  for (const [from, to] of [['2026-12-29', '2027-01-04'], ['2026-12-28', '2026-12-28'], ['x', '2027-01-04']]) {
    assert.deepEqual(await copy(s, name, from, to), { ok: false })
  }
})

test('deshacer la copia quita solo lo que nadie ha editado', async () => {
  const { s, name } = await setup('10.90.0.15')
  await send(s, 'set-meal', meal(name, { date: '2026-12-28', text: 'Lentejas' }), 'meal-updated')
  await send(s, 'set-meal', meal(name, { date: '2026-12-29', text: 'Arroz' }), 'meal-updated')
  const { undoToken } = await copy(s, name)
  await new Promise(resolve => setTimeout(resolve, 5))
  await send(s, 'set-meal', meal(name, { date: '2027-01-05', text: 'Cambiado' }), 'meal-updated')

  assert.deepEqual(await s.timeout(2000).emitWithAck('undo-delete', { room: name, token: undoToken }), { ok: true })
  assert.deepEqual(byDay(name), ['2026-12-28 lunch Lentejas', '2026-12-29 lunch Arroz', '2027-01-05 lunch Cambiado'])
})

test('una copia que no cabe en la cuota no copia nada', async () => {
  const { s, name } = await setup('10.90.0.16')
  await send(s, 'set-meal', meal(name, { date: '2026-12-28' }), 'meal-updated')
  await send(s, 'set-meal', meal(name, { date: '2026-12-29' }), 'meal-updated')
  const max = LIMITS.maxPerRoom.meal
  LIMITS.maxPerRoom.meal = 3
  try {
    assert.deepEqual(await copy(s, name), { ok: false })
    assert.equal(getMeals(name).length, 2)
  } finally {
    LIMITS.maxPerRoom.meal = max
  }
})

// El envío del menú a una lista necesita saber si cada ítem se guardó.
test('create-list-item confirma lo guardado y lo rechazado, en orden', async () => {
  const { s, name } = await setup('10.90.0.17')
  const list = await send(s, 'create-list', { room: name, title: 'Compra' }, 'list-created')
  const add = (text, listId = list.id) => s.timeout(2000).emitWithAck('create-list-item', { room: name, listId, text })
  const lines = Array.from({ length: 30 }, (_, i) => `ingrediente ${i}`)
  assert.deepEqual(await Promise.all(lines.map(line => add(line))), lines.map(() => ({ ok: true })))
  const stored = db.prepare('SELECT text FROM list_item WHERE list_id = ? ORDER BY position').all(list.id)
  assert.deepEqual(stored.map(i => i.text), lines)
  assert.deepEqual(await add('x', 'no-existe'), { ok: false })
  const max = LIMITS.maxPerRoom.list_item
  LIMITS.maxPerRoom.list_item = 30
  try {
    assert.deepEqual(await add('no cabe'), { ok: false })
  } finally {
    LIMITS.maxPerRoom.list_item = max
  }
})
