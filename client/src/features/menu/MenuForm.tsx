import { useState } from 'react'
import type { Menu, MealSlot } from '../../types'
import DiscardDialog from '../../shared/DiscardDialog'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import { ALL_DAYS, ALL_SLOTS, DAY_LETTERS, DAY_NAMES, SLOT_LABELS } from './menus'
import type { MenuFields } from './useMenus'

interface Props {
  // Sin `menu` = menú nuevo.
  menu?: Menu
  // Mensaje si no se puede guardar ahora (crear necesita conexión).
  blocked?: string
  onSubmit: (fields: MenuFields) => Promise<boolean> | boolean
  onClose: () => void
}

export default function MenuForm({ menu, blocked, onSubmit, onClose }: Props) {
  const [initial] = useState<MenuFields>(() => ({
    name: menu?.name ?? '',
    days: menu?.days ?? ALL_DAYS,
    slots: menu?.slots ?? ['lunch', 'dinner'],
  }))
  const [name, setName] = useState(initial.name)
  const [days, setDays] = useState(initial.days)
  const [slots, setSlots] = useState(initial.slots)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = name !== initial.name || days.join() !== initial.days.join() || slots.join() !== initial.slots.join()
  const guard = useDiscardGuard(dirty, onClose)

  // Siempre queda al menos un día y una comida.
  const toggleDay = (day: number) => setDays(current => {
    const next = ALL_DAYS.filter(d => (d === day) !== current.includes(d))
    return next.length > 0 ? next : current
  })
  const toggleSlot = (slot: MealSlot) => setSlots(current => {
    const next = ALL_SLOTS.filter(s => (s === slot) !== current.includes(s))
    return next.length > 0 ? next : current
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Ponle un nombre')
    setSaving(true)
    const saved = await onSubmit({ name: name.trim(), days, slots })
    setSaving(false)
    if (!saved) setError('No se pudo guardar el menú')
  }

  return (
    <form className="menu-form" onSubmit={submit}>
      <button type="button" className="btn-ghost menu-back" onClick={guard.requestClose}>← Cancelar</button>
      <h2 className="menu-title">{menu ? 'Editar menú' : 'Nuevo menú'}</h2>

      <label className="menu-field">
        Nombre
        <input value={name} maxLength={60} placeholder="Menú normal" onChange={e => { setName(e.target.value); setError(null) }} />
      </label>

      <fieldset className="menu-fieldset">
        <legend>Días</legend>
        <div className="menu-week-days">
          {ALL_DAYS.map(day => (
            <button key={day} type="button" className="menu-day-tab" aria-label={DAY_NAMES[day]} aria-pressed={days.includes(day)} onClick={() => toggleDay(day)}>
              {DAY_LETTERS[day]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="menu-fieldset">
        <legend>Comidas</legend>
        {ALL_SLOTS.map(slot => (
          <button key={slot} type="button" className="menu-option" aria-pressed={slots.includes(slot)} onClick={() => toggleSlot(slot)}>
            {SLOT_LABELS[slot]}
            <span aria-hidden="true">{slots.includes(slot) ? '✓' : ''}</span>
          </button>
        ))}
      </fieldset>

      {error && <p className="field-error" role="alert">{error}</p>}
      {blocked && <p className="field-error">{blocked}</p>}

      <button type="submit" className="btn-primary menu-main-action" disabled={saving || Boolean(blocked)}>
        {menu ? 'Guardar' : 'Crear menú'}
      </button>
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </form>
  )
}
