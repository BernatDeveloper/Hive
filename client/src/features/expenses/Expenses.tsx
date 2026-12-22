import { useState } from 'react'
import './expenses.css'
import type { Expense, ExpensePerson } from '../../types'
import ExpenseModal from './ExpenseModal'
import PeopleModal from './PeopleModal'
import PaymentModal from './PaymentModal'
import Balances from './Balances'
import { formatCents } from './money'
import { formatLocalDate } from '../calendar/dateUtils'
import type { ExpenseInput, SaveResult } from './useExpenses'

interface Props {
  room: string
  expenses: Expense[]
  people: ExpensePerson[]
  error: string | null
  onClearError: () => void
  onCreate: (input: ExpenseInput) => Promise<SaveResult>
  onUpdate: (id: string, updatedAt: string, input: ExpenseInput) => Promise<SaveResult>
  onDelete: (id: string) => void
  onAddPerson: (name: string) => Promise<SaveResult>
  onUpdatePerson: (id: string, changes: { name?: string; archived?: boolean }) => Promise<SaveResult>
}

const dayLabel = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

// Último pagador usado en este dispositivo, por sala (preselección del alta).
const payerKey = (room: string) => `lastPayer:${room}`
function readPayer(room: string): string | null {
  try { return localStorage.getItem(payerKey(room)) } catch { return null }
}
function writePayer(room: string, id: string) {
  try { localStorage.setItem(payerKey(room), id) } catch { /* solo es una comodidad */ }
}

export default function Expenses({ room, expenses, people, error, onClearError, onCreate, onUpdate, onDelete, onAddPerson, onUpdatePerson }: Props) {
  const [open, setOpen] = useState<Expense | 'new' | null>(null)
  const [showPeople, setShowPeople] = useState(false)
  const [view, setView] = useState<'list' | 'balances'>('list')
  const hasPeople = people.some(p => !p.archived)
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? '—'

  const days: { date: string; items: Expense[] }[] = []
  for (const e of expenses) {
    const last = days[days.length - 1]
    if (last?.date === e.date) last.items.push(e)
    else days.push({ date: e.date, items: [e] })
  }

  function save(input: ExpenseInput) {
    writePayer(room, input.paid_by)
    return open && open !== 'new' ? onUpdate(open.id, open.updated_at, input) : onCreate(input)
  }

  return (
    <div className="expenses">
      <div className="expenses-bar">
        <button type="button" className="btn-secondary" onClick={() => setShowPeople(true)}>
          Personas · {people.filter(p => !p.archived).length}
        </button>
        <button type="button" className="btn-primary" disabled={!hasPeople} onClick={() => setOpen('new')}>
          Añadir gasto
        </button>
      </div>

      {hasPeople && (
        <div className="expenses-views" role="group" aria-label="Vista">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Gastos</button>
          <button type="button" aria-pressed={view === 'balances'} onClick={() => setView('balances')}>Saldos</button>
        </div>
      )}

      {error && (
        <div className="expenses-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={onClearError}>Cerrar</button>
        </div>
      )}

      <div className="expenses-scroll">
        {!hasPeople && (
          <div className="expenses-empty">
            <p>Para apuntar gastos, añade primero a las personas entre las que se reparten.</p>
            <button type="button" className="btn-primary" onClick={() => setShowPeople(true)}>Añadir personas</button>
          </div>
        )}
        {view === 'balances' && (
          <Balances
            expenses={expenses}
            people={people}
            onSettle={({ from, to, cents }) => onCreate({
              kind: 'payment', description: '', amount_cents: cents, paid_by: from,
              date: formatLocalDate(new Date()), split_mode: 'exact', shares: [{ person_id: to, share_cents: cents }],
            })}
          />
        )}

        {view === 'list' && hasPeople && expenses.length === 0 && (
          <div className="expenses-empty"><p>Todavía no hay gastos.</p></div>
        )}

        {view === 'list' && days.map(day => (
          <section key={day.date}>
            <h4 className="expenses-day">{dayLabel.format(new Date(`${day.date}T00:00:00Z`))}</h4>
            <ul className="expenses-list">
              {day.items.map(e => (
                <li key={e.id}>
                  <button type="button" className="expense-row" onClick={() => setOpen(e)}>
                    <span className="expense-row-main">
                      <span className="expense-row-title">
                        {e.kind === 'payment' ? `${nameOf(e.paid_by)} → ${nameOf(e.shares[0]?.person_id)}` : e.description}
                      </span>
                      <span className="expense-row-detail">
                        {e.kind === 'payment' ? 'Pago'
                          : `Paga ${nameOf(e.paid_by)} · ${e.shares.length === 1 ? `para ${nameOf(e.shares[0].person_id)}` : `entre ${e.shares.length}`}`}
                      </span>
                    </span>
                    <span className="expense-row-amount">{formatCents(e.amount_cents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {open && (open === 'new' || open.kind === 'expense') && (
        <ExpenseModal
          // La clave reinicia el formulario al cargar la versión del servidor.
          key={open === 'new' ? 'new' : `${open.id}:${open.updated_at}`}
          expense={open === 'new' ? null : open}
          people={people}
          defaultPayer={readPayer(room)}
          onSave={save}
          onDelete={() => { if (open !== 'new') onDelete(open.id) }}
          onReload={setOpen}
          onClose={() => setOpen(null)}
        />
      )}

      {/* Los pagos para saldar no se editan: solo se pueden borrar. */}
      {open && open !== 'new' && open.kind === 'payment' && (
        <PaymentModal
          title={`${nameOf(open.paid_by)} pagó ${formatCents(open.amount_cents)} a ${nameOf(open.shares[0]?.person_id)}`}
          onDelete={() => { onDelete(open.id); setOpen(null) }}
          onClose={() => setOpen(null)}
        />
      )}

      {showPeople && (
        <PeopleModal people={people} onAdd={onAddPerson} onUpdate={onUpdatePerson} onClose={() => setShowPeople(false)} />
      )}
    </div>
  )
}
