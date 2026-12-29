import { useState } from 'react'
import type { List, Menu, MenuMeal, MealSlot } from '../../types'
import { DAY_LETTERS, DAY_NAMES, SLOT_LABELS, dishOf, menuSummary, weekdayOf } from './menus'
import MealCell from './MealCell'
import ShoppingDialog from './ShoppingDialog'

interface Props {
  menu: Menu
  meals: MenuMeal[]
  active: boolean
  online: boolean
  lists: List[]
  onAddItem: (listId: string, text: string) => Promise<boolean>
  onSetMeal: (weekday: number, slot: MealSlot, text: string) => void
  onActivate: () => void
  onEdit: () => void
  onDuplicate: () => void
  onDelete: () => void
  onBack: () => void
}

export default function MenuDetail({ menu, meals, active, online, lists, onAddItem, onSetMeal, onActivate, onEdit, onDuplicate, onDelete, onBack }: Props) {
  // Se abre en hoy, o en el primer día del menú si hoy está desactivado.
  const [picked, setPicked] = useState(() => weekdayOf(new Date()))
  const day = menu.days.includes(picked) ? picked : menu.days[0]
  const [shopping, setShopping] = useState(false)
  const [notice, setNotice] = useState('')

  const dishes = menu.days
    .map(d => ({ label: DAY_NAMES[d], dishes: menu.slots.flatMap(slot => dishOf(meals, menu.id, d, slot)?.text ?? []) }))
    .filter(entry => entry.dishes.length > 0)

  return (
    <div className="menu-detail">
      <button type="button" className="btn-ghost menu-back" onClick={onBack}>← Menús</button>
      <div>
        <h2 className="menu-title">{menu.name}</h2>
        <p className="menu-summary">{menuSummary(menu)}{active && <span className="menu-badge">Activo</span>}</p>
      </div>
      {!active && <button type="button" className="btn-primary menu-main-action" onClick={onActivate}>Usar este menú</button>}

      <div className="menu-week-days">
        {menu.days.map(d => (
          <button key={d} type="button" className="menu-day-tab" aria-label={DAY_NAMES[d]} aria-pressed={d === day} onClick={() => setPicked(d)}>
            {DAY_LETTERS[d]}
          </button>
        ))}
      </div>

      <section className="menu-day" aria-label={DAY_NAMES[day]}>
        <h3 className="menu-day-title">{DAY_NAMES[day]}</h3>
        {menu.slots.map(slot => (
          // La clave incluye el día: al cambiar, la celda se desmonta y guarda lo escrito.
          <MealCell
            key={`${day} ${slot}`}
            label={SLOT_LABELS[slot]}
            slot={slot}
            meal={dishOf(meals, menu.id, day, slot)}
            meals={meals}
            onSave={text => onSetMeal(day, slot, text)}
          />
        ))}
      </section>

      <button type="button" className="btn-secondary menu-main-action" onClick={() => { setNotice(''); setShopping(true) }}>Lista de la compra</button>
      <p className="menu-summary" role="status">{notice}</p>

      <div className="menu-actions">
        <button type="button" className="btn-ghost" onClick={onEdit}>Editar</button>
        <button type="button" className="btn-ghost" onClick={onDuplicate} disabled={!online}>Duplicar</button>
        <button type="button" className="btn-ghost menu-delete" onClick={onDelete}>Eliminar</button>
      </div>

      {shopping && (
        <ShoppingDialog
          days={dishes}
          lists={lists}
          online={online}
          onAddItem={onAddItem}
          onDone={(added, title) => setNotice(`${added} ${added === 1 ? 'ingrediente añadido' : 'ingredientes añadidos'} a «${title}»`)}
          onClose={() => setShopping(false)}
        />
      )}
    </div>
  )
}
