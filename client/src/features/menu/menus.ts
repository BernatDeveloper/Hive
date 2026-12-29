import type { Menu, MenuMeal, MealSlot } from '../../types'

export const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Desayuno',
  snack_am: 'Almuerzo',
  lunch: 'Comida',
  snack_pm: 'Merienda',
  dinner: 'Cena',
}
export const ALL_SLOTS = Object.keys(SLOT_LABELS) as MealSlot[]

// 0 = lunes.
export const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
export const DAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export const weekdayOf = (date: Date) => (date.getDay() + 6) % 7

// "Comida y cena · 7 días"
export function menuSummary(menu: Pick<Menu, 'slots' | 'days'>): string {
  const names = menu.slots.map((slot, i) => (i === 0 ? SLOT_LABELS[slot] : SLOT_LABELS[slot].toLowerCase()))
  const meals = names.length === 1 ? `Solo ${names[0].toLowerCase()}` : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`
  return `${meals} · ${menu.days.length} ${menu.days.length === 1 ? 'día' : 'días'}`
}

export function dishOf(meals: MenuMeal[], menuId: string, weekday: number, slot: MealSlot): MenuMeal | undefined {
  return meals.find(m => m.menu_id === menuId && m.weekday === weekday && m.slot === slot)
}

// Sin mayúsculas ni acentos, para comparar platos.
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()

// Platos ya usados en cualquier menú que casan con lo escrito: primero los más
// repetidos y, a igualdad, los apuntados más recientemente.
export function suggestDishes(meals: MenuMeal[], typed: string, limit = 5): string[] {
  const query = plain(typed)
  const dishes = new Map<string, { text: string; count: number; last: string }>()
  for (const meal of meals) {
    const key = plain(meal.text)
    const dish = dishes.get(key)
    if (!dish) dishes.set(key, { text: meal.text, count: 1, last: meal.updated_at })
    else {
      dish.count++
      if (meal.updated_at > dish.last) Object.assign(dish, { text: meal.text, last: meal.updated_at })
    }
  }
  return [...dishes]
    .filter(([key]) => key !== query && key.includes(query))
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, limit)
    .map(([, dish]) => dish.text)
}
