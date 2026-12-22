import type { Expense, ExpenseAccount, ExpensePerson } from '../../types'
import { memberNames, summarizeAccount } from './accounts'
import { formatCents } from './money'

interface Props {
  accounts: ExpenseAccount[]
  expenses: Expense[]
  people: ExpensePerson[]
  onOpen: (id: string) => void
  onNew: () => void
}

export default function AccountList({ accounts, expenses, people, onOpen, onNew }: Props) {
  // En el orden en que se añadieron a la sala.
  const namesOf = (ids: string[]) => people.filter(p => ids.includes(p.id)).map(p => p.name)
  // Las más recientes primero.
  const sorted = [...accounts].sort((a, b) => b.created_at.localeCompare(a.created_at))

  const rows = (list: ExpenseAccount[]) => (
    <ul className="expenses-list">
      {list.map(account => {
        const { total, count, settled } = summarizeAccount(expenses, account.id)
        return (
          <li key={account.id}>
            <button type="button" className="expense-row" onClick={() => onOpen(account.id)}>
              <span className="expense-row-main">
                <span className="expense-row-title">{account.name}</span>
                <span className="expense-row-detail">{memberNames(namesOf(account.person_ids))}</span>
              </span>
              <span className="expense-account-figures">
                <span className="expense-row-amount">{formatCents(total)}</span>
                <span className={`expense-row-detail${count > 0 && !settled ? ' is-pending' : ''}`}>
                  {count === 0 ? 'Sin gastos' : settled ? 'Saldada' : 'Pendiente'}
                </span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  const open = sorted.filter(a => !a.closed)
  const closed = sorted.filter(a => a.closed)

  if (accounts.length === 0) {
    return (
      <div className="expenses-empty">
        <p>Crea una cuenta para cada cosa que quieras repartir: una cena, un viaje, un regalo, el piso…</p>
        <button type="button" className="btn-primary" onClick={onNew}>Nueva cuenta</button>
      </div>
    )
  }

  return (
    <>
      {open.length > 0 && <div className="expenses-section">{rows(open)}</div>}
      {closed.length > 0 && (
        <>
          <h4 className="expenses-day">Cerradas</h4>
          {rows(closed)}
        </>
      )}
    </>
  )
}
