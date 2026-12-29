import { useState } from 'react'
import './menu.css'
import type { List, Menu, MenuMeal, MealSlot } from '../../types'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'
import { menuSummary, weekdayOf } from './menus'
import type { MenuFields } from './useMenus'
import TodayCard from './TodayCard'
import MenuDetail from './MenuDetail'
import MenuForm from './MenuForm'

interface Props {
  menus: Menu[]
  meals: MenuMeal[]
  activeId: string | null
  error: string | null
  onClearError: () => void
  online: boolean
  lists: List[]
  onAddItem: (listId: string, text: string) => Promise<boolean>
  onCreate: (fields: MenuFields) => Promise<Menu | null>
  onUpdate: (id: string, fields: MenuFields) => void
  onDuplicate: (id: string) => Promise<Menu | null>
  onDelete: (id: string) => void
  onActivate: (id: string) => void
  onSetMeal: (menuId: string, weekday: number, slot: MealSlot, text: string) => void
}

export default function Menus({ menus, meals, activeId, error, onClearError, online, lists, onAddItem, onCreate, onUpdate, onDuplicate, onDelete, onActivate, onSetMeal }: Props) {
  const [openId, setOpenId] = useState<string | null>(null)
  // 'new' = creando; 'edit' = editando el abierto.
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  // Si otra persona borra el menú abierto, se vuelve a la lista.
  const open = menus.find(m => m.id === openId)
  useBackLayer(open !== undefined, BACK_LEVEL.panel, () => setOpenId(null))

  function openMenu(id: string) {
    setForm(null) // por si quedó una edición de un menú borrado
    setOpenId(id)
  }

  async function create(fields: MenuFields) {
    const menu = await onCreate(fields)
    if (!menu) return false
    setForm(null)
    setOpenId(menu.id)
    return true
  }

  async function duplicate(id: string) {
    const menu = await onDuplicate(id)
    if (menu) setOpenId(menu.id)
  }

  return (
    <div className="menu">
      {error && (
        <p className="menu-error" role="alert">
          {error} <button type="button" className="btn-ghost" onClick={onClearError}>Cerrar</button>
        </p>
      )}

      {form === 'new' ? (
        <MenuForm blocked={online ? undefined : 'Crear un menú necesita conexión'} onSubmit={create} onClose={() => setForm(null)} />
      ) : form === 'edit' && open ? (
        <MenuForm menu={open} onSubmit={fields => { onUpdate(open.id, fields); setForm(null); return true }} onClose={() => setForm(null)} />
      ) : open ? (
        <MenuDetail
          key={open.id}
          menu={open}
          meals={meals}
          active={open.id === activeId}
          online={online}
          lists={lists}
          onAddItem={onAddItem}
          onSetMeal={(weekday, slot, text) => onSetMeal(open.id, weekday, slot, text)}
          onActivate={() => onActivate(open.id)}
          onEdit={() => setForm('edit')}
          onDuplicate={() => duplicate(open.id)}
          onDelete={() => { onDelete(open.id); setOpenId(null) }}
          onBack={() => setOpenId(null)}
        />
      ) : (
        <div className="menu-list">
          <h2 className="menu-title">Menús</h2>
          {menus.length > 0 && (
            <>
              <TodayCard menu={menus.find(m => m.id === activeId)} meals={meals} weekday={weekdayOf(new Date())} onOpen={openMenu} />
              <ul className="menu-cards" aria-label="Tus menús">
                {menus.map(menu => (
                  <li key={menu.id}>
                    <button type="button" className={`menu-card${menu.id === activeId ? ' is-active' : ''}`} onClick={() => openMenu(menu.id)}>
                      <span className="menu-card-name">{menu.name}{menu.id === activeId && <span className="menu-badge">Activo</span>}</span>
                      <span className="menu-summary">{menuSummary(menu)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {menus.length === 0 && <p className="menu-summary">Crea tu primer menú semanal: eliges qué días y qué comidas lleva.</p>}
          <button type="button" className="menu-new" onClick={() => setForm('new')}>+ Nuevo menú</button>
        </div>
      )}
    </div>
  )
}
