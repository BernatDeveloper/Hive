import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { db } from '../db/connection.js'
import { getMenus, getMenuMeals, getActiveMenuId } from '../db/index.js'
import { LIMITS } from '../config/limits.js'
import { cleanInactiveRooms } from '../services/cleanup.js'
import { startTestServer, connect, once } from './helpers.js'

// Menús semanales sin fecha: varios por sala y uno activo.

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
  const name = 'menus-' + Math.random().toString(36).slice(2, 9)
  const s = await open(ip)
  await send(s, 'create-room', { name, password: 'test1234' }, 'room-created')
  const granted = await send(s, 'join-room', { name, password: 'test1234' }, 'access-granted')
  return { s, name, granted }
}

const ask = (s, event, payload) => s.timeout(2000).emitWithAck(event, payload)
const create = async (s, room, extra = {}) =>
  (await ask(s, 'create-menu', { room, name: 'Normal', slots: ['lunch', 'dinner'], days: [0, 1, 2, 3, 4, 5, 6], ...extra })).menu
const dish = (room, menuId, extra = {}) => ({ room, menuId, weekday: 0, slot: 'lunch', text: 'Lentejas', ...extra })
const flush = (s, room) => send(s, 'create-list', { room, title: 'fin' }, 'list-created')
const texts = room => getMenuMeals(room).map(m => `${m.weekday} ${m.slot} ${m.text}`)

test('una sala nueva no tiene menús', async () => {
  const { granted } = await setup('10.91.0.1')
  assert.deepEqual(granted.menus, [])
  assert.deepEqual(granted.menuMeals, [])
  assert.equal(granted.activeMenuId, null)
})

test('el primer menú queda activo y el segundo no; se difunden', async () => {
  const { s, name } = await setup('10.91.0.2')
  const other = await open('10.91.0.3')
  await send(other, 'join-room', { name, password: 'test1234' }, 'access-granted')

  const created = once(other, 'menu-created')
  const active = once(other, 'active-menu-updated')
  const first = await create(s, name, { name: '  Normal ', slots: ['dinner', 'breakfast', 'dinner'], days: [4, 0, 0] })
  assert.deepEqual(Object.keys((await created).menu).sort(), ['created_at', 'days', 'id', 'name', 'room', 'slots', 'updated_at'])
  assert.equal(first.name, 'Normal')
  assert.deepEqual(first.slots, ['breakfast', 'dinner'])
  assert.deepEqual(first.days, [0, 4])
  assert.deepEqual(await active, { activeMenuId: first.id })

  await create(s, name, { name: 'Verano' })
  assert.equal(getActiveMenuId(name), first.id)
  const again = await send(s, 'join-room', { name, password: 'test1234' }, 'access-granted')
  assert.deepEqual(again.menus.map(m => m.name), ['Normal', 'Verano'])
  assert.equal(again.room.active_menu_id, undefined)
})

test('crear rechaza nombre, comidas o días no válidos', async () => {
  const { s, name } = await setup('10.91.0.4')
  const base = { room: name, name: 'M', slots: ['lunch'], days: [0] }
  for (const bad of [{ name: ' ' }, { name: 'x'.repeat(61) }, { slots: [] }, { slots: ['brunch'] }, { days: [] }, { days: [7] }, { days: ['0'] }, { days: 'L' }]) {
    assert.deepEqual(await ask(s, 'create-menu', { ...base, ...bad }), { ok: false })
  }
  assert.deepEqual(getMenus(name), [])
})

test('editar cambia solo lo enviado y no borra platos', async () => {
  const { s, name } = await setup('10.91.0.5')
  const menu = await create(s, name)
  await send(s, 'set-menu-meal', dish(name, menu.id, { weekday: 5 }), 'menu-meal-updated')
  const updated = await send(s, 'update-menu', { room: name, id: menu.id, days: [0] }, 'menu-updated')
  assert.equal(updated.name, 'Normal')
  assert.deepEqual(updated.days, [0])
  assert.deepEqual(texts(name), ['5 lunch Lentejas'])
  s.emit('update-menu', { room: name, id: menu.id, name: 'Otro', slots: [] })
  await flush(s, name)
  assert.equal(getMenus(name)[0].name, 'Normal')
})

test('platos: se difunden con autor, se sustituyen y el texto vacío borra', async () => {
  const { s, name } = await setup('10.91.0.6')
  const menu = await create(s, name)
  const saved = await send(s, 'set-menu-meal', dish(name, menu.id, { text: ' Arroz ', editor_name: 'Ana', editor_color: '#FF0000' }), 'menu-meal-updated')
  assert.deepEqual(Object.keys(saved).sort(), ['last_editor_color', 'last_editor_name', 'menu_id', 'slot', 'text', 'updated_at', 'weekday'])
  assert.equal(saved.text, 'Arroz')
  assert.equal(saved.last_editor_color, '#ff0000')
  await send(s, 'set-menu-meal', dish(name, menu.id), 'menu-meal-updated')
  assert.deepEqual(texts(name), ['0 lunch Lentejas'])
  assert.deepEqual(await send(s, 'set-menu-meal', dish(name, menu.id, { text: '' }), 'menu-meal-deleted'), { menu_id: menu.id, weekday: 0, slot: 'lunch' })
  for (const bad of [{ weekday: 7 }, { weekday: '0' }, { slot: 'x' }, { text: 'x'.repeat(201) }, { text: null }]) {
    s.emit('set-menu-meal', dish(name, menu.id, bad))
  }
  await flush(s, name)
  assert.deepEqual(texts(name), [])
})

