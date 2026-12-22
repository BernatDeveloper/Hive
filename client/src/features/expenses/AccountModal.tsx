import { useEffect, useState } from 'react'
import '../../shared/modal.css'
import type { ExpenseAccount, ExpensePerson } from '../../types'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import DiscardDialog from '../../shared/DiscardDialog'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import { hasChanges } from '../../shared/hasChanges'
import { useConnection } from '../../socket'
import { nameKey, roomCandidates } from './accounts'
import type { AccountChanges, SaveResult } from './useExpenses'

interface Props {
  account: ExpenseAccount | null   // null = cuenta nueva
  people: ExpensePerson[]
  locked: Set<string>              // con gastos en la cuenta: no se pueden quitar
  roomMembers: { name: string }[]  // solo se proponen al crear
  expenseCount: number
  onAddPerson: (name: string) => Promise<SaveResult>
  onCreate: (name: string, personIds: string[]) => Promise<SaveResult>
  onUpdate: (id: string, changes: AccountChanges) => Promise<SaveResult>
  onDelete: (id: string) => void
  onSaved: (account: ExpenseAccount) => void
  onClose: () => void
}

export default function AccountModal({ account, people, locked, roomMembers, expenseCount, onAddPerson, onCreate, onUpdate, onDelete, onSaved, onClose }: Props) {
  // Crear y cambiar cuentas necesita la respuesta del servidor.
  const online = useConnection() === 'connected'
  const [initial] = useState(() => ({
    name: account?.name ?? '',
    members: account?.person_ids ?? people.filter(p => !p.archived).map(p => p.id),
  }))
  const [name, setName] = useState(initial.name)
  const [members, setMembers] = useState<string[]>(initial.members)
  const [newPerson, setNewPerson] = useState('')
  // Los de la sala salen marcados: se guarda a quién se ha desmarcado.
  const [excluded, setExcluded] = useState<string[]>([])
  const [tried, setTried] = useState(false)
  const [sending, setSending] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const guard = useDiscardGuard(hasChanges(initial, { name, members }) || excluded.length > 0 || newPerson.trim() !== '', onClose)
  const sheetRef = useSwipeToDismiss(onClose, guard.holdBack)
  const { requestClose } = guard

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) { if (e.key === 'Escape') requestClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  const eligible = people.filter(p => !p.archived || initial.members.includes(p.id))
  // Quien solo está en la sala se guarda como persona al crear la cuenta.
  const candidates = account ? [] : roomCandidates(roomMembers, people)
  const chosen = candidates.filter(n => !excluded.includes(nameKey(n)))
  const nameError = !name.trim() ? 'Ponle un nombre' : null
  const membersError = members.length + chosen.length === 0 ? 'Elige quién participa' : null

  const failed = (res: SaveResult) => setMessage(res.message ?? 'No se pudo guardar. Inténtalo de nuevo.')

  async function addPerson() {
    if (!newPerson.trim() || !online || sending) return
    setSending(true)
    setMessage(null)
    const res = await onAddPerson(newPerson.trim())
    if (res.status === 'ok' && res.person) {
      const { id } = res.person
      setMembers(current => [...current, id])
      setNewPerson('')
    } else failed(res)
    setSending(false)
  }

  async function submit(action: () => Promise<SaveResult>) {
    if (!online || sending) return
    setSending(true)
    setMessage(null)
    const res = await action()
    if (res.status === 'ok' && res.account) {
      onSaved(res.account)
      onClose()
    } else {
      failed(res)
      setSending(false)
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault()
    setTried(true)
    if (nameError || membersError) return
    void submit(() => account
      ? onUpdate(account.id, { name: name.trim(), person_ids: members.filter(id => people.some(p => p.id === id)) })
      : createWithRoomMembers())
  }

  async function createWithRoomMembers(): Promise<SaveResult> {
    const ids = [...members]
    for (const candidate of chosen) {
      const res = await onAddPerson(candidate)
      if (res.status !== 'ok' || !res.person) return res
      const { id } = res.person
      ids.push(id)
      // Si algo falla después, ya cuenta como persona marcada.
      setMembers(current => [...current, id])
    }
    return onCreate(name.trim(), ids)
  }

  function remove() {
    if (!account) return
    if (expenseCount > 0 && !confirmingDelete) return setConfirmingDelete(true)
    onDelete(account.id)
    onClose()
  }

  return (
    <>
      <div className="modal-overlay" onClick={guard.requestClose}>
        <div className="modal" ref={sheetRef} role="dialog" aria-label={account ? 'Editar cuenta' : 'Nueva cuenta'} onClick={e => e.stopPropagation()}>
          <div className="modal-drag-handle" />
          <button type="button" className="modal-close" onClick={guard.requestClose} aria-label="Cerrar">×</button>
          <h3>{account ? 'Editar cuenta' : 'Nueva cuenta'}</h3>

          <form className="expense-account-form" onSubmit={save}>
            <label htmlFor="account-name">Nombre</label>
            <input
              id="account-name"
              className={tried && nameError ? 'input-error' : ''}
              value={name}
              maxLength={60}
              placeholder="Cena del sábado, viaje a Roma, piso…"
              autoFocus={!account}
              onChange={e => setName(e.target.value)}
            />
            {tried && nameError && <p className="field-error">{nameError}</p>}

            <span className="expense-modal-label">Participan</span>
            <ul className="expense-split">
              {eligible.map(p => (
                <li key={p.id}>
                  <label className="expense-split-person">
                    <input
                      type="checkbox"
                      checked={members.includes(p.id)}
                      disabled={locked.has(p.id)}
                      onChange={e => setMembers(e.target.checked ? [...members, p.id] : members.filter(id => id !== p.id))}
                    />
                    <span>{p.name}</span>
                    {locked.has(p.id) && <span className="expense-split-share">con gastos</span>}
                  </label>
                </li>
              ))}
              {candidates.map(n => (
                <li key={`sala:${nameKey(n)}`}>
                  <label className="expense-split-person">
                    <input
                      type="checkbox"
                      checked={!excluded.includes(nameKey(n))}
                      onChange={e => setExcluded(e.target.checked ? excluded.filter(k => k !== nameKey(n)) : [...excluded, nameKey(n)])}
                    />
                    <span>{n}</span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="expense-person-add">
              <input
                value={newPerson}
                maxLength={40}
                placeholder="Añadir persona"
                aria-label="Nombre de la persona"
                onChange={e => setNewPerson(e.target.value)}
                // Enter añade la persona, no envía la cuenta.
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addPerson() } }}
              />
              <button type="button" className="btn-secondary" disabled={!newPerson.trim() || !online || sending} onClick={addPerson}>Añadir</button>
            </div>
            {tried && membersError && <p className="field-error">{membersError}</p>}
            {!online && <p className="field-error">Sin conexión: no se pueden crear ni cambiar cuentas.</p>}
            {message && <p className="field-error" role="alert">{message}</p>}

            <div className="modal-actions modal-actions--stacked">
              <button type="submit" className="btn-primary" disabled={!online || sending}>
                {account ? 'Guardar' : 'Crear cuenta'}
              </button>
              {account && (
                <button type="button" className="btn-ghost" disabled={!online || sending} onClick={() => submit(() => onUpdate(account.id, { closed: !account.closed }))}>
                  {account.closed ? 'Reabrir cuenta' : 'Cerrar cuenta'}
                </button>
              )}
              {account && (
                <button type="button" className="btn-danger" disabled={!online || sending} onClick={remove}>
                  {confirmingDelete ? `Sí, eliminar con ${expenseCount === 1 ? '1 apunte' : `${expenseCount} apuntes`}` : 'Eliminar cuenta'}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </>
  )
}
