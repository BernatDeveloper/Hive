import { useState } from 'react'
import './menu.css'
import type { List, Meal, MealSlot } from '../../types'
import type { CopyResult } from './useMeals'
import { addDaysToDateStr, todayDateStr } from '../calendar/dateUtils'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'
import { dayLabel, weekDays, weekLabel, weekStart } from './week'
import MealCell from './MealCell'
import ShoppingDialog from './ShoppingDialog'

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Desayuno',
  snack_am: 'Almuerzo',
  lunch: 'Comida',
  snack_pm: 'Merienda',
  dinner: 'Cena',
}
const ALL_SLOTS = Object.keys(SLOT_LABELS) as MealSlot[]

const IconChevron = ({ back }: { back?: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points={back ? '15 18 9 12 15 6' : '9 18 15 12 9 6'} />
  </svg>
)

interface Props {
  meals: Meal[]
  slots: MealSlot[]
  error: string | null
  onClearError: () => void
  onSetMeal: (date: string, slot: MealSlot, text: string) => void
  onSetSlots: (slots: MealSlot[]) => void
  online: boolean
  onCopyWeek: (from: string, to: string) => Promise<CopyResult>
  onCopied: (copied: number, undoToken: string) => void
  lists: List[]
  onAddItem: (listId: string, text: string) => Promise<boolean>
}

export default function WeeklyMenu({ meals, slots, error, onClearError, onSetMeal, onSetSlots, online, onCopyWeek, onCopied, lists, onAddItem }: Props) {
  const [shopping, setShopping] = useState(false)
  const today = todayDateStr()
  const [monday, setMonday] = useState(() => weekStart(today))
  const [showSlots, setShowSlots] = useState(false)
  useBackLayer(showSlots, BACK_LEVEL.popover, () => setShowSlots(false))

  const byCell = new Map(meals.map(m => [`${m.date} ${m.slot}`, m]))
  // El aviso pertenece a la semana en la que se pidió la copia.
  const [notice, setNotice] = useState<{ week: string; text: string } | null>(null)
  const [copying, setCopying] = useState(false)
  const move = (days: number) => setMonday(current => addDaysToDateStr(current, days))

  async function copyPrevious() {
    const week = monday
    setNotice(null)
    setCopying(true)
    const res = await onCopyWeek(addDaysToDateStr(week, -7), week)
    setCopying(false)
    if (!res.ok) setNotice({ week, text: 'No se pudo copiar la semana' })
    else if (res.copied && res.undoToken) onCopied(res.copied, res.undoToken)
    else setNotice({ week, text: res.sourceEmpty ? 'La semana anterior está vacía' : 'No quedan huecos que rellenar' })
  }

  function toggleSlot(slot: MealSlot) {
    const next = ALL_SLOTS.filter(s => (s === slot) !== slots.includes(s))
    if (next.length > 0) onSetSlots(next)
  }

  return (
    <div className="menu">
      <div className="menu-bar">
        <button type="button" className="btn-ghost btn-icon" onClick={() => move(-7)} aria-label="Semana anterior"><IconChevron back /></button>
        <h2 className="menu-week" aria-live="polite">{weekLabel(monday)}</h2>
        <button type="button" className="btn-ghost btn-icon" onClick={() => move(7)} aria-label="Semana siguiente"><IconChevron /></button>
        <div className="menu-bar-actions">
          <button type="button" className="btn-ghost" onClick={() => setMonday(weekStart(today))} disabled={monday === weekStart(today)}>Hoy</button>
          <button type="button" className="btn-ghost" onClick={() => setShowSlots(v => !v)} aria-expanded={showSlots}>Comidas del día</button>
        </div>
      </div>

      {showSlots && (
        <fieldset className="menu-slots">
          <legend>Qué se apunta cada día</legend>
          {ALL_SLOTS.map(slot => (
            <label key={slot}>
              <input
                type="checkbox"
                checked={slots.includes(slot)}
                disabled={slots.length === 1 && slots[0] === slot}
                onChange={() => toggleSlot(slot)}
              />
              {SLOT_LABELS[slot]}
            </label>
          ))}
        </fieldset>
      )}

      {error && (
        <p className="menu-error" role="alert">
          {error} <button type="button" className="btn-ghost" onClick={onClearError}>Cerrar</button>
        </p>
      )}

      <div className="menu-copy">
        <button type="button" className="btn-ghost" onClick={copyPrevious} disabled={!online || copying}>Copiar semana anterior</button>
        <button type="button" className="btn-ghost" onClick={() => { setNotice(null); setShopping(true) }}>Lista de la compra</button>
        <span role="status">{notice?.week === monday ? notice.text : !online ? 'Copiar necesita conexión' : ''}</span>
      </div>

      {shopping && (
        <ShoppingDialog
          monday={monday}
          slots={slots}
          meals={meals}
          lists={lists}
          online={online}
          onAddItem={onAddItem}
          onDone={(added, title) => setNotice({ week: monday, text: `${added} ${added === 1 ? 'ingrediente añadido' : 'ingredientes añadidos'} a «${title}»` })}
          onClose={() => setShopping(false)}
        />
      )}

      <div className="menu-days">
        {weekDays(monday).map(day => (
          <section key={day} className={`menu-day${day === today ? ' is-today' : ''}`} aria-label={dayLabel(day)}>
            <h3 className="menu-day-title">{dayLabel(day)}</h3>
            {slots.map(slot => (
              <MealCell
                key={`${day} ${slot}`}
                label={SLOT_LABELS[slot]}
                meal={byCell.get(`${day} ${slot}`)}
                meals={meals}
                onSave={text => onSetMeal(day, slot, text)}
              />
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
