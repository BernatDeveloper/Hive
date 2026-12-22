import { describe, expect, it } from 'vitest'
import type { Expense } from '../../types'
import { lockedPeople, memberNames, roomCandidates, summarizeAccount } from './accounts'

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
