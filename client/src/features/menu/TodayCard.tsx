import { useState } from 'react'
import type { Menu, MenuMeal } from '../../types'
import { DAY_NAMES, SLOT_LABELS, dishOf } from './menus'

interface Props {
  // Menú activo, si lo hay.
  menu?: Menu
  meals: MenuMeal[]
  weekday: number
  onOpen: (id: string) => void
}

export default function TodayCard({ menu, meals, weekday, onOpen }: Props) {
  const [open, setOpen] = useState(true)
  return (
    <section className="menu-today" aria-label="Qué toca hoy">
      <button type="button" className="menu-today-head" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <span>
          <span className="menu-today-date">Hoy · {DAY_NAMES[weekday].toLowerCase()}</span>
          <span className="menu-today-title">Qué toca hoy</span>
        </span>
        <span>{open ? 'Ocultar' : 'Ver'}</span>
      </button>
      {open && (
        <div className="menu-today-body">
          {!menu ? (
            <p className="menu-today-empty">Ningún menú activo. Abre uno y pulsa «Usar este menú».</p>
          ) : !menu.days.includes(weekday) ? (
            <p className="menu-today-empty">Hoy no hay menú.</p>
          ) : menu.slots.map(slot => (
            <button key={slot} type="button" className={`menu-today-meal menu-slot--${slot}`} onClick={() => onOpen(menu.id)}>
              <span className="menu-cell-slot">{SLOT_LABELS[slot]}</span>
              <span className="menu-today-dish">{dishOf(meals, menu.id, weekday, slot)?.text ?? 'Sin apuntar'}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
