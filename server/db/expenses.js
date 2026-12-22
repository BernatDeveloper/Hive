import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { nextTimestamp } from '../lib/time.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'
import { getRecurrences, restoreRecurrence } from './recurrences.js'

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

// Solo se borra a quien no deja nada colgando: ni gastos o pagos, ni gastos que
// se repiten, ni una cuenta sin participantes. Devuelve null si no es de la sala,
// `{ blocked }` con el motivo, o `{ accountIds }` con las cuentas de las que sale.
export function deleteExpensePerson(room, id) {
  if (!db.prepare('SELECT 1 FROM expense_person WHERE id = ? AND room = ?').get(id, room)) return null
  const used = db.prepare(`
    SELECT 1 FROM expense WHERE paid_by = ?
    UNION SELECT 1 FROM expense_share WHERE person_id = ?
  `).get(id, id)
  if (used) return { blocked: 'expenses' }
  if (getRecurrences(room).some(r => r.paid_by === id || r.shares.some(s => s.person_id === id))) {
    return { blocked: 'recurrence' }
  }
  const accountIds = db.prepare('SELECT account_id FROM expense_account_person WHERE person_id = ?').all(id).map(r => r.account_id)
  if (accountIds.some(accountId => personIdsOf(accountId).length === 1)) return { blocked: 'sole-member' }
  db.prepare('DELETE FROM expense_person WHERE id = ?').run(id) // sale de sus cuentas en cascada
  return { accountIds }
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
    (id, room, kind, description, amount_cents, paid_by, date, split_mode, created_at, updated_at, last_editor_name, last_editor_color, account_id, tag, recurrence_id)
  VALUES
    (@id, @room, @kind, @description, @amount_cents, @paid_by, @date, @split_mode, @created_at, @updated_at, @last_editor_name, @last_editor_color, @account_id, @tag, @recurrence_id)
`)

// `updatedAt` es la "última actividad" del gasto; por defecto, ahora. Los que
// genera una repetición llevan la de la repetición para no mantener viva la sala.
export function createExpense(room, fields, editorName, editorColor, { recurrenceId = null, updatedAt } = {}) {
  const now = new Date().toISOString()
  const { shares, ...columns } = fields
  const id = randomUUID()
  db.transaction(() => {
    insertExpense().run({
      ...columns, id, room, created_at: now, updated_at: updatedAt ?? now, recurrence_id: recurrenceId,
      last_editor_name: sanitizeEditorName(editorName), last_editor_color: sanitizeEditorColor(editorColor),
    })
    insertShares(id, shares)
  })()
  return getExpense(room, id)
}

// El llamante ya ha comprobado que existe y que la versión base sigue vigente.
export function updateExpense(current, fields, editorName, editorColor) {
  const { shares, ...columns } = fields
  delete columns.account_id // un gasto no cambia de cuenta
  db.transaction(() => {
    db.prepare(`
      UPDATE expense SET kind = @kind, description = @description, amount_cents = @amount_cents, paid_by = @paid_by,
        date = @date, split_mode = @split_mode, tag = @tag, updated_at = @updated_at,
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
  // Si entretanto se borró su cuenta, no hay donde devolverlo.
  if (!getExpenseAccount(row.room, row.account_id)) return null
  db.transaction(() => {
    if (insertExpense().run(row).changes) insertShares(row.id, shares)
  })()
  return getExpense(row.room, row.id)
}

// ─── Cuentas ───
// Hacia el cliente no sale `is_default`; sí `person_ids`.

const personIdsOf = accountId =>
  db.prepare('SELECT person_id FROM expense_account_person WHERE account_id = ? ORDER BY person_id').all(accountId).map(r => r.person_id)

const toClientAccount = ({ is_default, ...row }) => ({ ...row, closed: Boolean(row.closed), person_ids: personIdsOf(row.id) })

export function getExpenseAccounts(room) {
  return db.prepare('SELECT * FROM expense_account WHERE room = ? ORDER BY created_at, rowid').all(room).map(toClientAccount)
}

