import { describe, expect, it } from 'vitest'
import type { Expense, ExpenseRecurrence } from '../../types'
import { deleteBlocker, lockedPeople, memberNames, roomCandidates, summarizeAccount } from './accounts'

const expense = (account_id: string, amount_cents: number, paid_by: string, to: string[], kind: Expense['kind'] = 'expense') => ({
  account_id, amount_cents, paid_by, kind,
  shares: to.map(person_id => ({ person_id, share_cents: amount_cents / to.length })),
}) as Expense

describe('cuentas', () => {
  const list = [
    expense('a', 1000, 'ana', ['ana', 'luis']),
    expense('b', 600, 'marta', ['marta', 'pau']),
  ]

  it('cada cuenta suma solo lo suyo', () => {
    expect(summarizeAccount(list, 'a')).toEqual({ total: 1000, count: 1, settled: false })
    expect(summarizeAccount(list, 'b').total).toBe(600)
    expect(summarizeAccount(list, 'c')).toEqual({ total: 0, count: 0, settled: true })
  })

  it('un pago salda sin contar como gasto', () => {
    const paid = [...list, expense('a', 500, 'luis', ['ana'], 'payment')]
    expect(summarizeAccount(paid, 'a')).toEqual({ total: 1000, count: 2, settled: true })
  })

  it('no se puede quitar a quien tiene gastos en la cuenta', () => {
    const account = { id: 'a', room: 'r', name: 'A', closed: false, person_ids: ['ana', 'luis', 'pau'], created_at: '' }
    expect([...lockedPeople(list, account)].sort()).toEqual(['ana', 'luis'])
  })

  it('propone los miembros de la sala sin repetidos, invitados ni personas ya añadidas', () => {
    const members = ['Ana', ' ana ', 'Invitado', 'Luis', 'Marta'].map(name => ({ name }))
    expect(roomCandidates(members, [{ name: 'LUIS' }])).toEqual(['Ana', 'Marta'])
  })

  it('resume los nombres', () => {
    expect(memberNames([])).toBe('')
    expect(memberNames(['Ana'])).toBe('Ana')
    expect(memberNames(['Ana', 'Luis', 'Pau'])).toBe('Ana, Luis y Pau')
    expect(memberNames(['Ana', 'Luis', 'Pau', 'Eva'])).toBe('Ana, Luis y 2 más')
  })
})

describe('eliminar personas', () => {
  const account = (person_ids: string[]) => ({ id: 'a', room: 'r', name: 'A', closed: false, person_ids, created_at: '' })
  const list = [expense('a', 1000, 'ana', ['luis'])]
  const who = (id: string) => ({ id, name: id })

  it('quien paga o tiene parte no se puede', () => {
    expect(deleteBlocker(who('ana'), [], list, [], [])).not.toBeNull()
    expect(deleteBlocker(who('luis'), [], list, [], [])).not.toBeNull()
  })

  it('tampoco en un gasto que se repite o sola en una cuenta', () => {
    const recurrence = { paid_by: 'eva', shares: [] } as unknown as ExpenseRecurrence
    expect(deleteBlocker(who('eva'), [], [], [recurrence], [])).not.toBeNull()
    expect(deleteBlocker(who('pau'), [], [], [], [account(['pau'])])).not.toBeNull()
  })

  it('sin nada colgando sí, aunque esté en una cuenta con más gente', () => {
    expect(deleteBlocker(who('pau'), [], list, [], [account(['ana', 'pau'])])).toBeNull()
  })

  it('quien está en la sala tampoco, salvo "Invitado"', () => {
    expect(deleteBlocker({ id: '1', name: 'Pau' }, [{ name: ' pau ' }], [], [], [])).not.toBeNull()
    expect(deleteBlocker({ id: '2', name: 'Invitado' }, [{ name: 'Invitado' }], [], [], [])).toBeNull()
  })
})
