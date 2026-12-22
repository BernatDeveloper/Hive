import { useEffect, useState } from 'react'
import '../../shared/modal.css'
import type { Expense, ExpensePerson } from '../../types'
import { useSwipeToDismiss } from '../../shared/useSwipeToDismiss'
import DiscardDialog from '../../shared/DiscardDialog'
import DateField from '../../shared/DateField'
import SelectPopover from '../../shared/SelectPopover'
import { useDiscardGuard } from '../../shared/useDiscardGuard'
import { hasChanges } from '../../shared/hasChanges'
import { formatRelativeTime } from '../../shared/relativeTime'
import { formatLocalDate } from '../calendar/dateUtils'
import { cleanTag } from '../bookmarks/bookmarkUtils'
import { centsToInput, formatCents, parseAmount, splitEqual } from './money'
import type { ExpenseInput, SaveResult } from './useExpenses'

interface Props {
  expense: Expense | null   // null = gasto nuevo
  people: ExpensePerson[]
  defaultPayer: string | null
  tags: string[]            // ya usadas, para sugerirlas
  onSave: (input: ExpenseInput) => Promise<SaveResult>
  onDelete: () => void
  // Tras un conflicto: reabrir con la versión que hay ahora en el servidor.
  onReload: (current: Expense) => void
  onClose: () => void
}