export function getExpenseAccount(room, id) {
  const row = db.prepare('SELECT * FROM expense_account WHERE id = ? AND room = ?').get(id, room)
  return row ? toClientAccount(row) : null
}

export function isDefaultAccount(room, id) {
  return Boolean(db.prepare('SELECT 1 FROM expense_account WHERE id = ? AND room = ? AND is_default = 1').get(id, room))
}

export function addAccountPeople(accountId, personIds) {
  const insert = db.prepare('INSERT OR IGNORE INTO expense_account_person (account_id, person_id) VALUES (?, ?)')
  let added = 0
  for (const personId of personIds) added += insert.run(accountId, personId).changes
  return added > 0
}

export function createExpenseAccount(room, name, personIds, { isDefault = false } = {}) {
  const row = { id: randomUUID(), room, name, closed: 0, is_default: Number(isDefault), created_at: new Date().toISOString() }
  db.transaction(() => {
    db.prepare(`
      INSERT INTO expense_account (id, room, name, closed, is_default, created_at)
      VALUES (@id, @room, @name, @closed, @is_default, @created_at)
    `).run(row)
    addAccountPeople(row.id, personIds)
  })()
  return getExpenseAccount(room, row.id)
}

// Cuenta para un gasto que llega sin ella; se crea la primera vez.
export function useDefaultAccount(room, personIds) {
  const existing = db.prepare('SELECT id FROM expense_account WHERE room = ? AND is_default = 1').get(room)
  if (!existing) return { account: createExpenseAccount(room, 'General', personIds, { isDefault: true }), created: true }
  const changed = addAccountPeople(existing.id, personIds)
  return { account: getExpenseAccount(room, existing.id), changed }
}

// El llamante ya ha comprobado que la cuenta es de la sala.
export function updateExpenseAccount(room, id, { name, closed, personIds }) {
  db.transaction(() => {
    db.prepare('UPDATE expense_account SET name = COALESCE(?, name), closed = COALESCE(?, closed) WHERE id = ? AND room = ?')
      .run(name ?? null, closed == null ? null : Number(closed), id, room)
    if (personIds) {
      db.prepare('DELETE FROM expense_account_person WHERE account_id = ?').run(id)
      addAccountPeople(id, personIds)
    }
  })()
  return getExpenseAccount(room, id)
}

// Ids de quienes pagan o participan en algún gasto de la cuenta.
export function peopleWithExpenses(accountId) {
  return db.prepare(`
    SELECT paid_by AS id FROM expense WHERE account_id = ?
    UNION SELECT s.person_id FROM expense_share s JOIN expense e ON e.id = s.expense_id WHERE e.account_id = ?
  `).all(accountId, accountId).map(r => r.id)
}

// Devuelve lo borrado (para deshacer) o null. Los gastos caen en cascada.
export function deleteExpenseAccount(room, id) {
  const row = db.prepare('SELECT * FROM expense_account WHERE id = ? AND room = ?').get(id, room)
  if (!row) return null
  const deleted = {
    row,
    personIds: personIdsOf(id),
    expenses: getExpenses(room).filter(e => e.account_id === id),
    recurrences: getRecurrences(room).filter(r => r.account_id === id),
  }
  db.prepare('DELETE FROM expense_account WHERE id = ?').run(id)
  return deleted
}

export function restoreExpenseAccount({ row, personIds, expenses, recurrences }) {
  db.transaction(() => {
    // Si mientras tanto nació otra "General", la restaurada deja de serlo.
    const taken = db.prepare('SELECT 1 FROM expense_account WHERE room = ? AND is_default = 1').get(row.room)
    db.prepare(`
      INSERT OR IGNORE INTO expense_account (id, room, name, closed, is_default, created_at)
      VALUES (@id, @room, @name, @closed, @is_default, @created_at)
    `).run({ ...row, is_default: taken ? 0 : row.is_default })
    addAccountPeople(row.id, personIds)
  })()
  return {
    account: getExpenseAccount(row.room, row.id),
    expenses: expenses.map(restoreExpense).filter(Boolean),
    recurrences: recurrences.map(restoreRecurrence),
  }
}
