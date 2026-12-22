import { describe, expect, it } from 'vitest'
import type { Expense } from '../../types'
import { monthsOf, periodTotal, shiftPeriod, totalsByPerson, totalsByTag, usedTags } from './summary'

const expense = (date: string, amount_cents: number, account_id: string, kind: Expense['kind'] = 'expense') => ({
  date, amount_cents, account_id, kind, paid_by: 'ana',
  shares: [{ person_id: 'ana', share_cents: amount_cents / 2 }, { person_id: 'luis', share_cents: amount_cents / 2 }],
}) as Expense

const list = [
  expense('2025-12-31', 400, 'a'),
  expense('2026-01-01', 1000, 'a'),
  expense('2026-01-20', 600, 'b'),
  expense('2026-03-05', 200, 'b'),
  expense('2026-01-25', 800, 'a', 'payment'),
]

describe('resumen', () => {
  it('suma por mes y año sin contar los pagos', () => {
    expect(periodTotal(list, '2026-01')).toBe(1600)
    expect(periodTotal(list, '2026')).toBe(1800)
    expect(periodTotal(list, '2026-02')).toBe(0)
  })

  it('el año es la suma de sus doce meses y el global la de las cuentas', () => {
    expect(monthsOf('2026').reduce((sum, m) => sum + periodTotal(list, m), 0)).toBe(periodTotal(list, '2026'))
    const byAccount = ['a', 'b'].map(id => periodTotal(list.filter(e => e.account_id === id), '2026'))
    expect(byAccount[0] + byAccount[1]).toBe(periodTotal(list, '2026'))
  })

  it('separa lo pagado de lo que le toca a cada persona', () => {
    const totals = totalsByPerson(list, '2026-01')
    expect(totals.get('ana')).toEqual({ paid: 1600, share: 800 })
    expect(totals.get('luis')).toEqual({ paid: 0, share: 800 })
  })

  it('desglosa por etiqueta sumando el total, con lo no etiquetado al final', () => {
    const tagged = list.map((e, i) => ({ ...e, tag: i === 1 ? null : i === 2 ? 'comida' : 'luz' }))
    expect(totalsByTag(tagged, '2026')).toEqual([{ tag: 'comida', cents: 600 }, { tag: 'luz', cents: 200 }, { tag: null, cents: 1000 }])
    expect(usedTags(tagged)).toEqual(['luz', 'comida'])
  })

  it('cambia de periodo cruzando el año', () => {
    expect(shiftPeriod('2026-01', -1)).toBe('2025-12')
    expect(shiftPeriod('2025-12', 1)).toBe('2026-01')
    expect(shiftPeriod('2026', -1)).toBe('2025')
  })
})
