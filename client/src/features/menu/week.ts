import { addDaysToDateStr } from '../calendar/dateUtils'
import type { Meal } from '../../types'

// Lunes de la semana de `day` (YYYY-MM-DD).
export function weekStart(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const fromMonday = (new Date(y, m - 1, d).getDay() + 6) % 7
  return addDaysToDateStr(day, -fromMonday)
}

export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToDateStr(monday, i))
}

function format(day: string, options: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', options)
}

export const dayLabel = (day: string) => format(day, { weekday: 'long', day: 'numeric' })

export function weekLabel(monday: string): string {
  const sunday = addDaysToDateStr(monday, 6)
  const short = (day: string) => format(day, { day: 'numeric', month: 'short' })
  return `${short(monday)} – ${short(sunday)} ${sunday.slice(0, 4)}`
}

// Sin mayúsculas ni acentos, para comparar platos.
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

// Platos ya usados en la sala que casan con lo escrito: primero los más
// repetidos y, a igualdad, los de fecha más reciente.
export function suggestDishes(meals: Meal[], typed: string, limit = 5): string[] {
  const query = plain(typed)
  const dishes = new Map<string, { text: string; count: number; last: string }>()
  for (const meal of meals) {
    const key = plain(meal.text)
    const dish = dishes.get(key)
    if (!dish) dishes.set(key, { text: meal.text, count: 1, last: meal.date })
    else {
      dish.count++
      if (meal.date > dish.last) Object.assign(dish, { text: meal.text, last: meal.date })
    }
  }
  return [...dishes]
    .filter(([key]) => key !== query && key.includes(query))
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([, dish]) => dish.text)
}
