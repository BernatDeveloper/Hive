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

// De más a menos usada, para sugerirlas.
export function usedTags(expenses: { tag?: string | null }[]): string[] {
  const count = new Map<string, number>()
  for (const { tag } of expenses) if (tag) count.set(tag, (count.get(tag) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([tag]) => tag)
}

// Cada gasto tiene como mucho una etiqueta, así que las filas suman el total.
// `null` (sin etiqueta) va al final.
export function totalsByTag(expenses: (Item & { tag?: string | null })[], period: Period): { tag: string | null; cents: number }[] {
  const totals = new Map<string | null, number>()
  for (const e of spent(expenses, period) as (Item & { tag?: string | null })[]) {
    totals.set(e.tag || null, (totals.get(e.tag || null) ?? 0) + e.amount_cents)
  }
  return [...totals].map(([tag, cents]) => ({ tag, cents }))
    .sort((a, b) => Number(a.tag === null) - Number(b.tag === null) || b.cents - a.cents)
}

export const monthsOf = (year: string): Period[] =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
