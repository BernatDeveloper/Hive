import {
  getExpensePeople, createExpensePerson, updateExpensePerson,
  getExpense, createExpense, updateExpense, deleteExpense,
} from '../db/index.js'
import { stash } from '../services/undo.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, str, isObject } from './validate.js'
import { withinQuota } from './quota.js'

// Reparto a partes iguales. Los céntimos sobrantes van, de uno en uno, a las
// primeras personas por id: el resultado no depende del orden en que lleguen.
export function splitEqual(amount, personIds) {
  const ids = [...personIds].sort()
  const base = Math.floor(amount / ids.length)
  const extra = amount - base * ids.length
  return ids.map((person_id, i) => ({ person_id, share_cents: base + (i < extra ? 1 : 0) }))
}

const isCents = v => Number.isSafeInteger(v) && v > 0 && v <= MAX.expenseCents

// "YYYY-MM-DD" de un día que existe (2026-02-30 no vale).
function isDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const date = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v)
}

// Valida un gasto entrante contra las personas de la sala y devuelve los campos
// a guardar, o `{ error }`. Con `equal` llegan `participants` y las partes las
// calcula el servidor; con `exact` llegan las `shares`.
// `current` (al editar) permite conservar a quien se archivó después.
function parseExpense(room, input, current) {
  if (!isObject(input)) return { error: 'Gasto no válido' }
  const { kind = 'expense', amount_cents, paid_by, date, split_mode } = input
  if (kind !== 'expense' && kind !== 'payment') return { error: 'Tipo no válido' }
  if (split_mode !== 'equal' && split_mode !== 'exact') return { error: 'Reparto no válido' }
  if (!isCents(amount_cents)) return { error: 'El importe no es válido' }
  if (!isDay(date)) return { error: 'La fecha no es válida' }

  const description = typeof input.description === 'string' ? input.description.trim() : ''
  if (description.length > MAX.expenseDescription) return { error: 'La descripción es demasiado larga' }
  if (kind === 'expense' && !description) return { error: 'Escribe una descripción' }

  // Un pago salda una deuda: también vale para quien se archivó debiendo.
  const allowed = new Set(getExpensePeople(room).filter(p => kind === 'payment' || !p.archived).map(p => p.id))
  if (current) for (const id of [current.paid_by, ...current.shares.map(s => s.person_id)]) allowed.add(id)
  if (!allowed.has(paid_by)) return { error: 'Quien paga no está en la lista de la sala' }

  const list = split_mode === 'equal' ? input.participants : input.shares
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX.expenseShares) return { error: 'Elige entre quién se reparte' }
  const ids = split_mode === 'equal' ? list : list.map(s => s?.person_id)
  if (new Set(ids).size !== ids.length || !ids.every(id => allowed.has(id))) {
    return { error: 'Hay personas repetidas o que no están en la sala' }
  }

  let shares
  if (split_mode === 'equal') {
    if (amount_cents < ids.length) return { error: 'El importe es demasiado pequeño para repartirlo' }
    shares = splitEqual(amount_cents, ids)
  } else {
    if (!list.every(s => isCents(s.share_cents))) return { error: 'Cada parte debe ser mayor que cero' }
    if (list.reduce((sum, s) => sum + s.share_cents, 0) !== amount_cents) return { error: 'Las partes no suman el importe' }
    shares = list.map(({ person_id, share_cents }) => ({ person_id, share_cents }))
  }

  // Un pago es de una persona a otra.
  if (kind === 'payment' && (split_mode !== 'exact' || shares.length !== 1 || shares[0].person_id === paid_by)) {
    return { error: 'Un pago va de una persona a otra' }
  }

  return { fields: { kind, description, amount_cents, paid_by, date, split_mode, shares } }
}

