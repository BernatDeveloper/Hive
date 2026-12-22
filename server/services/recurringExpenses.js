import {
  activeRecurrences, getRecurrence, setNextDate, pauseRecurrence,
  createExpense, getExpenseAccount, getExpensePeople, hasRoomFor,
} from '../db/index.js'
import { db } from '../db/connection.js'
import { todayIn } from '../lib/time.js'
import { broadcast } from '../sockets/helpers.js'
import { logger } from '../lib/logger.js'

// Crea los gastos repetidos cuando llega su día (en la zona de la sala), nunca
// por adelantado. Avanzar `next_date` va en la misma transacción que el alta:
// repetir la pasada no duplica y un gasto borrado no vuelve.

const MAX_PER_PASS = 60

// Siguiente fecha tras `date`, conservando el día de `start` (31 → último día
// en los meses cortos, y de vuelta al 31 en los largos).
export function nextOccurrence(start, date, frequency) {
  let [year, month] = date.split('-').map(Number)
  if (frequency === 'yearly') year += 1
  else if (month === 12) { year += 1; month = 1 }
  else month += 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const day = Math.min(Number(start.slice(8)), lastDay)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// Cuenta cerrada, o alguien archivado o fuera de la cuenta.
function isBlocked(recurrence) {
  const account = getExpenseAccount(recurrence.room, recurrence.account_id)
  if (!account || account.closed) return true
  const members = new Set(account.person_ids)
  const active = new Set(getExpensePeople(recurrence.room).filter(p => !p.archived && members.has(p.id)).map(p => p.id))
  return ![recurrence.paid_by, ...recurrence.shares.map(s => s.person_id)].every(id => active.has(id))
}

function generate(io, recurrence, today) {
  const { id, room, account_id, description, amount_cents, paid_by, split_mode, shares, tag, frequency, start_date } = recurrence
  if (recurrence.next_date > today) return
  if (isBlocked(recurrence)) {
    broadcast(io, room, 'expense-recurrence-updated', pauseRecurrence(room, id))
    return
  }
  let date = recurrence.next_date
  let created = 0
  while (date <= today && created < MAX_PER_PASS && hasRoomFor('expense', room)) {
    const next = nextOccurrence(start_date, date, frequency)
    const expense = db.transaction(() => {
      setNextDate(id, next)
      return createExpense(room, { kind: 'expense', description, amount_cents, paid_by, date, split_mode, shares, tag, account_id },
        null, null, { recurrenceId: id, updatedAt: recurrence.updated_at })
    })()
    broadcast(io, room, 'expense-created', expense)
    date = next
    created += 1
  }
  if (created) broadcast(io, room, 'expense-recurrence-updated', getRecurrence(room, id))
}

export function runRecurrence(io, id, now = new Date()) {
  const found = activeRecurrences().find(r => r.id === id)
  if (!found) return
  const { timezone, ...recurrence } = found
  generate(io, recurrence, todayIn(timezone, now))
}

export function runRecurringExpenses(io, now = new Date()) {
  for (const { timezone, ...recurrence } of activeRecurrences()) {
    try {
      generate(io, recurrence, todayIn(timezone, now))
    } catch (err) {
      logger.error('recurring-expenses', err)
    }
  }
}

export function startRecurringScheduler(io) {
  runRecurringExpenses(io) // primera pasada al arrancar: recupera los atrasados
  setInterval(() => runRecurringExpenses(io), 60 * 60 * 1000)
}
