import {
  getExpensePeople, createExpensePerson, updateExpensePerson, deleteExpensePerson,
  getExpense, createExpense, updateExpense, deleteExpense,
  getExpenseAccount, createExpenseAccount, updateExpenseAccount, deleteExpenseAccount,
  isDefaultAccount, useDefaultAccount, peopleWithExpenses,
  createRecurrence, getRecurrence, updateRecurrence, deleteRecurrence, hasExpenseOn, getRoom, getRoomMembers,
} from '../db/index.js'
import { stash, pendingEntries } from '../services/undo.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, str, isObject } from './validate.js'
import { withinQuota } from './quota.js'
import { todayIn } from '../lib/time.js'
import { runRecurrence, nextOccurrence } from '../services/recurringExpenses.js'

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

// Una etiqueta libre por gasto, en minúsculas y sin `#`. Vacía = sin etiqueta.
// `undefined` = el cliente no la conoce: se conserva la que hubiera.
function parseTag(value, current) {
  if (value === undefined) return { tag: current?.tag ?? null }
  if (value !== null && typeof value !== 'string') return { error: 'La etiqueta no es válida' }
  const tag = (value ?? '').trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es')
  return tag.length > MAX.expenseTag ? { error: 'La etiqueta es demasiado larga' } : { tag: tag || null }
}

// Valida un gasto entrante contra las personas de su cuenta y devuelve los campos
// a guardar, o `{ error }`. Con `equal` llegan `participants` y las partes las
// calcula el servidor; con `exact` llegan las `shares`.
// `current` (al editar) permite conservar a quien se archivó después.
// Sin `account_id` (cliente anterior a las cuentas) un alta va a "General";
// `account: null` indica que hay que asignarla.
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

  const tagged = parseTag(input.tag, current)
  if (tagged.error) return tagged

  const legacy = input.account_id == null
  const accountId = current ? current.account_id : input.account_id
  let account = null
  if (current || !legacy) {
    account = str(accountId, MAX.id) ? getExpenseAccount(room, accountId) : null
    if (!account) return { error: 'La cuenta no existe' }
    if (!current && account.closed && kind === 'expense') return { error: 'La cuenta está cerrada' }
  }
  // En "General", un cliente antiguo puede usar a cualquiera de la sala.
  const anyone = legacy && (!account || isDefaultAccount(room, account.id))
  const members = new Set(account?.person_ids)

  // Un pago salda una deuda: también vale para quien se archivó debiendo.
  const allowed = new Set(getExpensePeople(room)
    .filter(p => (anyone || members.has(p.id)) && (kind === 'payment' || !p.archived))
    .map(p => p.id))
  if (current) for (const id of [current.paid_by, ...current.shares.map(s => s.person_id)]) allowed.add(id)
  if (!allowed.has(paid_by)) return { error: 'Quien paga no está en la cuenta' }

  const list = split_mode === 'equal' ? input.participants : input.shares
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX.expenseShares) return { error: 'Elige entre quién se reparte' }
  const ids = split_mode === 'equal' ? list : list.map(s => s?.person_id)
  if (new Set(ids).size !== ids.length || !ids.every(id => allowed.has(id))) {
    return { error: 'Hay personas repetidas o que no están en la cuenta' }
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

  return {
    account,
    anyone,
    involved: [paid_by, ...shares.map(s => s.person_id)],
    fields: { kind, description, amount_cents, paid_by, date, split_mode, shares, tag: tagged.tag },
  }
}

// Un gasto de un cliente antiguo puede traer a alguien que aún no está en
// "General" (o no existir la cuenta): se añade y se difunde.
function joinDefaultAccount(io, room, parsed) {
  if (!parsed.anyone) return parsed.account
  const { account, created, changed } = useDefaultAccount(room, parsed.involved)
  if (created) broadcast(io, room, 'expense-account-created', account)
  else if (changed) broadcast(io, room, 'expense-account-updated', account)
  return account
}

const isFrequency = v => v === 'monthly' || v === 'yearly'

// Solo se repite un gasto, y sin generar de golpe años de atrasos.
function parseRepeat(room, repeat, fields) {
  if (repeat == null) return {}
  if (!isFrequency(repeat) || fields.kind !== 'expense') return { error: 'No se puede repetir' }
  const today = todayIn(getRoom(room).timezone)
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
  return fields.date < yearAgo ? { error: 'Para repetirlo, la fecha no puede tener más de un año' } : { frequency: repeat }
}

