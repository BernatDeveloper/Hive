import { useState } from 'react'
import '../../shared/modal.css'
import type { List, Meal, MealSlot } from '../../types'
import SelectPopover from '../../shared/SelectPopover'
import DiscardDialog from '../../shared/DiscardDialog'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { dayLabel, weekDays, weekLabel } from './week'

// El servidor limita la ráfaga de mensajes; con más líneas se descartarían.
const MAX_LINES = 100
const MAX_LINE_LENGTH = 1000

interface Props {
  monday: string
  slots: MealSlot[]
  meals: Meal[]
  lists: List[]
  online: boolean
  // true solo si el servidor confirma que el ítem se ha guardado.
  onAddItem: (listId: string, text: string) => Promise<boolean>
  onDone: (added: number, listTitle: string) => void
  onClose: () => void
}

export default function ShoppingDialog({ monday, slots, meals, lists, online, onAddItem, onDone, onClose }: Props) {
  const [text, setText] = useState('')
  const [listId, setListId] = useState(() => (lists.find(l => l.title.toLowerCase().includes('compra')) ?? lists[0])?.id ?? '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const guard = useDiscardGuard(text.trim() !== '', onClose)
  const sheetRef = useSwipeToDismiss(onClose, guard.holdBack)

  const list = lists.find(l => l.id === listId) ?? lists[0]
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
  const days = weekDays(monday)
    .map(day => ({ day, dishes: slots.map(slot => meals.find(m => m.date === day && m.slot === slot)?.text).filter(Boolean) }))
    .filter(entry => entry.dishes.length > 0)

  async function send() {
    if (lines.length > MAX_LINES) return setError(`Como mucho ${MAX_LINES} líneas de una vez`)
    if (lines.some(line => line.length > MAX_LINE_LENGTH)) return setError('Hay una línea demasiado larga')
    setError(null)
    setSending(true)
    // Se emiten todas seguidas: el socket conserva el orden.
    const saved = await Promise.all(lines.map(line => onAddItem(list.id, line)))
    setSending(false)
    const failed = lines.filter((_, i) => !saved[i])
    if (failed.length === 0) {
      onDone(lines.length, list.title)
      onClose()
      return
    }
    setText(failed.join('\n'))
    setError(`No se han podido añadir ${failed.length} de ${lines.length}. Siguen aquí.`)
  }

  return (
    <>
      <div className="modal-overlay" onClick={guard.requestClose}>
        <div className="modal" ref={sheetRef} role="dialog" aria-label="Añadir a la lista de la compra" onClick={e => e.stopPropagation()}>
          <div className="modal-drag-handle" />
          <button type="button" className="modal-close" onClick={guard.requestClose} aria-label="Cerrar">×</button>
          <h3>Lista de la compra</h3>

          {days.length === 0 ? (
            <p className="menu-shopping-empty">No hay platos apuntados del {weekLabel(monday)}.</p>
          ) : (
            <ul className="menu-shopping-dishes" aria-label="Platos de la semana">
              {days.map(({ day, dishes }) => <li key={day}><strong>{dayLabel(day)}:</strong> {dishes.join(' · ')}</li>)}
            </ul>
          )}

          {!list ? (
            <p className="menu-shopping-empty">Crea primero una lista en el módulo Listas.</p>
          ) : (
            <>
              <label htmlFor="menu-ingredients">Ingredientes, uno por línea</label>
              <textarea id="menu-ingredients" rows={6} value={text} readOnly={sending} onChange={e => setText(e.target.value)} />
              <SelectPopover
                triggerLabel="Lista de destino"
                options={lists.map(l => ({ value: l.id, label: l.title }))}
                value={list.id}
                onChange={setListId}
              />
            </>
          )}

          {error && <p className="field-error" role="alert">{error}</p>}
          {list && !online && <p className="field-error">Necesita conexión</p>}

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            {list && (
              <button type="button" className="btn-primary" onClick={send} disabled={!online || sending || lines.length === 0}>
                {sending ? 'Añadiendo…' : 'Añadir'}
              </button>
            )}
          </div>
        </div>
      </div>
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </>
  )
}
