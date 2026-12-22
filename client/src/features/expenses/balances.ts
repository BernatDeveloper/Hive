import type { Expense } from '../../types'

// Los saldos no se guardan: salen de los gastos y pagos. Funciones puras.

// Céntimos por persona. Positivo = le deben; negativo = debe. Suman siempre 0
// porque las partes de cada gasto suman su importe. Un pago es un gasto cuya
// única parte es quien cobra, así que no necesita caso aparte.
export function computeBalances(expenses: Pick<Expense, 'paid_by' | 'amount_cents' | 'shares'>[]): Map<string, number> {
  const balances = new Map<string, number>()
  const add = (id: string, cents: number) => balances.set(id, (balances.get(id) ?? 0) + cents)
  for (const e of expenses) {
    add(e.paid_by, e.amount_cents)
    for (const s of e.shares) add(s.person_id, -s.share_cents)
  }
  return balances
}

export interface Transfer { from: string; to: string; cents: number }

// Pagos para quedar a cero: el que más debe paga al que más le deben. Cada pago
// deja al menos a una persona en paz (el último, a dos): como mucho n−1.
export function suggestTransfers(balances: Map<string, number>): Transfer[] {
  const side = (sign: 1 | -1) => [...balances]
    .filter(([, cents]) => cents * sign > 0)
    .map(([id, cents]) => ({ id, cents: cents * sign }))
    .sort((a, b) => b.cents - a.cents || a.id.localeCompare(b.id))
  const debtors = side(-1)
  const creditors = side(1)

  const transfers: Transfer[] = []
  let d = 0, c = 0
  while (d < debtors.length && c < creditors.length) {
    const cents = Math.min(debtors[d].cents, creditors[c].cents)
    transfers.push({ from: debtors[d].id, to: creditors[c].id, cents })
    debtors[d].cents -= cents
    creditors[c].cents -= cents
    if (debtors[d].cents === 0) d++
    if (creditors[c].cents === 0) c++
  }
  return transfers
}
