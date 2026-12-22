import { useEffect, useState } from 'react'
import { socket, emitWriteAck } from '../../socket'
import type { Expense, ExpenseAccount, ExpensePerson, UndoOffer } from '../../types'
import { getIdentity, randomIdentityColor } from '../identity/identity'

export interface ExpenseData {
  expenses: Expense[]
  people: ExpensePerson[]
  accounts?: ExpenseAccount[]   // sin él, el servidor aún no tiene cuentas
}

// Lo que manda el formulario. Con `equal` van `participants` (las partes las
// calcula el servidor); con `exact`, las `shares`.
export interface ExpenseInput {
  kind?: Expense['kind']   // sin él es un gasto
  description: string
  amount_cents: number
  paid_by: string
  date: string
  split_mode: 'equal' | 'exact'
  participants?: string[]
  shares?: Expense['shares']
  account_id?: string
  tag?: string             // '' = sin etiqueta; ausente = no tocarla
}

export interface AccountChanges {
  name?: string
  closed?: boolean
  person_ids?: string[]
}

export interface SaveResult {
  status: 'ok' | 'conflict' | 'not-found' | 'invalid' | 'timeout'
  message?: string
  expense?: Expense
  person?: ExpensePerson
  account?: ExpenseAccount
}

// Más recientes primero (mismo orden que el servidor).
const byDate = (a: Expense, b: Expense) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)

// Estado del módulo de gastos. Refresca ambas colecciones desde
// `access-granted` (reconexión). Un servidor anterior al módulo no las manda.
export function useExpenses(room: string, initial: ExpenseData) {
  const [expenses, setExpenses] = useState<Expense[]>(initial.expenses)
  const [people, setPeople] = useState<ExpensePerson[]>(initial.people)
  // null = servidor sin cuentas: el módulo funciona como una sola lista.
  const [accounts, setAccounts] = useState<ExpenseAccount[] | null>(initial.accounts ?? null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Dedupe en las altas: `undo-delete` re-emite *-created para restaurar.
    function onCreated(e: Expense) { setExpenses(prev => prev.some(x => x.id === e.id) ? prev : [...prev, e].sort(byDate)) }
    function onUpdated(e: Expense) { setExpenses(prev => prev.map(x => x.id === e.id ? e : x).sort(byDate)) }
    function onDeleted(id: string) { setExpenses(prev => prev.filter(x => x.id !== id)) }
    function onPersonCreated(p: ExpensePerson) { setPeople(prev => prev.some(x => x.id === p.id) ? prev : [...prev, p]) }
    function onPersonUpdated(p: ExpensePerson) { setPeople(prev => prev.map(x => x.id === p.id ? p : x)) }
    function onAccountCreated(a: ExpenseAccount) { setAccounts(prev => !prev || prev.some(x => x.id === a.id) ? prev : [...prev, a]) }
    function onAccountUpdated(a: ExpenseAccount) { setAccounts(prev => prev && prev.map(x => x.id === a.id ? a : x)) }
    // Los gastos de una cuenta borrada se van con ella.
    function onAccountDeleted(id: string) {
      setAccounts(prev => prev && prev.filter(x => x.id !== id))
      setExpenses(prev => prev.filter(e => e.account_id !== id))
    }
    function onError(payload: { message?: string }) { setError(payload?.message ?? 'No se pudo guardar') }
    function onGranted(payload: { expenses?: Expense[]; expensePeople?: ExpensePerson[]; expenseAccounts?: ExpenseAccount[] }) {
      setExpenses(payload.expenses ?? [])
      setPeople(payload.expensePeople ?? [])
      setAccounts(payload.expenseAccounts ?? null)
    }

    socket.on('expense-created', onCreated)
    socket.on('expense-updated', onUpdated)
    socket.on('expense-deleted', onDeleted)
    socket.on('expense-person-created', onPersonCreated)
    socket.on('expense-person-updated', onPersonUpdated)
    socket.on('expense-account-created', onAccountCreated)
    socket.on('expense-account-updated', onAccountUpdated)
    socket.on('expense-account-deleted', onAccountDeleted)
    socket.on('expense-error', onError)
    socket.on('access-granted', onGranted)
    return () => {
      socket.off('expense-created', onCreated)
      socket.off('expense-updated', onUpdated)
      socket.off('expense-deleted', onDeleted)
      socket.off('expense-person-created', onPersonCreated)
      socket.off('expense-person-updated', onPersonUpdated)
      socket.off('expense-account-created', onAccountCreated)
      socket.off('expense-account-updated', onAccountUpdated)
      socket.off('expense-account-deleted', onAccountDeleted)
      socket.off('expense-error', onError)
      socket.off('access-granted', onGranted)
    }
  }, [])

  const who = () => {
    const identity = getIdentity(room)
    return { editor_name: identity.name, editor_color: identity.color }
  }

  return {
    expenses,
    people,
    accounts,
    error,
    clearError: () => setError(null),
    // Sin conexión se encola y resuelve `timeout`: se envía una vez al volver.
    createExpense: (expense: ExpenseInput): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('create-expense', { room, expense, ...who() }, { status: 'timeout' }),
    // `updatedAt` = versión sobre la que se editó (concurrencia optimista).
    updateExpense: (id: string, updatedAt: string, expense: ExpenseInput): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('update-expense', { room, expense: { ...expense, id, updated_at: updatedAt }, ...who() }, { status: 'timeout' }),
    deleteExpense: (id: string): Promise<UndoOffer> => emitWriteAck<UndoOffer>('delete-expense', { room, id }, {}),
    addPerson: (name: string): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('create-expense-person', { room, name, color: randomIdentityColor() }, { status: 'timeout' }),
    updatePerson: (id: string, changes: { name?: string; archived?: boolean }): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('update-expense-person', { room, id, ...changes }, { status: 'timeout' }),
    createAccount: (name: string, personIds: string[]): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('create-expense-account', { room, name, person_ids: personIds }, { status: 'timeout' }),
    updateAccount: (id: string, changes: AccountChanges): Promise<SaveResult> =>
      emitWriteAck<SaveResult>('update-expense-account', { room, id, ...changes }, { status: 'timeout' }),
    deleteAccount: (id: string): Promise<UndoOffer> => emitWriteAck<UndoOffer>('delete-expense-account', { room, id }, {}),
  }
}