// Cambios sobre un gasto repetido. Solo pausar no exige nada; editar o reanudar
// vuelve a validar la plantilla contra la cuenta y las personas de ahora.
function parseRecurrenceChange(room, current, input) {
  if (input.paused === true && Object.keys(input).every(k => ['id', 'updated_at', 'paused'].includes(k))) {
    return { changes: { paused: true } }
  }
  const today = todayIn(getRoom(room).timezone)
  const frequency = input.frequency ?? current.frequency
  if (!isFrequency(frequency)) return { error: 'No se puede repetir' }
  const paused = typeof input.paused === 'boolean' ? input.paused : current.paused

  const splitMode = input.split_mode ?? current.split_mode
  const parsed = parseExpense(room, {
    kind: 'expense',
    account_id: current.account_id,
    description: input.description ?? current.description,
    amount_cents: input.amount_cents ?? current.amount_cents,
    paid_by: input.paid_by ?? current.paid_by,
    date: input.next_date ?? current.next_date,
    split_mode: splitMode,
    participants: input.participants ?? current.shares.map(s => s.person_id),
    shares: input.shares ?? current.shares,
    tag: input.tag === undefined ? current.tag : input.tag,
  })
  if (parsed.error) return parsed
  const { date, ...template } = parsed.fields
  delete template.kind
  const changes = { ...template, frequency, paused }

  if (date !== current.next_date) {
    if (date < today) return { error: 'La próxima fecha no puede ser pasada' }
    if (hasExpenseOn(current.id, date)) return { error: 'El gasto de ese día ya está apuntado' }
    changes.next_date = date
    changes.start_date = date
  } else if (current.paused && !paused) {
    // Al reanudar no se crea lo que tocaba mientras estaba en pausa.
    let next = current.next_date
    while (next < today) next = nextOccurrence(current.start_date, next, frequency)
    changes.next_date = next
  }
  return { changes }
}

// Participantes de una cuenta: personas de la sala, sin repetir. Las archivadas
// solo pueden quedarse si ya estaban.
function parseMembers(room, value, current) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX.expenseShares) return { error: 'Elige quién participa' }
  const had = new Set(current?.person_ids)
  const allowed = new Set(getExpensePeople(room).filter(p => !p.archived || had.has(p.id)).map(p => p.id))
  if (new Set(value).size !== value.length || !value.every(id => allowed.has(id))) {
    return { error: 'Hay personas repetidas o que no están en la sala' }
  }
  return { personIds: value }
}

function parseAccountName(value) {
  const name = typeof value === 'string' ? value.trim() : ''
  return name && name.length <= MAX.expenseAccountName ? { name } : { error: 'El nombre no es válido' }
}

// Nombre recortado y sin repetir en la sala (sin distinguir mayúsculas).
function parseName(room, value, ownId) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > MAX.expensePersonName) return { error: 'El nombre no es válido' }
  const fold = s => s.toLocaleLowerCase('es')
  const taken = getExpensePeople(room).some(p => p.id !== ownId && fold(p.name) === fold(name))
  return taken ? { error: 'Ya hay una persona con ese nombre' } : { name }
}

const DELETE_BLOCKED = {
  expenses: 'Tiene gastos o pagos apuntados: puedes archivarla',
  recurrence: 'Está en un gasto que se repite: puedes archivarla',
  'sole-member': 'Es la única participante de una cuenta: añade antes a otra persona',
  member: 'Está en la sala: puedes archivarla',
  undo: 'Se acaba de borrar algo suyo que aún se puede deshacer. Prueba en unos segundos',
}

// Deshacer un borrado reciente necesita que sus personas sigan existiendo.
function awaitingUndo(room, personId) {
  const has = ({ paid_by, shares }) => paid_by === personId || shares.some(s => s.person_id === personId)
  return pendingEntries(room).some(entry => {
    if (entry.kind === 'expense') return has(entry.expense)
    if (entry.kind === 'expense-recurrence') return has(entry.recurrence)
    if (entry.kind !== 'expense-account') return false
    const { personIds, expenses, recurrences } = entry.deleted
    return personIds.includes(personId) || expenses.some(has) || recurrences.some(has)
  })
}