export default function ExpenseModal({ expense, people, defaultPayer, tags, onSave, onDelete, onReload, onClose }: Props) {
  const [initial] = useState(() => {
    const active = people.filter(p => !p.archived).map(p => p.id)
    return {
      description: expense?.description ?? '',
      tag: expense?.tag ?? '',
      amount: expense ? centsToInput(expense.amount_cents) : '',
      paidBy: expense?.paid_by ?? (defaultPayer && active.includes(defaultPayer) ? defaultPayer : active[0] ?? ''),
      date: expense?.date ?? formatLocalDate(new Date()),
      mode: expense?.split_mode ?? ('equal' as const),
      participants: expense ? expense.shares.map(s => s.person_id) : active,
      // Un texto por persona, para poder compararlo entero al detectar cambios.
      exact: Object.fromEntries((expense?.shares ?? []).map(s => [s.person_id, centsToInput(s.share_cents)])) as Record<string, string>,
    }
  })
  const [description, setDescription] = useState(initial.description)
  const [tag, setTag] = useState(initial.tag)
  // Escondida hasta que se usa: no estorba a quien no quiere etiquetas.
  const [tagOpen, setTagOpen] = useState(() => initial.tag !== '' || tags.length > 0)
  const [amount, setAmount] = useState(initial.amount)
  const [paidBy, setPaidBy] = useState(initial.paidBy)
  const [date, setDate] = useState(initial.date)
  const [mode, setMode] = useState<'equal' | 'exact'>(initial.mode)
  const [participants, setParticipants] = useState<string[]>(initial.participants)
  const [exact, setExact] = useState(initial.exact)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<SaveResult | null>(null)

  const guard = useDiscardGuard(
    hasChanges(
      { ...initial, exact: JSON.stringify(initial.exact) },
      { description, tag, amount, paidBy, date, mode, participants, exact: JSON.stringify(exact) },
    ),
    onClose,
  )
  const sheetRef = useSwipeToDismiss(onClose, guard.holdBack)
  const { requestClose } = guard

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Con un desplegable abierto, Escape es para él.
      if (e.key === 'Escape' && !document.querySelector('.popover-list')) requestClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [requestClose])

  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? '—'
  // Las personas archivadas solo aparecen en los gastos en los que ya estaban.
  const involved = new Set(expense ? [expense.paid_by, ...expense.shares.map(s => s.person_id)] : [])
  const eligible = people.filter(p => !p.archived || involved.has(p.id))

  const cents = parseAmount(amount)
  const preview = new Map(splitEqual(cents ?? 0, participants).map(s => [s.person_id, s.share_cents]))
  const filled = eligible.filter(p => (exact[p.id] ?? '').trim() !== '')
  const shares = filled.map(p => ({ person_id: p.id, share_cents: parseAmount(exact[p.id]) }))
  const badShare = shares.some(s => s.share_cents === null)
  const remaining = (cents ?? 0) - shares.reduce((sum, s) => sum + (s.share_cents ?? 0), 0)

  const descriptionError = !description.trim() ? 'Escribe una descripción' : null
  const amountError = cents === null ? 'Escribe un importe, por ejemplo 12,50' : null
  const splitError = mode === 'equal'
    ? participants.length === 0 ? 'Elige entre quién se reparte'
      : cents !== null && cents < participants.length ? 'El importe es demasiado pequeño para repartirlo' : null
    : badShare ? 'Hay un importe que no es válido'
      : shares.length === 0 ? 'Elige entre quién se reparte'
        : remaining !== 0 ? 'Las partes no suman el importe' : null

  function changeMode(next: 'equal' | 'exact') {
    // Al pasar a importes exactos se parte del reparto igual que se veía.
    if (next === 'exact' && mode === 'equal' && cents !== null) {
      setExact(Object.fromEntries([...preview].map(([id, share]) => [id, centsToInput(share)])))
    }
    setMode(next)
  }

  async function handleSave() {
    setTried(true)
    if (descriptionError || amountError || splitError || cents === null || saving) return
    setSaving(true)
    setFailure(null)
    const base = { description: description.trim(), amount_cents: cents, paid_by: paidBy, date, split_mode: mode, tag }
    const res = await onSave(mode === 'equal'
      ? { ...base, participants }
      : { ...base, shares: shares as { person_id: string; share_cents: number }[] })
    // `timeout` = sin respuesta: queda encolado y se enviará al reconectar.
    if (res.status === 'ok' || res.status === 'timeout') onClose()
    else { setFailure(res); setSaving(false) }
  }

  return (
    <>
      <div className="modal-overlay" onClick={guard.requestClose}>
        <div
          className="modal expense-modal"
          ref={sheetRef}
          role="dialog"
          aria-label={expense ? 'Editar gasto' : 'Nuevo gasto'}
          onClick={e => e.stopPropagation()}
        >
          <div className="modal-drag-handle" />
          <button type="button" className="modal-close" onClick={guard.requestClose} aria-label="Cerrar">×</button>
          <h3>{expense ? 'Editar gasto' : 'Nuevo gasto'}</h3>
          {expense?.last_editor_name && (
            <p className="expense-modal-meta">
              Editado por <strong>{expense.last_editor_name}</strong> · {formatRelativeTime(expense.updated_at)}
            </p>
          )}

          <label htmlFor="expense-description">Descripción</label>
          <input
            id="expense-description"
            className={tried && descriptionError ? 'input-error' : ''}
            value={description}
            maxLength={200}
            placeholder="Cena, gasolina, alquiler…"
            autoFocus={!expense}
            onChange={e => setDescription(e.target.value)}
          />
          {tried && descriptionError && <p className="field-error">{descriptionError}</p>}

          {tagOpen ? (
            <>
              <label htmlFor="expense-tag">Etiqueta (opcional)</label>
              <input
                id="expense-tag"
                value={tag}
                maxLength={30}
                placeholder="comida, transporte…"
                autoCapitalize="none"
                onChange={e => setTag(e.target.value)}
              />
              {tags.length > 0 && (
                <div className="expense-tags" role="group" aria-label="Etiquetas usadas">
                  {tags.slice(0, 8).map(t => (
                    <button key={t} type="button" aria-pressed={cleanTag(tag) === t} onClick={() => setTag(cleanTag(tag) === t ? '' : t)}>#{t}</button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <button type="button" className="btn-ghost expense-tag-add" onClick={() => setTagOpen(true)}>+ Etiqueta</button>
          )}

          <label htmlFor="expense-amount">Importe (€)</label>
          <input
            id="expense-amount"
            className={tried && amountError ? 'input-error' : ''}
            value={amount}
            inputMode="decimal"
            placeholder="0,00"
            onChange={e => setAmount(e.target.value)}
          />
          {tried && amountError && <p className="field-error">{amountError}</p>}

          <div className="expense-modal-row">
            <div>
              <span className="expense-modal-label">Paga</span>
              <SelectPopover
                triggerLabel="Quién paga"
                value={paidBy}
                onChange={setPaidBy}
                options={eligible.map(p => ({ value: p.id, label: p.name }))}
              />
            </div>
            <div>
              <span className="expense-modal-label">Fecha</span>
              <DateField type="date" value={date} onChange={v => { if (v) setDate(v) }} />
            </div>
          </div>

          <span className="expense-modal-label">Reparto</span>
          <div className="expense-mode" role="group" aria-label="Tipo de reparto">
            <button type="button" aria-pressed={mode === 'equal'} onClick={() => changeMode('equal')}>A partes iguales</button>
            <button type="button" aria-pressed={mode === 'exact'} onClick={() => changeMode('exact')}>Importes exactos</button>
          </div>

          <ul className="expense-split">
            {eligible.map(p => (
              <li key={p.id}>
                {mode === 'equal' ? (
                  <label className="expense-split-person">
                    <input
                      type="checkbox"
                      checked={participants.includes(p.id)}
                      onChange={e => setParticipants(e.target.checked
                        ? [...participants, p.id]
                        : participants.filter(id => id !== p.id))}
                    />
                    <span>{p.name}</span>
                    <span className="expense-split-share">
                      {cents !== null && preview.has(p.id) ? formatCents(preview.get(p.id)!) : ''}
                    </span>
                  </label>
                ) : (
                  <label className="expense-split-person">
                    <span>{p.name}</span>
                    <input
                      className="expense-split-input"
                      value={exact[p.id] ?? ''}
                      inputMode="decimal"
                      placeholder="0,00"
                      aria-label={`Parte de ${p.name}`}
                      onChange={e => setExact({ ...exact, [p.id]: e.target.value })}
                    />
                  </label>
                )}
              </li>
            ))}
          </ul>
          {mode === 'exact' && cents !== null && !badShare && (
            <p className={`expense-remaining${remaining === 0 ? ' is-done' : ''}`}>
              {remaining === 0 ? 'Cuadra con el importe'
                : remaining > 0 ? `Falta por repartir ${formatCents(remaining)}`
                  : `Sobran ${formatCents(-remaining)}`}
            </p>
          )}
          {tried && splitError && <p className="field-error">{splitError}</p>}

          {failure && (
            <div className="expense-failure" role="alert">
              {failure.status === 'conflict' && failure.expense ? (
                <>
                  <span>Otra persona cambió este gasto mientras lo editabas (ahora: {nameOf(failure.expense.paid_by)} paga {formatCents(failure.expense.amount_cents)}).</span>
                  <button type="button" className="btn-secondary" onClick={() => onReload(failure.expense!)}>Cargar sus cambios</button>
                </>
              ) : failure.status === 'not-found' ? 'Otra persona eliminó este gasto.'
                : failure.message ?? 'No se pudo guardar el gasto.'}
            </div>
          )}

          <div className="modal-actions modal-actions--stacked">
            <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
            {expense && <button type="button" className="btn-danger" onClick={() => { onDelete(); onClose() }}>Eliminar</button>}
            <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          </div>
        </div>
      </div>
      {guard.confirming && <DiscardDialog onKeepEditing={guard.keepEditing} onDiscard={guard.discard} />}
    </>
  )
}