// Nombre recortado y sin repetir en la sala (sin distinguir mayúsculas).
function parseName(room, value, ownId) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > MAX.expensePersonName) return { error: 'El nombre no es válido' }
  const fold = s => s.toLocaleLowerCase('es')
  const taken = getExpensePeople(room).some(p => p.id !== ownId && fold(p.name) === fold(name))
  return taken ? { error: 'Ya hay una persona con ese nombre' } : { name }
}

// Con ack responde al emisor; sin él (escritura encolada sin conexión) los
// errores llegan por `expense-error` para que no se pierdan en silencio.
function reject(socket, ack, message) {
  if (ack) return ack({ status: 'invalid', message })
  socket.emit('expense-error', { message })
}

export function registerExpenseHandlers(io, socket) {
  safeAuthedOn(socket, 'create-expense-person', 'expense-error', { message: 'No se pudo añadir la persona' }, ({ room, name, color }, ack) => {
    const parsed = parseName(room, name)
    if (parsed.error) return reject(socket, ack, parsed.error)
    if (!withinQuota(socket, 'expense-error', 'expense_person', room)) return ack?.({ status: 'invalid' })
    const person = createExpensePerson(room, parsed.name, color)
    broadcast(io, room, 'expense-person-created', person)
    ack?.({ status: 'ok', person })
  })

  // Renombrar o archivar/recuperar: solo se tocan los campos presentes.
  safeAuthedOn(socket, 'update-expense-person', 'expense-error', { message: 'No se pudo actualizar la persona' }, ({ room, id, name, archived }, ack) => {
    if (!str(id, MAX.id)) return
    const changes = {}
    if (name !== undefined) {
      const parsed = parseName(room, name, id)
      if (parsed.error) return reject(socket, ack, parsed.error)
      changes.name = parsed.name
    }
    if (typeof archived === 'boolean') changes.archived = archived
    const person = updateExpensePerson(room, id, changes)
    if (!person) return ack?.({ status: 'not-found' })
    broadcast(io, room, 'expense-person-updated', person)
    ack?.({ status: 'ok', person })
  })

  safeAuthedOn(socket, 'create-expense', 'expense-error', { message: 'No se pudo guardar el gasto' }, ({ room, expense, editor_name, editor_color }, ack) => {
    const parsed = parseExpense(room, expense)
    if (parsed.error) return reject(socket, ack, parsed.error)
    if (!withinQuota(socket, 'expense-error', 'expense', room)) return ack?.({ status: 'invalid' })
    const created = createExpense(room, parsed.fields, editor_name, editor_color)
    broadcast(io, room, 'expense-created', created)
    ack?.({ status: 'ok', expense: created })
  })

  // `expense.updated_at` = versión base (concurrencia optimista, como las notas).
  safeAuthedOn(socket, 'update-expense', 'expense-error', { message: 'No se pudo actualizar el gasto' }, ({ room, expense, editor_name, editor_color }, ack) => {
    if (!isObject(expense) || !str(expense.id, MAX.id)) return ack?.({ status: 'invalid' })
    const current = getExpense(room, expense.id)
    if (!current) return ack?.({ status: 'not-found' })
    if (expense.updated_at != null && expense.updated_at !== current.updated_at) {
      return ack?.({ status: 'conflict', expense: current })
    }
    const parsed = parseExpense(room, expense, current)
    if (parsed.error) return reject(socket, ack, parsed.error)
    const updated = updateExpense(current, parsed.fields, editor_name, editor_color)
    broadcast(io, room, 'expense-updated', updated)
    ack?.({ status: 'ok', expense: updated })
  })

  safeAuthedOn(socket, 'delete-expense', 'expense-error', { message: 'No se pudo eliminar el gasto' }, ({ room, id }, ack) => {
    if (!str(id, MAX.id)) return
    const expense = deleteExpense(room, id)
    if (!expense) return
    broadcast(io, room, 'expense-deleted', id)
    const label = expense.kind === 'payment' ? 'Pago' : `Gasto «${expense.description}»`
    ack?.({ undoToken: stash(room, { kind: 'expense', expense }), label })
  })
}
