import type { Expense } from '../../types'

// Resumen por mes o año. Funciones puras; los pagos para saldar no cuentan.

// Un periodo es un prefijo de la fecha: "2026" o "2026-03".
export type Period = string

type Item = Pick<Expense, 'kind' | 'date' | 'amount_cents' | 'paid_by' | 'shares'>

export interface PersonTotals {
  paid: number    // lo que ha puesto
  share: number   // lo que le toca
}

export function shiftPeriod(period: Period, delta: number): Period {
  const [year, month] = period.split('-').map(Number)
  if (month === undefined) return String(year + delta)
  const index = year * 12 + month - 1 + delta
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
}

const spent = (expenses: Item[], period: Period) =>
  expenses.filter(e => e.kind === 'expense' && e.date.startsWith(period))

export const periodTotal = (expenses: Item[], period: Period): number =>
  spent(expenses, period).reduce((sum, e) => sum + e.amount_cents, 0)

export function totalsByPerson(expenses: Item[], period: Period): Map<string, PersonTotals> {
  const totals = new Map<string, PersonTotals>()
  const of = (id: string) => {
    const current = totals.get(id) ?? { paid: 0, share: 0 }
    totals.set(id, current)
    return current
  }
  for (const e of spent(expenses, period)) {
    of(e.paid_by).paid += e.amount_cents
    for (const s of e.shares) of(s.person_id).share += s.share_cents
  }
  return totals
}

export const monthsOf = (year: string): Period[] =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
