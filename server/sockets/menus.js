import {
  MEAL_SLOTS, getMenu, createMenu, updateMenu, duplicateMenu, deleteMenu, getMenus,
  setMenuMeal, deleteMenuMeal, getActiveMenuId, setActiveMenu, belongsToRoom,
} from '../db/index.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, str } from './validate.js'
import { withinQuota } from './quota.js'
import { stash } from '../services/undo.js'

const isSlots = slots => Array.isArray(slots) && slots.length > 0 && slots.length <= MEAL_SLOTS.length
  && slots.every(slot => MEAL_SLOTS.includes(slot))
const isWeekday = day => Number.isInteger(day) && day >= 0 && day <= 6
const isDays = days => Array.isArray(days) && days.length > 0 && days.length <= 7 && days.every(isWeekday)
const cleanName = name => (typeof name === 'string' && str(name.trim(), MAX.menuName) ? name.trim() : null)

export function registerMenuHandlers(io, socket) {
  const owns = (id, room) => str(id, MAX.id) && belongsToRoom('menu', id, room)

  safeAuthedOn(socket, 'create-menu', 'menu-error', { message: 'No se pudo crear el menú' }, ({ room, name, slots, days }, ack) => {
    const safeName = cleanName(name)
    if (!safeName || !isSlots(slots) || !isDays(days)) return ack?.({ ok: false })
    if (!withinQuota(socket, 'menu-error', 'menu', room)) return ack?.({ ok: false })
    const first = getMenus(room).length === 0
    const menu = createMenu(room, { name: safeName, slots, days })
    broadcast(io, room, 'menu-created', { menu, meals: [] })
    if (first) {
      setActiveMenu(room, menu.id)
      broadcast(io, room, 'active-menu-updated', { activeMenuId: menu.id })
    }
    ack?.({ ok: true, menu })
  })

  safeAuthedOn(socket, 'update-menu', 'menu-error', { message: 'No se pudo guardar el menú' }, ({ room, id, name, slots, days }) => {
    if (!owns(id, room)) return
    if (name !== undefined && !cleanName(name)) return
    if ((slots !== undefined && !isSlots(slots)) || (days !== undefined && !isDays(days))) return
    broadcast(io, room, 'menu-updated', updateMenu(id, { name: name === undefined ? undefined : cleanName(name), slots, days }))
  })

  safeAuthedOn(socket, 'duplicate-menu', 'menu-error', { message: 'No se pudo duplicar el menú' }, ({ room, id }, ack) => {
    if (!owns(id, room) || !withinQuota(socket, 'menu-error', 'menu', room)) return ack?.({ ok: false })
    const name = `${getMenu(id).name} (copia)`.slice(0, MAX.menuName)
    const copy = duplicateMenu(id, name)
    broadcast(io, room, 'menu-created', copy)
    ack?.({ ok: true, menu: copy.menu })
  })

  safeAuthedOn(socket, 'delete-menu', 'menu-error', { message: 'No se pudo eliminar el menú' }, ({ room, id }, ack) => {
    if (!owns(id, room)) return
    const deleted = deleteMenu(id)
    broadcast(io, room, 'menu-deleted', { id })
    if (deleted.wasActive) broadcast(io, room, 'active-menu-updated', { activeMenuId: null })
    ack?.({ undoToken: stash(room, { kind: 'menu', deleted }), label: deleted.menu.name })
  })

  // `id` null = ningún menú activo.
  safeAuthedOn(socket, 'set-active-menu', 'menu-error', { message: 'No se pudo cambiar el menú activo' }, ({ room, id }) => {
    if (id !== null && !owns(id, room)) return
    if (getActiveMenuId(room) === id) return
    setActiveMenu(room, id)
    broadcast(io, room, 'active-menu-updated', { activeMenuId: id })
  })

  // Texto vacío = borrar el plato.
  safeAuthedOn(socket, 'set-menu-meal', 'menu-error', { message: 'No se pudo guardar el plato' }, ({ room, menuId, weekday, slot, text, editor_name, editor_color }) => {
    if (!owns(menuId, room) || !isWeekday(weekday) || !MEAL_SLOTS.includes(slot) || typeof text !== 'string') return
    const safeText = text.trim()
    if (safeText.length > MAX.mealText) return
    if (!safeText) {
      if (deleteMenuMeal(menuId, weekday, slot)) broadcast(io, room, 'menu-meal-deleted', { menu_id: menuId, weekday, slot })
      return
    }
    broadcast(io, room, 'menu-meal-updated', setMenuMeal(menuId, weekday, slot, safeText, { name: editor_name, color: editor_color }))
  })
}
