import { describe, it, expect } from 'vitest'
import { dueLabel, isCommittableDay } from './dueDate'

describe('dueLabel', () => {
  const today = '2026-12-23'

  it('hoy y mañana', () => {
    expect(dueLabel('2026-12-23', today, false)).toEqual({ text: 'Hoy', overdue: false })
    expect(dueLabel('2026-12-24', today, false)).toEqual({ text: 'Mañana', overdue: false })
  })

  it('un día pasado sin marcar está vencido', () => {
    expect(dueLabel('2026-12-22', today, false)).toEqual({ text: '22 dic', overdue: true })
  })

  it('un ítem completado nunca está vencido', () => {
    expect(dueLabel('2026-12-22', today, true)).toEqual({ text: '22 dic', overdue: false })
  })

  it('en otro año lleva el año', () => {
    expect(dueLabel('2027-01-12', today, false)).toEqual({ text: '12 ene 2027', overdue: false })
    expect(dueLabel('2025-12-23', today, false)).toEqual({ text: '23 dic 2025', overdue: true })
  })

  it('mañana cruza de año', () => {
    expect(dueLabel('2027-01-01', '2026-12-31', false).text).toBe('Mañana')
  })
})

describe('isCommittableDay', () => {
  it('ignora campos vacíos y años a medio teclear', () => {
    expect(isCommittableDay('')).toBe(false)
    expect(isCommittableDay('0002-01-12')).toBe(false)
    expect(isCommittableDay('0202-01-12')).toBe(false)
    expect(isCommittableDay('2027-01-12')).toBe(true)
  })
})
