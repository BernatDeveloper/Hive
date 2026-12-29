import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

// Menús semanales sin fecha. `slots` son las comidas y `days` los días que
// muestra cada uno (0 = lunes). Desactivarlos no borra sus platos.

const toMenu = row => ({ ...row, slots: JSON.parse(row.slots), days: JSON.parse(row.days) })
// Huecos posibles, en el orden del día.
export const MEAL_SLOTS = ['breakfast', 'snack_am', 'lunch', 'snack_pm', 'dinner']
const orderSlots = slots => MEAL_SLOTS.filter(slot => slots.includes(slot))
const orderDays = days => [...new Set(days)].sort((a, b) => a - b)

export function getMenus(room) {
  return db.prepare('SELECT * FROM menu WHERE room = ? ORDER BY created_at, rowid').all(room).map(toMenu)
}

export function getMenu(id) {
  const row = db.prepare('SELECT * FROM menu WHERE id = ?').get(id)
  return row ? toMenu(row) : null
}

export function getMenuMeals(room) {
  return db.prepare(`
    SELECT mm.* FROM menu_meal mm JOIN menu m ON m.id = mm.menu_id
    WHERE m.room = ? ORDER BY mm.menu_id, mm.weekday, mm.slot
  `).all(room)
}

const mealsOf = menuId => db.prepare('SELECT * FROM menu_meal WHERE menu_id = ? ORDER BY weekday, slot').all(menuId)

export function getActiveMenuId(room) {
  return db.prepare('SELECT active_menu_id FROM room WHERE name = ?').get(room)?.active_menu_id ?? null
}

export function setActiveMenu(room, id) {
  db.prepare('UPDATE room SET active_menu_id = ? WHERE name = ?').run(id, room)
}

function insertMenu(menu) {
  db.prepare(`
    INSERT INTO menu (id, room, name, slots, days, created_at, updated_at)
    VALUES (@id, @room, @name, @slots, @days, @created_at, @updated_at)
  `).run({ ...menu, slots: JSON.stringify(menu.slots), days: JSON.stringify(menu.days) })
}

function insertMenuMeals(meals) {
  const insert = db.prepare(`
    INSERT INTO menu_meal (menu_id, weekday, slot, text, updated_at, last_editor_name, last_editor_color)
    VALUES (@menu_id, @weekday, @slot, @text, @updated_at, @last_editor_name, @last_editor_color)
  `)
  for (const meal of meals) insert.run(meal)
}

export function createMenu(room, { name, slots, days }) {
  const now = new Date().toISOString()
  const menu = { id: randomUUID(), room, name, slots: orderSlots(slots), days: orderDays(days), created_at: now, updated_at: now }
  insertMenu(menu)
  return menu
}

// Solo cambia los campos presentes.
export function updateMenu(id, changes) {
  const menu = getMenu(id)
  const next = {
    name: changes.name ?? menu.name,
    slots: changes.slots ? orderSlots(changes.slots) : menu.slots,
    days: changes.days ? orderDays(changes.days) : menu.days,
  }
  db.prepare('UPDATE menu SET name = ?, slots = ?, days = ?, updated_at = ? WHERE id = ?')
    .run(next.name, JSON.stringify(next.slots), JSON.stringify(next.days), new Date().toISOString(), id)
  return getMenu(id)
}

export const duplicateMenu = db.transaction((id, name) => {
  const source = getMenu(id)
  const menu = createMenu(source.room, { ...source, name })
  const meals = mealsOf(id).map(meal => ({ ...meal, menu_id: menu.id, updated_at: menu.created_at }))
  insertMenuMeals(meals)
  return { menu, meals }
})

export const deleteMenu = db.transaction((id) => {
  const menu = getMenu(id)
  const meals = mealsOf(id)
  const wasActive = getActiveMenuId(menu.room) === id
  if (wasActive) setActiveMenu(menu.room, null)
  db.prepare('DELETE FROM menu WHERE id = ?').run(id)
  return { menu, meals, wasActive }
})

// Deshacer un borrado. Vuelve a ser el activo solo si no se ha elegido otro.
export const restoreMenu = db.transaction(({ menu, meals, wasActive }) => {
  const restored = { ...menu, updated_at: new Date().toISOString() }
  insertMenu(restored)
  insertMenuMeals(meals)
  const reactivated = wasActive && !getActiveMenuId(menu.room)
  if (reactivated) setActiveMenu(menu.room, menu.id)
  return { menu: restored, meals, reactivated }
})

// Crea o sustituye (gana la última escritura).
export function setMenuMeal(menuId, weekday, slot, text, editor) {
  return db.prepare(`
    INSERT INTO menu_meal (menu_id, weekday, slot, text, updated_at, last_editor_name, last_editor_color)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (menu_id, weekday, slot) DO UPDATE SET
      text = excluded.text, updated_at = excluded.updated_at,
      last_editor_name = excluded.last_editor_name, last_editor_color = excluded.last_editor_color
    RETURNING *
  `).get(menuId, weekday, slot, text, new Date().toISOString(), sanitizeEditorName(editor.name), sanitizeEditorColor(editor.color))
}

// true si había algo que borrar.
export function deleteMenuMeal(menuId, weekday, slot) {
  return db.prepare('DELETE FROM menu_meal WHERE menu_id = ? AND weekday = ? AND slot = ?').run(menuId, weekday, slot).changes > 0
}
