import type { ExpenseRecurrence } from '../../types'
import { formatCents } from './money'
import { FREQUENCY_LABELS } from './recurrence'

const shortDay = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

interface Props {
  recurrences: ExpenseRecurrence[]
  onOpen: (recurrence: ExpenseRecurrence) => void
}

export default function RecurrenceList({ recurrences, onOpen }: Props) {
  return (
    <section className="expense-repeating">
      <h4 className="expenses-day">Se repiten</h4>
      <ul className="expenses-list">
        {recurrences.map(r => (
          <li key={r.id}>
            <button type="button" className={`expense-row${r.paused ? ' is-paused' : ''}`} onClick={() => onOpen(r)}>
              <span className="expense-row-main">
                <span className="expense-row-title">{r.description}</span>
                <span className="expense-row-detail">
                  {FREQUENCY_LABELS[r.frequency]} · {r.paused ? 'En pausa' : `próximo ${shortDay.format(new Date(`${r.next_date}T00:00:00Z`))}`}
                </span>
              </span>
              <span className="expense-row-amount">{formatCents(r.amount_cents)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
