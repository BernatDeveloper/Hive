import { useEffect, useState } from 'react'
import '../../shared/modal.css'
import type { ExpensePerson } from '../../types'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { readableTextColor } from '../../shared/color'
import { useConnection } from '../../socket'
import type { SaveResult } from './useExpenses'

interface Props {
  people: ExpensePerson[]
  onAdd: (name: string) => Promise<SaveResult>
  onUpdate: (id: string, changes: { name?: string; archived?: boolean }) => Promise<SaveResult>
  onClose: () => void
}

// Personas del reparto. No son los dispositivos de la sala: aquí se apunta a
// cualquiera con quien se compartan gastos, haya entrado en la app o no.
export default function PeopleModal({ people, onAdd, onUpdate, onClose }: Props) {
  const online = useConnection() === 'connected'
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const sheetRef = useSwipeToDismiss(onClose)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function run(action: Promise<SaveResult>): Promise<boolean> {
    setMessage(null)
    const res = await action
    if (res.status === 'ok') return true
    setMessage(res.message ?? 'No se pudo guardar. Inténtalo de nuevo.')
    return false
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !online) return
    if (await run(onAdd(name.trim()))) setName('')
  }

  async function rename(e: React.FormEvent) {
    e.preventDefault()
    if (!editing?.name.trim() || !online) return
    if (await run(onUpdate(editing.id, { name: editing.name.trim() }))) setEditing(null)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" ref={sheetRef} role="dialog" aria-label="Personas" onClick={e => e.stopPropagation()}>
        <div className="modal-drag-handle" />
        <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        <h3>Personas</h3>
        <p className="expense-modal-meta">Entre quienes se reparten los gastos de esta sala.</p>

        <form className="expense-person-add" onSubmit={add}>
          <input value={name} maxLength={40} placeholder="Nombre" aria-label="Nombre de la persona" onChange={e => setName(e.target.value)} />
          <button type="submit" className="btn-primary" disabled={!name.trim() || !online}>Añadir</button>
        </form>
        {!online && <p className="field-error">Sin conexión: no se pueden cambiar las personas.</p>}
        {message && <p className="field-error" role="alert">{message}</p>}

        <ul className="expense-people">
          {people.map(p => (
            <li key={p.id} className={p.archived ? 'is-archived' : ''}>
              <span className="expense-avatar" style={{ background: p.color ?? 'var(--primary)', color: p.color ? readableTextColor(p.color) : 'var(--primary-text)' }}>
                {p.name.charAt(0)}
              </span>
              {editing?.id === p.id ? (
                <form className="expense-person-add" onSubmit={rename}>
                  <input value={editing.name} maxLength={40} autoFocus aria-label="Nuevo nombre" onChange={e => setEditing({ id: p.id, name: e.target.value })} />
                  <button type="submit" className="btn-primary" disabled={!online}>OK</button>
                </form>
              ) : (
                <>
                  <span className="expense-person-name">{p.name}{p.archived && <small> · archivada</small>}</span>
                  <button type="button" className="btn-ghost" disabled={!online} onClick={() => setEditing({ id: p.id, name: p.name })}>Renombrar</button>
                  <button type="button" className="btn-ghost" disabled={!online} onClick={() => run(onUpdate(p.id, { archived: !p.archived }))}>
                    {p.archived ? 'Recuperar' : 'Archivar'}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
