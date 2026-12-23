import { useEffect, useState } from 'react'
import '../../shared/modal.css'
import type { ExpensePerson } from '../../types'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import { readableTextColor } from '../../shared/color'
import { useConnection } from '../../socket'
import type { SaveResult } from './useExpenses'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

interface Props {
  people: ExpensePerson[]
  onAdd: (name: string) => Promise<SaveResult>
  onUpdate: (id: string, changes: { name?: string; archived?: boolean }) => Promise<SaveResult>
  onClose: () => void
  // Sin ellas, el servidor aún no sabe eliminar personas.
  onDelete?: (id: string) => Promise<SaveResult>
  blockerOf: (person: ExpensePerson) => string | null
}

// Personas del reparto. No son los dispositivos de la sala: aquí se apunta a
// cualquiera con quien se compartan gastos, haya entrado en la app o no.
export default function PeopleModal({ people, onAdd, onUpdate, onClose, onDelete, blockerOf }: Props) {
  const online = useConnection() === 'connected'
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const sheetRef = useSwipeToDismiss(onClose)
  useBackLayer(true, BACK_LEVEL.dialog, onClose)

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
          {people.map(p => {
            const blocker = onDelete ? blockerOf(p) : null
            return (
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
                  <span className={`expense-person-name${deleting === p.id && !blocker ? ' is-asking' : ''}`}>
                    {deleting === p.id && !blocker ? `¿Eliminar a ${p.name}?` : p.name}
                    {p.archived && deleting !== p.id && <small> · archivada</small>}
                    {blocker && <small className="expense-person-reason">{blocker}</small>}
                  </span>
                  {deleting === p.id && onDelete && !blocker ? (
                    <>
                      <button type="button" className="btn-ghost" onClick={() => setDeleting(null)}>Cancelar</button>
                      <button type="button" className="btn-danger" disabled={!online} onClick={() => { setDeleting(null); void run(onDelete(p.id)) }}>Eliminar</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn-ghost" disabled={!online} onClick={() => setEditing({ id: p.id, name: p.name })}>Renombrar</button>
                      <button type="button" className="btn-ghost" disabled={!online} onClick={() => run(onUpdate(p.id, { archived: !p.archived }))}>
                        {p.archived ? 'Recuperar' : 'Archivar'}
                      </button>
                      {onDelete && !blocker && (
                        <button type="button" className="btn-ghost expense-person-delete" disabled={!online} aria-label={`Eliminar a ${p.name}`} title="Eliminar" onClick={() => setDeleting(p.id)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" />
                          </svg>
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
