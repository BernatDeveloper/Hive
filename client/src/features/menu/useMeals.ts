import { useEffect, useState } from 'react'
import { socket, emitWrite } from '../../socket'
import type { Meal, MealSlot } from '../../types'
import { getIdentity } from '../identity/identity'

// `slots` ausente = servidor anterior al menú: el módulo no se ofrece.
export interface MenuData {
  meals: Meal[]
  slots?: MealSlot[]
}

export interface CopyResult {
  ok: boolean
  copied?: number
  sourceEmpty?: boolean
  undoToken?: string
}

const sameCell = (a: { date: string; slot: MealSlot }, b: { date: string; slot: MealSlot }) => a.date === b.date && a.slot === b.slot

export function useMeals(room: string, initial: MenuData) {
  const [meals, setMeals] = useState<Meal[]>(initial.meals)
  const [slots, setSlots] = useState(initial.slots)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onUpdated(meal: Meal) { setMeals(prev => [...prev.filter(m => !sameCell(m, meal)), meal]) }
    function onDeleted(cell: { date: string; slot: MealSlot }) { setMeals(prev => prev.filter(m => !sameCell(m, cell))) }
    function onSlots(payload: { slots: MealSlot[] }) { setSlots(payload.slots) }
    function onError(payload: { message: string }) { setError(payload.message) }
    function onGranted(payload: { meals?: Meal[]; mealSlots?: MealSlot[] }) {
      setMeals(payload.meals ?? [])
      setSlots(payload.mealSlots)
    }

    socket.on('meal-updated', onUpdated)
    socket.on('meal-deleted', onDeleted)
    socket.on('meal-slots-updated', onSlots)
    socket.on('meal-error', onError)
    socket.on('access-granted', onGranted)
    return () => {
      socket.off('meal-updated', onUpdated)
      socket.off('meal-deleted', onDeleted)
      socket.off('meal-slots-updated', onSlots)
      socket.off('meal-error', onError)
      socket.off('access-granted', onGranted)
    }
  }, [])

  return {
    meals,
    slots,
    error,
    clearError: () => setError(null),
    // Optimista: sin conexión se ve al momento y se envía al volver.
    setMeal: (date: string, slot: MealSlot, text: string) => {
      const identity = getIdentity(room)
      const trimmed = text.trim()
      setMeals(prev => {
        const others = prev.filter(m => !sameCell(m, { date, slot }))
        if (!trimmed) return others
        return [...others, { room, date, slot, text: trimmed, updated_at: new Date().toISOString(), last_editor_name: identity.name, last_editor_color: identity.color }]
      })
      emitWrite('set-meal', { room, date, slot, text: trimmed, editor_name: identity.name, editor_color: identity.color })
    },
    // Necesita conexión: no se encola, para no copiar más tarde sin que se vea.
    copyWeek: (from: string, to: string): Promise<CopyResult> => {
      if (!socket.connected) return Promise.resolve({ ok: false })
      const identity = getIdentity(room)
      return new Promise(resolve => {
        socket.timeout(5000).emit('copy-meal-week', { room, from, to, editor_name: identity.name, editor_color: identity.color },
          (err: unknown, res: CopyResult) => resolve(err ? { ok: false } : res))
      })
    },
    setSlots: (next: MealSlot[]) => {
      setSlots(next)
      emitWrite('update-meal-slots', { room, slots: next })
    },
  }
}
