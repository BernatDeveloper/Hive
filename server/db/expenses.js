import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { nextTimestamp } from '../lib/time.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

// Gastos compartidos. Los importes son SIEMPRE céntimos enteros y la suma de
// las partes es igual al importe (lo garantiza sockets/expenses.js antes de
// llegar aquí). Todas las consultas filtran por sala: conocer un id de otra
// sala no sirve de nada.

const toClientPerson = row => ({ ...row, archived: Boolean(row.archived) })

const sharesOf = expenseId =>
  db.prepare('SELECT person_id, share_cents FROM expense_share WHERE expense_id = ? ORDER BY person_id').all(expenseId)

export function getExpensePeople(room) {
  return db.prepare('SELECT * FROM expense_person WHERE room = ? ORDER BY created_at, rowid').all(room).map(toClientPerson)
}

export function createExpensePerson(room, name, color) {
  const person = {
    id: randomUUID(), room, name, color: sanitizeEditorColor(color), archived: 0, created_at: new Date().toISOString(),
  }
  db.prepare(`
    INSERT INTO expense_person (id, room, name, color, archived, created_at)
    VALUES (@id, @room, @name, @color, @archived, @created_at)
  `).run(person)
  return toClientPerson(person)
}

export function updateExpensePerson(room, id, { name, archived }) {
  db.prepare('UPDATE expense_person SET name = COALESCE(?, name), archived = COALESCE(?, archived) WHERE id = ? AND room = ?')
    .run(name ?? null, archived == null ? null : Number(archived), id, room)
  const row = db.prepare('SELECT * FROM expense_person WHERE id = ? AND room = ?').get(id, room)
  return row ? toClientPerson(row) : null
}

export function getExpense(room, id) {
  const row = db.prepare('SELECT * FROM expense WHERE id = ? AND room = ?').get(id, room)
  return row ? { ...row, shares: sharesOf(row.id) } : null
}

export function getExpenses(room) {
  const shares = new Map()
  const rows = db.prepare(`
    SELECT s.expense_id, s.person_id, s.share_cents FROM expense_share s
    JOIN expense e ON e.id = s.expense_id WHERE e.room = ? ORDER BY s.person_id
  `).all(room)
  for (const { expense_id, ...share } of rows) {
    if (!shares.has(expense_id)) shares.set(expense_id, [])
    shares.get(expense_id).push(share)
  }
  return db.prepare('SELECT * FROM expense WHERE room = ? ORDER BY date DESC, created_at DESC').all(room)
    .map(row => ({ ...row, shares: shares.get(row.id) ?? [] }))
}

function insertShares(expenseId, shares) {
  const insert = db.prepare('INSERT INTO expense_share (expense_id, person_id, share_cents) VALUES (?, ?, ?)')
  for (const s of shares) insert.run(expenseId, s.person_id, s.share_cents)
}

const insertExpense = () => db.prepare(`
  INSERT OR IGNORE INTO expense
    (id, room, kind, description, amount_cents, paid_by, date, split_mode, created_at, updated_at, last_editor_name, last_editor_color)
  VALUES
    (@id, @room, @kind, @description, @amount_cents, @paid_by, @date, @split_mode, @created_at, @updated_at, @last_editor_name, @last_editor_color)
`)

export function createExpense(room, fields, editorName, editorColor) {
  const now = new Date().toISOString()
  const { shares, ...columns } = fields
  const id = randomUUID()
  db.transaction(() => {
    insertExpense().run({
      ...columns, id, room, created_at: now, updated_at: now,
      last_editor_name: sanitizeEditorName(editorName), last_editor_color: sanitizeEditorColor(editorColor),
    })
    insertShares(id, shares)
  })()
  return getExpense(room, id)
}

// El llamante ya ha comprobado que existe y que la versión base sigue vigente.
export function updateExpense(current, fields, editorName, editorColor) {
  const { shares, ...columns } = fields
  db.transaction(() => {
    db.prepare(`
      UPDATE expense SET kind = @kind, description = @description, amount_cents = @amount_cents, paid_by = @paid_by,
        date = @date, split_mode = @split_mode, updated_at = @updated_at,
        last_editor_name = @last_editor_name, last_editor_color = @last_editor_color
      WHERE id = @id AND room = @room
    `).run({
      ...columns, id: current.id, room: current.room, updated_at: nextTimestamp(current.updated_at),
      last_editor_name: sanitizeEditorName(editorName), last_editor_color: sanitizeEditorColor(editorColor),
    })
    db.prepare('DELETE FROM expense_share WHERE expense_id = ?').run(current.id)
    insertShares(current.id, shares)
  })()
  return getExpense(current.room, current.id)
}

export function deleteExpense(room, id) {
  const expense = getExpense(room, id)
  if (expense) db.prepare('DELETE FROM expense WHERE id = ?').run(id) // las partes caen en cascada
  return expense
}

export function restoreExpense(expense) {
  const { shares, ...row } = expense
  db.transaction(() => {
    if (insertExpense().run(row).changes) insertShares(row.id, shares)
  })()
  return getExpense(row.room, row.id)
}
