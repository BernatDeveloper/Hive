import { describe, expect, it } from 'vitest'
import { menuSummary, suggestDishes, weekdayOf } from './menus'
import type { MenuMeal } from '../../types'

const meal = (text: string, updated_at: string): MenuMeal =>
  ({ menu_id: 'm', weekday: 0, slot: 'lunch', text, updated_at, last_editor_name: null, last_editor_color: null })

describe('menus', () => {
  it('counts the week from Monday', () => {
    expect(weekdayOf(new Date(2026, 11, 28))).toBe(0)
    expect(weekdayOf(new Date(2027, 0, 3))).toBe(6)
  })

  it('summarizes meals and days', () => {
    expect(menuSummary({ slots: ['lunch'], days: [0] })).toBe('Solo comida · 1 día')
    expect(menuSummary({ slots: ['lunch', 'dinner'], days: [0, 1] })).toBe('Comida y cena · 2 días')
    expect(menuSummary({ slots: ['lunch', 'snack_pm', 'dinner'], days: [0, 1] })).toBe('Comida, merienda y cena · 2 días')
  })

  it('suggests used dishes, most repeated first, ignoring accents', () => {
    const meals = [meal('Puré', '1'), meal('Arroz', '2'), meal('arroz', '3'), meal('Pasta', '4')]
    expect(suggestDishes(meals, '')).toEqual(['arroz', 'Pasta', 'Puré'])
    expect(suggestDishes(meals, 'pure')).toEqual([])
    expect(suggestDishes(meals, 'pur')).toEqual(['Puré'])
  })
})
