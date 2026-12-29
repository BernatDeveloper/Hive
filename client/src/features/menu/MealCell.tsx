import { useCallback, useEffect, useRef, useState } from 'react'
import type { MealSlot, MenuMeal } from '../../types'
import { suggestDishes } from './menus'

interface Props {
  label: string
  slot: MealSlot
  meal?: MenuMeal
  meals: MenuMeal[]
  onSave: (text: string) => void
}

export default function MealCell({ label, slot, meal, meals, onSave }: Props) {
  // null = sin editar.
  const [draft, setDraft] = useState<string | null>(null)
  // Lo escrito y lo que había al empezar, para guardar aunque la celda
  // desaparezca (cambio de semana, salir del módulo, ocultar la app).
  const pending = useRef<{ text: string; base: string } | null>(null)
  const save = useRef(onSave)
  useEffect(() => { save.current = onSave })

  // Solo se envía lo que se ha cambiado: abrir y cerrar no pisa lo que otra
  // persona haya escrito entretanto.
  const flush = useCallback(() => {
    const edit = pending.current
    if (!edit || edit.text.trim() === edit.base) return
    pending.current = { text: edit.text, base: edit.text.trim() }
    save.current(edit.text)
  }, [])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
      flush()
    }
  }, [flush])

  function start() {
    const text = meal?.text ?? ''
    pending.current = { text, base: text }
    setDraft(text)
  }

  function change(text: string) {
    if (pending.current) pending.current.text = text
    setDraft(text)
  }

  function close() {
    flush()
    pending.current = null
    setDraft(null)
  }

  function pick(text: string) {
    change(text)
    close()
  }

  if (draft === null) {
    return (
      <button type="button" className={`menu-cell menu-slot--${slot}${meal ? '' : ' is-empty'}`} onClick={start}>
        <span className="menu-cell-slot">{label}</span>
        <span className="menu-cell-text">{meal?.text ?? 'Añadir'}</span>
      </button>
    )
  }

  const suggestions = suggestDishes(meals, draft)
  return (
    <div className={`menu-cell is-editing menu-slot--${slot}`}>
      <label className="menu-cell-slot">
        {label}
        <input
          className="menu-cell-input"
          autoFocus
          maxLength={200}
          value={draft}
          onChange={e => change(e.target.value)}
          onBlur={close}
          onKeyDown={e => {
            if (e.key === 'Enter') close()
            if (e.key === 'Escape') { pending.current = null; setDraft(null) }
          }}
        />
      </label>
      {suggestions.length > 0 && (
        <div className="menu-suggestions" aria-label="Platos ya usados">
          {suggestions.map(text => (
            // preventDefault: sin él el campo perdería el foco antes del clic.
            <button key={text} type="button" className="menu-suggestion" onMouseDown={e => e.preventDefault()} onClick={() => pick(text)}>
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