test('activar otro menú o ninguno', async () => {
  const { s, name } = await setup('10.91.0.7')
  await create(s, name)
  const second = await create(s, name, { name: 'Verano' })
  assert.deepEqual(await send(s, 'set-active-menu', { room: name, id: second.id }, 'active-menu-updated'), { activeMenuId: second.id })
  assert.deepEqual(await send(s, 'set-active-menu', { room: name, id: null }, 'active-menu-updated'), { activeMenuId: null })
  s.emit('set-active-menu', { room: name, id: 'no-existe' })
  await flush(s, name)
  assert.equal(getActiveMenuId(name), null)
})

test('duplicar copia comidas, días y platos, sin activar la copia', async () => {
  const { s, name } = await setup('10.91.0.8')
  const menu = await create(s, name, { slots: ['lunch'], days: [0, 1] })
  await send(s, 'set-menu-meal', dish(name, menu.id), 'menu-meal-updated')
  await send(s, 'set-menu-meal', dish(name, menu.id, { weekday: 6, text: 'Oculto' }), 'menu-meal-updated')
  const created = once(s, 'menu-created')
  const res = await ask(s, 'duplicate-menu', { room: name, id: menu.id })
  const { menu: copy, meals } = await created
  assert.deepEqual(res.menu, copy)
  assert.notEqual(copy.id, menu.id)
  assert.equal(copy.name, 'Normal (copia)')
  assert.deepEqual([copy.slots, copy.days], [['lunch'], [0, 1]])
  assert.deepEqual(meals.map(m => m.text), ['Lentejas', 'Oculto'])
  assert.equal(getActiveMenuId(name), menu.id)
})

test('borrar el activo deja la sala sin activo; deshacer lo devuelve todo', async () => {
  const { s, name } = await setup('10.91.0.9')
  const menu = await create(s, name)
  await send(s, 'set-menu-meal', dish(name, menu.id), 'menu-meal-updated')
  const { undoToken, label } = await ask(s, 'delete-menu', { room: name, id: menu.id })
  assert.equal(label, 'Normal')
  assert.deepEqual([getMenus(name), getMenuMeals(name), getActiveMenuId(name)], [[], [], null])

  assert.deepEqual(await ask(s, 'undo-delete', { room: name, token: undoToken }), { ok: true })
  assert.deepEqual(getMenus(name), [menu].map(m => ({ ...m, updated_at: getMenus(name)[0].updated_at })))
  assert.deepEqual(texts(name), ['0 lunch Lentejas'])
  assert.equal(getActiveMenuId(name), menu.id)
})

test('deshacer no quita el activo que se haya elegido después', async () => {
  const { s, name } = await setup('10.91.0.10')
  const first = await create(s, name)
  const second = await create(s, name, { name: 'Verano' })
  const { undoToken } = await ask(s, 'delete-menu', { room: name, id: first.id })
  await send(s, 'set-active-menu', { room: name, id: second.id }, 'active-menu-updated')
  await ask(s, 'undo-delete', { room: name, token: undoToken })
  assert.equal(getActiveMenuId(name), second.id)
})

test('nadie toca los menús de otra sala', async () => {
  const a = await setup('10.91.0.11')
  const b = await setup('10.91.0.12')
  const menu = await create(a.s, a.name)
  await send(a.s, 'set-menu-meal', dish(a.name, menu.id), 'menu-meal-updated')

  // Sin acceso a la sala A, y con la propia sala B pero el id de A.
  for (const room of [a.name, b.name]) {
    b.s.emit('update-menu', { room, id: menu.id, name: 'intruso' })
    b.s.emit('set-menu-meal', dish(room, menu.id, { text: 'intruso' }))
    b.s.emit('set-active-menu', { room, id: menu.id })
    b.s.emit('delete-menu', { room, id: menu.id })
    b.s.emit('duplicate-menu', { room, id: menu.id })
  }
  await flush(b.s, b.name)
  assert.deepEqual(getMenus(a.name).map(m => m.name), ['Normal'])
  assert.deepEqual(texts(a.name), ['0 lunch Lentejas'])
  assert.deepEqual(getMenus(b.name), [])
  assert.equal(getActiveMenuId(b.name), null)
})

test('la cuota corta crear y duplicar', async () => {
  const { s, name } = await setup('10.91.0.13')
  const max = LIMITS.maxPerRoom.menu
  LIMITS.maxPerRoom.menu = 1
  try {
    const menu = await create(s, name)
    const error = once(s, 'menu-error')
    assert.deepEqual(await ask(s, 'duplicate-menu', { room: name, id: menu.id }), { ok: false })
    assert.match((await error).message, /menús/)
    assert.equal(getMenus(name).length, 1)
  } finally {
    LIMITS.maxPerRoom.menu = max
  }
})

test('una sala antigua con un menú reciente no se borra; borrar la sala borra sus menús', async () => {
  const { s, name } = await setup('10.91.0.14')
  const menu = await create(s, name)
  await send(s, 'set-menu-meal', dish(name, menu.id), 'menu-meal-updated')
  db.prepare("UPDATE room SET created_at = '2000-01-01 00:00:00' WHERE name = ?").run(name)
  cleanInactiveRooms()
  assert.equal(getMenus(name).length, 1)
  db.prepare('DELETE FROM room WHERE name = ?').run(name)
  assert.deepEqual([getMenus(name), getMenuMeals(name)], [[], []])
})