// La app no tiene cuentas: a quien está en la sala solo se le reconoce por el
// nombre. "Invitado" no identifica a nadie.
function isRoomMember(room, personId) {
  const key = name => name.trim().toLocaleLowerCase('es')
  const person = getExpensePeople(room).find(p => p.id === personId)
  if (!person || key(person.name) === 'invitado') return false
  return getRoomMembers(room).some(m => key(m.name) === key(person.name))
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

  safeAuthedOn(socket, 'delete-expense-person', 'expense-error', { message: 'No se pudo eliminar la persona' }, ({ room, id }, ack) => {
    if (!str(id, MAX.id)) return
    if (awaitingUndo(room, id)) return reject(socket, ack, DELETE_BLOCKED.undo)
    if (isRoomMember(room, id)) return reject(socket, ack, DELETE_BLOCKED.member)
    const result = deleteExpensePerson(room, id)
    if (!result) return ack?.({ status: 'not-found' })
    if (result.blocked) return reject(socket, ack, DELETE_BLOCKED[result.blocked])
    broadcast(io, room, 'expense-person-deleted', id)
    for (const accountId of result.accountIds) broadcast(io, room, 'expense-account-updated', getExpenseAccount(room, accountId))
    ack?.({ status: 'ok' })
  })

  safeAuthedOn(socket, 'create-expense', 'expense-error', { message: 'No se pudo guardar el gasto' }, ({ room, expense, editor_name, editor_color }, ack) => {
    const parsed = parseExpense(room, expense)
    if (parsed.error) return reject(socket, ack, parsed.error)
    const repeat = parseRepeat(room, expense.repeat, parsed.fields)
    if (repeat.error) return reject(socket, ack, repeat.error)
    if (!withinQuota(socket, 'expense-error', 'expense', room)) return ack?.({ status: 'invalid' })
    if (repeat.frequency && !withinQuota(socket, 'expense-error', 'expense_recurrence', room)) return ack?.({ status: 'invalid' })
    const { id: account_id } = joinDefaultAccount(io, room, parsed)
    const fields = { ...parsed.fields, account_id }
    let recurrence = null
    if (repeat.frequency) {
      recurrence = createRecurrence(room, {
        ...fields, frequency: repeat.frequency, start_date: fields.date,
        next_date: nextOccurrence(fields.date, fields.date, repeat.frequency),
      })
    }
    const created = createExpense(room, fields, editor_name, editor_color, { recurrenceId: recurrence?.id })
    broadcast(io, room, 'expense-created', created)
    if (recurrence) {
      broadcast(io, room, 'expense-recurrence-created', recurrence)
      runRecurrence(io, recurrence.id) // con fecha atrasada ya puede tocar alguno
    }
    ack?.({ status: 'ok', expense: created })
  })

  safeAuthedOn(socket, 'update-expense-recurrence', 'expense-error', { message: 'No se pudo actualizar la repetición' }, ({ room, recurrence }, ack) => {
    if (!isObject(recurrence) || !str(recurrence.id, MAX.id)) return ack?.({ status: 'invalid' })
    const current = getRecurrence(room, recurrence.id)
    if (!current) return ack?.({ status: 'not-found' })
    if (recurrence.updated_at != null && recurrence.updated_at !== current.updated_at) {
      return ack?.({ status: 'conflict', recurrence: current })
    }
    const parsed = parseRecurrenceChange(room, current, recurrence)
    if (parsed.error) return reject(socket, ack, parsed.error)
    const updated = updateRecurrence(current, parsed.changes)
    broadcast(io, room, 'expense-recurrence-updated', updated)
    runRecurrence(io, updated.id)
    ack?.({ status: 'ok', recurrence: getRecurrence(room, updated.id) })
  })

  // Deja de repetirse; lo ya creado se queda.
  safeAuthedOn(socket, 'delete-expense-recurrence', 'expense-error', { message: 'No se pudo eliminar la repetición' }, ({ room, id }, ack) => {
    if (!str(id, MAX.id)) return
    const recurrence = deleteRecurrence(room, id)
    if (!recurrence) return
    broadcast(io, room, 'expense-recurrence-deleted', id)
    ack?.({ undoToken: stash(room, { kind: 'expense-recurrence', recurrence }), label: `Repetición de «${recurrence.description}»` })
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
    joinDefaultAccount(io, room, parsed)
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

  safeAuthedOn(socket, 'create-expense-account', 'expense-error', { message: 'No se pudo crear la cuenta' }, ({ room, name, person_ids }, ack) => {
    const named = parseAccountName(name)
    if (named.error) return reject(socket, ack, named.error)
    const members = parseMembers(room, person_ids)
    if (members.error) return reject(socket, ack, members.error)
    if (!withinQuota(socket, 'expense-error', 'expense_account', room)) return ack?.({ status: 'invalid' })
    const account = createExpenseAccount(room, named.name, members.personIds)
    broadcast(io, room, 'expense-account-created', account)
    ack?.({ status: 'ok', account })
  })

  // Renombrar, cerrar/reabrir o cambiar participantes: solo lo que venga.
  safeAuthedOn(socket, 'update-expense-account', 'expense-error', { message: 'No se pudo actualizar la cuenta' }, ({ room, id, name, closed, person_ids }, ack) => {
    if (!str(id, MAX.id)) return
    const current = getExpenseAccount(room, id)
    if (!current) return ack?.({ status: 'not-found' })
    const changes = {}
    if (name !== undefined) {
      const named = parseAccountName(name)
      if (named.error) return reject(socket, ack, named.error)
      changes.name = named.name
    }
    if (typeof closed === 'boolean') changes.closed = closed
    if (person_ids !== undefined) {
      const members = parseMembers(room, person_ids, current)
      if (members.error) return reject(socket, ack, members.error)
      if (!peopleWithExpenses(id).every(p => members.personIds.includes(p))) {
        return reject(socket, ack, 'No se puede quitar a quien tiene gastos en la cuenta')
      }
      changes.personIds = members.personIds
    }
    const account = updateExpenseAccount(room, id, changes)
    broadcast(io, room, 'expense-account-updated', account)
    ack?.({ status: 'ok', account })
  })

  // Borra la cuenta y sus gastos; el cliente quita los gastos de ese id.
  safeAuthedOn(socket, 'delete-expense-account', 'expense-error', { message: 'No se pudo eliminar la cuenta' }, ({ room, id }, ack) => {
    if (!str(id, MAX.id)) return
    const deleted = deleteExpenseAccount(room, id)
    if (!deleted) return
    broadcast(io, room, 'expense-account-deleted', id)
    ack?.({ undoToken: stash(room, { kind: 'expense-account', deleted }), label: `Cuenta «${deleted.row.name}»` })
  })
}
