import { describe, expect, it } from 'vitest'
import { suggestDishes, weekDays, weekLabel, weekStart } from './week'
import type { Meal } from '../../types'

const meal = (date: string, text: string): Meal => ({ room: 'r', date, slot: 'lunch', text, updated_at: '', last_editor_name: null, last_editor_color: null })

describe('week', () => {
  it('starts on Monday, also from a Sunday and across years', () => {
    expect(weekStart('2026-12-28')).toBe('2026-12-28') // lunes
    expect(weekStart('2027-01-03')).toBe('2026-12-28') // domingo
    expect(weekDays('2026-12-28').at(-1)).toBe('2027-01-03')
  })

  it('keeps seven distinct days when the clocks change', () => {
    expect(new Set(weekDays('2027-03-22')).size).toBe(7)
    expect(weekDays('2027-10-25').at(-1)).toBe('2027-10-31')
  })

  it('labels the week with the year of its Sunday', () => {
    expect(weekLabel('2026-12-28')).toMatch(/28 dic.*3 ene.*2027/)
  })
})

describe('suggestDishes', () => {
  const meals = [meal('2026-12-01', 'Lentejas'), meal('2026-12-08', 'lentejas'), meal('2026-12-09', 'Arroz al horno'), meal('2026-12-10', 'Salmón')]

  it('merges repeats and puts the most used first, then the most recent', () => {
    expect(suggestDishes(meals, '')).toEqual(['lentejas', 'Salmón', 'Arroz al horno'])
  })

  it('ignores accents and case, and does not suggest what is already typed', () => {
    expect(suggestDishes(meals, 'salmon')).toEqual([])
    expect(suggestDishes(meals, 'MON')).toEqual(['Salmón'])
  })

  it('limits the list', () => {
    expect(suggestDishes(meals, '', 1)).toHaveLength(1)
  })
})
