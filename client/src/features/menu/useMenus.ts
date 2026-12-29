import { useEffect, useState } from 'react'
import { socket, emitWrite, emitWriteAck } from '../../socket'
import type { Menu, MenuMeal, MealSlot, UndoOffer } from '../../types'
import { getIdentity } from '../identity/identity'

// `menus` ausente = servidor anterior a los menús: el módulo no se ofrece.
export interface MenuData {
  menus?: Menu[]
  meals: MenuMeal[]
  activeId: string | null
}

export interface MenuFields {
  name: string
  slots: MealSlot[]
  days: number[]
}

interface Cell { menu_id: string; weekday: number; slot: MealSlot }
const sameCell = (a: Cell, b: Cell) => a.menu_id === b.menu_id && a.weekday === b.weekday && a.slot === b.slot

const upsert = (menus: Menu[], menu: Menu) =>
  menus.some(m => m.id === menu.id) ? menus.map(m => (m.id === menu.id ? menu : m)) : [...menus, menu].sort((a, b) => a.created_at.localeCompare(b.created_at))

export function useMenus(room: string, initial: MenuData) {
  const [menus, setMenus] = useState(initial.menus)
  const [meals, setMeals] = useState<MenuMeal[]>(initial.meals)
  const [activeId, setActiveId] = useState(initial.activeId)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onCreated({ menu, meals: added }: { menu: Menu; meals: MenuMeal[] }) {
      setMenus(prev => upsert(prev ?? [], menu))
      setMeals(prev => [...prev.filter(m => m.menu_id !== menu.id), ...added])
    }
    function onUpdated(menu: Menu) { setMenus(prev => upsert(prev ?? [], menu)) }
    function onDeleted({ id }: { id: string }) {
      setMenus(prev => prev?.filter(m => m.id !== id))
      setMeals(prev => prev.filter(m => m.menu_id !== id))
    }
    function onActive(payload: { activeMenuId: string | null }) { setActiveId(payload.activeMenuId) }
    function onMeal(meal: MenuMeal) { setMeals(prev => [...prev.filter(m => !sameCell(m, meal)), meal]) }
    function onMealDeleted(cell: Cell) { setMeals(prev => prev.filter(m => !sameCell(m, cell))) }
    function onError(payload: { message: string }) { setError(payload.message) }
    function onGranted(payload: { menus?: Menu[]; menuMeals?: MenuMeal[]; activeMenuId?: string | null }) {
      setMenus(payload.menus)
      setMeals(payload.menuMeals ?? [])
      setActiveId(payload.activeMenuId ?? null)
    }

    const listeners = {
      'menu-created': onCreated,
      'menu-updated': onUpdated,
      'menu-deleted': onDeleted,
      'active-menu-updated': onActive,
      'menu-meal-updated': onMeal,
      'menu-meal-deleted': onMealDeleted,
      'menu-error': onError,
      'access-granted': onGranted,
    }
    for (const [event, listener] of Object.entries(listeners)) socket.on(event, listener)
    return () => {
      for (const [event, listener] of Object.entries(listeners)) socket.off(event, listener)
    }
  }, [])

  // Crear y duplicar necesitan conexión: hay que saber el id que da el servidor.
  function request(event: string, payload: object): Promise<Menu | null> {
    if (!socket.connected) return Promise.resolve(null)
    return new Promise(resolve => {
      socket.timeout(5000).emit(event, payload, (err: unknown, res?: { ok: boolean; menu?: Menu }) => {
        const menu = !err && res?.ok ? res.menu ?? null : null
        // Se añade ya: la pantalla lo abre sin esperar a la difusión.
        if (menu) setMenus(prev => upsert(prev ?? [], menu))
        resolve(menu)
      })
    })
  }

  return {
    menus,
    meals,
    activeId,
    error,
    clearError: () => setError(null),
    createMenu: (fields: MenuFields) => request('create-menu', { room, ...fields }),
    duplicateMenu: (id: string) => request('duplicate-menu', { room, id }),
    // Lo demás es optimista: sin conexión se ve al momento y se envía al volver.
    updateMenu: (id: string, fields: MenuFields) => {
      setMenus(prev => prev?.map(m => (m.id === id ? { ...m, ...fields } : m)))
      emitWrite('update-menu', { room, id, ...fields })
    },
    deleteMenu: (id: string): Promise<UndoOffer> => emitWriteAck<UndoOffer>('delete-menu', { room, id }, {}),
    setActive: (id: string) => {
      setActiveId(id)
      emitWrite('set-active-menu', { room, id })
    },
    setMeal: (menuId: string, weekday: number, slot: MealSlot, text: string) => {
      const identity = getIdentity(room)
      const trimmed = text.trim()
      const cell = { menu_id: menuId, weekday, slot }
      setMeals(prev => {
        const others = prev.filter(m => !sameCell(m, cell))
        if (!trimmed) return others
        return [...others, { ...cell, text: trimmed, updated_at: new Date().toISOString(), last_editor_name: identity.name, last_editor_color: identity.color }]
      })
      emitWrite('set-menu-meal', { room, menuId, weekday, slot, text: trimmed, editor_name: identity.name, editor_color: identity.color })
    },
  }
}
