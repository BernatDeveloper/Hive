import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { nextTimestamp } from '../lib/time.js'

// Gastos que se repiten. Aquí solo la plantilla; quien crea los gastos es
// services/recurringExpenses.js. `updated_at` solo se mueve con cambios hechos
// por una persona (concurrencia optimista y limpieza de salas), no al avanzar
// `next_date`.

const fromRow = row => ({ ...row, shares: JSON.parse(row.shares), paused: Boolean(row.paused) })
const toRow = r => ({ ...r, shares: JSON.stringify(r.shares), paused: Number(r.paused) })

const COLUMNS = ['id', 'room', 'account_id', 'description', 'amount_cents', 'paid_by', 'split_mode', 'shares', 'tag',
  'frequency', 'start_date', 'next_date', 'paused', 'created_at', 'updated_at']

const insert = () => db.prepare(`
  INSERT OR IGNORE INTO expense_recurrence (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(c => '@' + c).join(', ')})
`)

export function getRecurrence(room, id) {
  const row = db.prepare('SELECT * FROM expense_recurrence WHERE id = ? AND room = ?').get(id, room)
  return row ? fromRow(row) : null
}

export function getRecurrences(room) {
  return db.prepare('SELECT * FROM expense_recurrence WHERE room = ? ORDER BY created_at, rowid').all(room).map(fromRow)
}

// Las que no están en pausa, con la zona de su sala; el día que es "hoy" depende de ella.
export function activeRecurrences() {
  return db.prepare(`
    SELECT e.*, r.timezone FROM expense_recurrence e JOIN room r ON r.name = e.room WHERE e.paused = 0
  `).all().map(fromRow)
}

export function createRecurrence(room, fields) {
  const now = new Date().toISOString()
  const row = { ...fields, id: randomUUID(), room, paused: false, created_at: now, updated_at: now }
  delete row.kind
  delete row.date
  insert().run(toRow(row))
  return getRecurrence(room, row.id)
}

export function updateRecurrence(current, changes) {
  const next = { ...current, ...changes, updated_at: nextTimestamp(current.updated_at) }
  const sets = COLUMNS.filter(c => !['id', 'room', 'account_id', 'created_at'].includes(c)).map(c => `${c} = @${c}`)
  db.prepare(`UPDATE expense_recurrence SET ${sets.join(', ')} WHERE id = @id AND room = @room`).run(toRow(next))
  return getRecurrence(current.room, current.id)
}

export function setNextDate(id, nextDate) {
  db.prepare('UPDATE expense_recurrence SET next_date = ? WHERE id = ?').run(nextDate, id)
}

// Pausa automática: no es actividad de nadie, así que `updated_at` no se mueve.
export function pauseRecurrence(room, id) {
  db.prepare('UPDATE expense_recurrence SET paused = 1 WHERE id = ? AND room = ?').run(id, room)
  return getRecurrence(room, id)
}

export function deleteRecurrence(room, id) {
  const recurrence = getRecurrence(room, id)
  if (recurrence) db.prepare('DELETE FROM expense_recurrence WHERE id = ?').run(id)
  return recurrence
}

export function restoreRecurrence(recurrence) {
  insert().run(toRow(recurrence))
  return getRecurrence(recurrence.room, recurrence.id)
}

export function hasExpenseOn(recurrenceId, date) {
  return Boolean(db.prepare('SELECT 1 FROM expense WHERE recurrence_id = ? AND date = ?').get(recurrenceId, date))
}
