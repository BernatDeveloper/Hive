import { MEAL_SLOTS, setMeal, deleteMeal, hasMeal, setMealSlots, planMealCopy, insertMeals } from '../db/index.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, isDay } from './validate.js'
import { withinQuota } from './quota.js'
import { stash } from '../services/undo.js'

const isMonday = day => isDay(day) && new Date(`${day}T00:00:00Z`).getUTCDay() === 1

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

  // Rellena los huecos vacíos de la semana `to` con lo de la semana `from`.
  safeAuthedOn(socket, 'copy-meal-week', 'meal-error', { message: 'No se pudo copiar la semana' }, ({ room, from, to, editor_name, editor_color }, ack) => {
    if (!isMonday(from) || !isMonday(to) || from === to) return ack?.({ ok: false })
    const { sourceCount, rows } = planMealCopy(room, from, to)
    if (rows.length === 0) return ack?.({ ok: true, copied: 0, sourceEmpty: sourceCount === 0 })
    if (!withinQuota(socket, 'meal-error', 'meal', room, rows.length)) return ack?.({ ok: false })
    const meals = insertMeals(room, rows, { name: editor_name, color: editor_color })
    for (const meal of meals) broadcast(io, room, 'meal-updated', meal)
    ack?.({ ok: true, copied: meals.length, undoToken: stash(room, { kind: 'meal-copy', meals }) })
  })

  safeAuthedOn(socket, 'update-meal-slots', 'meal-error', { message: 'No se pudieron cambiar las comidas del día' }, ({ room, slots }) => {
    if (!Array.isArray(slots) || slots.length === 0 || slots.length > MEAL_SLOTS.length) return
    if (!slots.every(slot => MEAL_SLOTS.includes(slot))) return
    broadcast(io, room, 'meal-slots-updated', { slots: setMealSlots(room, slots) })
  })
}
