import { db } from './connection.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

// Huecos posibles, en el orden del día.
export const MEAL_SLOTS = ['breakfast', 'snack_am', 'lunch', 'snack_pm', 'dinner']
const DEFAULT_SLOTS = ['lunch', 'dinner']

export function getMealSlots(room) {
  const stored = db.prepare('SELECT meal_slots FROM room WHERE name = ?').get(room)?.meal_slots
  return stored ? JSON.parse(stored) : [...DEFAULT_SLOTS]
}

// `slots` ya validados; se guardan sin repetidos y en el orden del día.
export function setMealSlots(room, slots) {
  const ordered = MEAL_SLOTS.filter(slot => slots.includes(slot))
  db.prepare('UPDATE room SET meal_slots = ? WHERE name = ?').run(JSON.stringify(ordered), room)
  return ordered
}

export function getMeals(room) {
  return db.prepare('SELECT * FROM meal WHERE room = ? ORDER BY date, slot').all(room)
}

export function hasMeal(room, date, slot) {
  return Boolean(db.prepare('SELECT 1 FROM meal WHERE room = ? AND date = ? AND slot = ?').get(room, date, slot))
}

// Crea o sustituye (gana la última escritura).
export function setMeal(room, date, slot, text, editor) {
  return db.prepare(`
    INSERT INTO meal (room, date, slot, text, updated_at, last_editor_name, last_editor_color)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (room, date, slot) DO UPDATE SET
      text = excluded.text, updated_at = excluded.updated_at,
      last_editor_name = excluded.last_editor_name, last_editor_color = excluded.last_editor_color
    RETURNING *
  `).get(room, date, slot, text, new Date().toISOString(), sanitizeEditorName(editor.name), sanitizeEditorColor(editor.color))
}

// true si había algo que borrar.
export function deleteMeal(room, date, slot) {
  return db.prepare('DELETE FROM meal WHERE room = ? AND date = ? AND slot = ?').run(room, date, slot).changes > 0
}

const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

// Lo que se copiaría de la semana que empieza en `from` a la de `to`: solo los
// huecos visibles de la sala que en el destino siguen vacíos.
export function planMealCopy(room, from, to) {
  const slots = getMealSlots(room)
  const week = monday => db.prepare('SELECT date, slot, text FROM meal WHERE room = ? AND date BETWEEN ? AND ? ORDER BY date, slot')
    .all(room, monday, addDays(monday, 6))
    .filter(meal => slots.includes(meal.slot))
  const source = week(from)
  const taken = new Set(week(to).map(meal => `${meal.date} ${meal.slot}`))
  const offset = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  const rows = source
    .map(meal => ({ ...meal, date: addDays(meal.date, offset) }))
    .filter(meal => !taken.has(`${meal.date} ${meal.slot}`))
  return { sourceCount: source.length, rows }
}

export const insertMeals = db.transaction((room, rows, editor) => rows.map(row => setMeal(room, row.date, row.slot, row.text, editor)))

// Deshacer una copia: solo se borra lo que nadie ha tocado desde entonces.
export function deleteMealIfUnchanged(room, date, slot, updatedAt) {
  return db.prepare('DELETE FROM meal WHERE room = ? AND date = ? AND slot = ? AND updated_at = ?')
    .run(room, date, slot, updatedAt).changes > 0
}
