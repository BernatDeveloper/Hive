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
