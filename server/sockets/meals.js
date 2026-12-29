import { MEAL_SLOTS, setMeal, deleteMeal, hasMeal, setMealSlots } from '../db/index.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, isDay } from './validate.js'
import { withinQuota } from './quota.js'

export function registerMealHandlers(io, socket) {
  // Texto vacío = borrar el hueco.
  safeAuthedOn(socket, 'set-meal', 'meal-error', { message: 'No se pudo guardar el menú' }, ({ room, date, slot, text, editor_name, editor_color }) => {
    if (!isDay(date) || !MEAL_SLOTS.includes(slot) || typeof text !== 'string') return
    const safeText = text.trim()
    if (safeText.length > MAX.mealText) return
    if (!safeText) {
      if (deleteMeal(room, date, slot)) broadcast(io, room, 'meal-deleted', { date, slot })
      return
    }
    if (!hasMeal(room, date, slot) && !withinQuota(socket, 'meal-error', 'meal', room)) return
    broadcast(io, room, 'meal-updated', setMeal(room, date, slot, safeText, { name: editor_name, color: editor_color }))
  })

  safeAuthedOn(socket, 'update-meal-slots', 'meal-error', { message: 'No se pudieron cambiar las comidas del día' }, ({ room, slots }) => {
    if (!Array.isArray(slots) || slots.length === 0 || slots.length > MEAL_SLOTS.length) return
    if (!slots.every(slot => MEAL_SLOTS.includes(slot))) return
    broadcast(io, room, 'meal-slots-updated', { slots: setMealSlots(room, slots) })
  })
}
