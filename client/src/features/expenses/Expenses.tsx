import { useState } from 'react'
import './expenses.css'
import type { Expense, ExpenseAccount, ExpensePerson, ExpenseRecurrence } from '../../types'
import ExpenseModal from './ExpenseModal'
import PeopleModal from './PeopleModal'
import PaymentModal from './PaymentModal'
import Balances from './Balances'
import Summary from './Summary'
import { usedTags } from './summary'
import AccountList from './AccountList'
import RecurrenceList from './RecurrenceList'
import AccountModal from './AccountModal'
import { deleteBlocker, lockedPeople, summarizeAccount } from './accounts'
import { formatCents } from './money'
import { formatLocalDate } from '../calendar/dateUtils'
import type { AccountChanges, ExpenseInput, RecurrenceChanges, SaveResult } from './useExpenses'
import { useBackLayer, BACK_LEVEL } from '../../shared/useBackLayer'

interface Props {
  room: string
  expenses: Expense[]
  people: ExpensePerson[]
  accounts: ExpenseAccount[] | null   // null = servidor sin cuentas
  roomMembers: { name: string }[]
  recurrences: ExpenseRecurrence[] | null   // null = servidor sin repeticiones
  onUpdateRecurrence: (id: string, updatedAt: string, changes: RecurrenceChanges) => Promise<SaveResult>
  onDeleteRecurrence: (id: string) => void
  onCreateAccount: (name: string, personIds: string[]) => Promise<SaveResult>
  onUpdateAccount: (id: string, changes: AccountChanges) => Promise<SaveResult>
  onDeleteAccount: (id: string) => void
  error: string | null
  onClearError: () => void
  onCreate: (input: ExpenseInput) => Promise<SaveResult>
  onUpdate: (id: string, updatedAt: string, input: ExpenseInput) => Promise<SaveResult>
  onDelete: (id: string) => void
  onAddPerson: (name: string) => Promise<SaveResult>
  onUpdatePerson: (id: string, changes: { name?: string; archived?: boolean }) => Promise<SaveResult>
  onDeletePerson?: (id: string) => Promise<SaveResult>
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

export default function Expenses({ room, expenses: allExpenses, people: allPeople, accounts, roomMembers, recurrences, onUpdateRecurrence, onDeleteRecurrence, onCreateAccount, onUpdateAccount, onDeleteAccount, error, onClearError, onCreate, onUpdate, onDelete, onAddPerson, onUpdatePerson, onDeletePerson }: Props) {
  const [open, setOpen] = useState<Expense | 'new' | null>(null)
  const [editingRecurrence, setEditingRecurrence] = useState<ExpenseRecurrence | null>(null)
  const [showPeople, setShowPeople] = useState(false)
  const [view, setView] = useState<'list' | 'balances' | 'summary'>('list')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [editingAccount, setEditingAccount] = useState<ExpenseAccount | 'new' | null>(null)

  // Si otra persona borra la cuenta abierta, se vuelve a la lista.
  const account = accounts?.find(a => a.id === accountId) ?? null
  // Se olvida también lo abierto: si deshacen el borrado, no debe reaparecer solo.
  if (accountId !== null && account === null) {
    setAccountId(null)
    setOpen(null)
    setView('list')
  }
  const inList = accounts !== null && account === null
  const expenses = account ? allExpenses.filter(e => e.account_id === account.id) : allExpenses
  const people = account ? allPeople.filter(p => account.person_ids.includes(p.id)) : allPeople
  const repeating = (recurrences ?? []).filter(r => !account || r.account_id === account.id)
  const hasPeople = people.some(p => !p.archived)
  const nameOf = (id: string) => allPeople.find(p => p.id === id)?.name ?? '—'

  const days: { date: string; items: Expense[] }[] = []
  for (const e of expenses) {
    const last = days[days.length - 1]
    if (last?.date === e.date) last.items.push(e)
    else days.push({ date: e.date, items: [e] })
  }

  const inAccount = (input: ExpenseInput): ExpenseInput => account ? { ...input, account_id: account.id } : input

  function save(input: ExpenseInput) {
    writePayer(room, input.paid_by)
    return open && open !== 'new' ? onUpdate(open.id, open.updated_at, inAccount(input)) : onCreate(inAccount(input))
  }

  function openAccount(id: string | null) {
    setAccountId(id)
    setOpen(null)
    setView('list')
    onClearError()
  }

  useBackLayer(account !== null, BACK_LEVEL.panel, () => openAccount(null))

  return (
    <div className="expenses">
      {inList ? (
        <div className="expenses-bar">
          <button type="button" className="btn-secondary" onClick={() => setShowPeople(true)}>
            Personas · {allPeople.filter(p => !p.archived).length}
          </button>
          <button type="button" className="btn-primary" onClick={() => setEditingAccount('new')}>Nueva cuenta</button>
        </div>
      ) : account ? (
        <>
          <div className="expenses-bar expenses-account-head">
            <button type="button" className="btn-ghost" onClick={() => openAccount(null)}>← Cuentas</button>
            <h3>{account.name}</h3>
            <button type="button" className="btn-secondary" onClick={() => setEditingAccount(account)}>Editar</button>
          </div>
          <div className="expenses-bar expenses-account-actions">
            {account.closed
              ? <p className="expense-settled">Cuenta cerrada: no admite gastos nuevos.</p>
              : <button type="button" className="btn-primary" disabled={!hasPeople} onClick={() => setOpen('new')}>Añadir gasto</button>}
          </div>
        </>
      ) : (
        <div className="expenses-bar">
          <button type="button" className="btn-secondary" onClick={() => setShowPeople(true)}>
            Personas · {allPeople.filter(p => !p.archived).length}
          </button>
          <button type="button" className="btn-primary" disabled={!hasPeople} onClick={() => setOpen('new')}>
            Añadir gasto
          </button>
        </div>
      )}

      {!inList && hasPeople && (
        <div className="expenses-views" role="group" aria-label="Vista">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>Gastos</button>
          <button type="button" aria-pressed={view === 'balances'} onClick={() => setView('balances')}>Saldos</button>
          <button type="button" aria-pressed={view === 'summary'} onClick={() => setView('summary')}>Resumen</button>
        </div>
      )}
      {inList && (allExpenses.length > 0 || view === 'summary') && (
        <div className="expenses-views" role="group" aria-label="Vista">
          <button type="button" aria-pressed={view !== 'summary'} onClick={() => setView('list')}>Cuentas</button>
          <button type="button" aria-pressed={view === 'summary'} onClick={() => setView('summary')}>Resumen</button>
        </div>
      )}

      {error && (
        <div className="expenses-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-ghost" onClick={onClearError}>Cerrar</button>
        </div>
      )}

      <div className="expenses-scroll">
        {inList && view !== 'summary' && (
          <AccountList
            accounts={accounts}
            expenses={allExpenses}
            people={allPeople}
            onOpen={openAccount}
            onNew={() => setEditingAccount('new')}
          />
        )}
        {!inList && !hasPeople && !account && (
          <div className="expenses-empty">
            <p>Para apuntar gastos, añade primero a las personas entre las que se reparten.</p>
            <button type="button" className="btn-primary" onClick={() => setShowPeople(true)}>Añadir personas</button>
          </div>
        )}
        {view === 'summary' && (inList || hasPeople) && (
          // En la lista de cuentas suma todas; dentro de una, solo la suya.
          <Summary key={accountId ?? 'all'} expenses={expenses} people={people} />
        )}
        {!inList && view === 'balances' && (
          <Balances
            expenses={expenses}
            people={people}
            onSettle={({ from, to, cents }) => onCreate(inAccount({
              kind: 'payment', description: '', amount_cents: cents, paid_by: from,
              date: formatLocalDate(new Date()), split_mode: 'exact', shares: [{ person_id: to, share_cents: cents }],
            }))}
          />
        )}

        {!inList && view === 'list' && repeating.length > 0 && (
          <RecurrenceList recurrences={repeating} onOpen={setEditingRecurrence} />
        )}

        {!inList && view === 'list' && (hasPeople || account) && expenses.length === 0 && (
          <div className="expenses-empty"><p>Todavía no hay gastos.</p></div>
        )}

        {!inList && view === 'list' && days.map(day => (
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
                          : `Paga ${nameOf(e.paid_by)} · ${e.shares.length === 1 ? `para ${nameOf(e.shares[0].person_id)}` : `entre ${e.shares.length}`}${e.tag ? ` · #${e.tag}` : ''}`}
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

      {!inList && open && (open === 'new' || open.kind === 'expense') && (
        <ExpenseModal
          canRepeat={recurrences !== null}
          // La clave reinicia el formulario al cargar la versión del servidor.
          key={open === 'new' ? 'new' : `${open.id}:${open.updated_at}`}
          expense={open === 'new' ? null : open}
          people={people}
          defaultPayer={readPayer(room)}
          tags={usedTags(allExpenses)}
          onSave={save}
          onDelete={() => { if (open !== 'new') onDelete(open.id) }}
          onReload={setOpen}
          onClose={() => setOpen(null)}
        />
      )}

      {/* Los pagos para saldar no se editan: solo se pueden borrar. */}
      {!inList && open && open !== 'new' && open.kind === 'payment' && (
        <PaymentModal
          title={`${nameOf(open.paid_by)} pagó ${formatCents(open.amount_cents)} a ${nameOf(open.shares[0]?.person_id)}`}
          onDelete={() => { onDelete(open.id); setOpen(null) }}
          onClose={() => setOpen(null)}
        />
      )}

      {editingRecurrence && (
        <ExpenseModal
          key={editingRecurrence.id}
          expense={null}
          recurrence={editingRecurrence}
          people={people}
          defaultPayer={null}
          tags={usedTags(allExpenses)}
          onSave={onCreate}
          onSaveRecurrence={changes => onUpdateRecurrence(editingRecurrence.id, editingRecurrence.updated_at, changes)}
          onDelete={() => onDeleteRecurrence(editingRecurrence.id)}
          onReload={() => {}}
          onClose={() => setEditingRecurrence(null)}
        />
      )}

      {editingAccount && (
        <AccountModal
          account={editingAccount === 'new' ? null : editingAccount}
          people={allPeople}
          locked={editingAccount === 'new' ? new Set() : lockedPeople(allExpenses, editingAccount)}
          expenseCount={editingAccount === 'new' ? 0 : summarizeAccount(allExpenses, editingAccount.id).count}
          roomMembers={roomMembers}
          onAddPerson={onAddPerson}
          onCreate={onCreateAccount}
          onUpdate={onUpdateAccount}
          onDelete={onDeleteAccount}
          onSaved={saved => { if (editingAccount === 'new') openAccount(saved.id) }}
          onClose={() => setEditingAccount(null)}
        />
      )}

      {showPeople && (
        <PeopleModal
          people={allPeople}
          onAdd={onAddPerson}
          onUpdate={onUpdatePerson}
          onDelete={onDeletePerson}
          blockerOf={person => deleteBlocker(person, roomMembers, allExpenses, recurrences ?? [], accounts ?? [])}
          onClose={() => setShowPeople(false)}
        />
      )}
    </div>
  )
}
