import { useEffect, useState } from 'react'
import { socket, emitWriteAck } from '../../socket'
import type { Expense, ExpensePerson, UndoOffer } from '../../types'
import { getIdentity, randomIdentityColor } from '../identity/identity'

export interface ExpenseData {
  expenses: Expense[]
  people: ExpensePerson[]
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
}

export interface SaveResult {
  status: 'ok' | 'conflict' | 'not-found' | 'invalid' | 'timeout'
  message?: string
  expense?: Expense
}

// Más recientes primero (mismo orden que el servidor).
const byDate = (a: Expense, b: Expense) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)

// Estado del módulo de gastos. Refresca ambas colecciones desde
// `access-granted` (reconexión). Un servidor anterior al módulo no las manda.
export function useExpenses(room: string, initial: ExpenseData) {
  const [expenses, setExpenses] = useState<Expense[]>(initial.expenses)
  const [people, setPeople] = useState<ExpensePerson[]>(initial.people)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Dedupe en las altas: `undo-delete` re-emite *-created para restaurar.
    function onCreated(e: Expense) { setExpenses(prev => prev.some(x => x.id === e.id) ? prev : [...prev, e].sort(byDate)) }
    function onUpdated(e: Expense) { setExpenses(prev => prev.map(x => x.id === e.id ? e : x).sort(byDate)) }
    function onDeleted(id: string) { setExpenses(prev => prev.filter(x => x.id !== id)) }
    function onPersonCreated(p: ExpensePerson) { setPeople(prev => prev.some(x => x.id === p.id) ? prev : [...prev, p]) }
    function onPersonUpdated(p: ExpensePerson) { setPeople(prev => prev.map(x => x.id === p.id ? p : x)) }
    function onError(payload: { message?: string }) { setError(payload?.message ?? 'No se pudo guardar') }
    function onGranted(payload: { expenses?: Expense[]; expensePeople?: ExpensePerson[] }) {
      setExpenses(payload.expenses ?? [])
      setPeople(payload.expensePeople ?? [])
    }

    socket.on('expense-created', onCreated)
    socket.on('expense-updated', onUpdated)
    socket.on('expense-deleted', onDeleted)
    socket.on('expense-person-created', onPersonCreated)
    socket.on('expense-person-updated', onPersonUpdated)
    socket.on('expense-error', onError)
    socket.on('access-granted', onGranted)
    return () => {
      socket.off('expense-created', onCreated)
      socket.off('expense-updated', onUpdated)
      socket.off('expense-deleted', onDeleted)
      socket.off('expense-person-created', onPersonCreated)
      socket.off('expense-person-updated', onPersonUpdated)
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
  }
}
