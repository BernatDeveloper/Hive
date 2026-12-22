import type { Expense, ExpenseAccount, ExpenseRecurrence } from '../../types'
import { computeBalances, suggestTransfers } from './balances'

export interface AccountSummary {
  total: number        // céntimos gastados (los pagos para saldar no cuentan)
  count: number        // gastos y pagos
  settled: boolean     // nadie debe nada a nadie
}

export function summarizeAccount(expenses: Expense[], accountId: string): AccountSummary {
  const own = expenses.filter(e => e.account_id === accountId)
  return {
    total: own.reduce((sum, e) => sum + (e.kind === 'expense' ? e.amount_cents : 0), 0),
    count: own.length,
    settled: suggestTransfers(computeBalances(own)).length === 0,
  }
}

// Quienes pagan o participan en algún gasto de la cuenta: no se pueden quitar.
export function lockedPeople(expenses: Expense[], account: ExpenseAccount): Set<string> {
  return new Set(expenses
    .filter(e => e.account_id === account.id)
    .flatMap(e => [e.paid_by, ...e.shares.map(s => s.person_id)]))
}

// Por qué una persona no se puede eliminar (null = sí se puede). El servidor lo
// comprueba igualmente.
export function deleteBlocker(
  person: { id: string; name: string }, members: { name: string }[],
  expenses: Expense[], recurrences: ExpenseRecurrence[], accounts: ExpenseAccount[],
): string | null {
  const personId = person.id
  const key = nameKey(person.name)
  if (key !== 'invitado' && members.some(m => nameKey(m.name) === key)) return 'Está en la sala'
  const uses = ({ paid_by, shares }: Pick<Expense, 'paid_by' | 'shares'>) =>
    paid_by === personId || shares.some(s => s.person_id === personId)
  if (expenses.some(uses)) return 'Con gastos'
  if (recurrences.some(uses)) return 'Gasto repetido'
  if (accounts.some(a => a.person_ids.length === 1 && a.person_ids[0] === personId)) return 'Única en una cuenta'
  return null
}

export const nameKey = (name: string) => name.trim().toLocaleLowerCase('es')

// Miembros de la sala que aún no son personas de gastos. La sala guarda
// dispositivos: los nombres repetidos se juntan e "Invitado" no identifica a nadie.
export function roomCandidates(members: { name: string }[], people: { name: string }[]): string[] {
  const seen = new Set(['', 'invitado', ...people.map(p => nameKey(p.name))])
  const names: string[] = []
  for (const { name } of members) {
    const key = nameKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    names.push(name.trim())
  }
  return names
}

// "Ana, Luis y 2 más"
export function memberNames(names: string[], shown = 3): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length > shown) return `${names.slice(0, shown - 1).join(', ')} y ${names.length - shown + 1} más`
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}
