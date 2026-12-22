import { useState } from 'react'
import type { Expense, ExpensePerson } from '../../types'
import { formatLocalDate } from '../calendar/dateUtils'
import { formatCents } from './money'
import { monthsOf, periodTotal, shiftPeriod, totalsByPerson, totalsByTag } from './summary'

interface Props {
  expenses: Expense[]
  people: ExpensePerson[]
}

const utc = (period: string) => new Date(`${period}-01T00:00:00Z`)
const monthYear = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthName = new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'UTC' })
const label = (period: string) => period.length === 4 ? period : monthYear.format(utc(period))

export default function Summary({ expenses, people }: Props) {
  const [period, setPeriod] = useState(() => formatLocalDate(new Date()).slice(0, 7))
  const byMonth = period.length === 7
  const year = period.slice(0, 4)

  const total = periodTotal(expenses, period)
  const previous = shiftPeriod(period, -1)
  const previousTotal = periodTotal(expenses, previous)
  const difference = total - previousTotal
  const comparison = previousTotal === 0
    ? `Sin gastos en ${label(previous)}`
    : difference === 0
      ? `Igual que en ${label(previous)}`
      : `${formatCents(Math.abs(difference))} ${difference > 0 ? 'más' : 'menos'} que en ${label(previous)}`

  const months = monthsOf(year).map(m => ({ month: m, cents: periodTotal(expenses, m) }))
  const highest = Math.max(...months.map(m => m.cents))

  const totals = totalsByPerson(expenses, period)
  const rows = people.filter(p => totals.has(p.id))

  const tags = totalsByTag(expenses, period)

  function setUnit(monthly: boolean) {
    if (monthly === byMonth) return
    const today = formatLocalDate(new Date())
    // Al pasar de año a mes: el mes actual si es este año; si no, enero.
    setPeriod(monthly ? (today.startsWith(period) ? today.slice(0, 7) : `${period}-01`) : year)
  }

  return (
    <>
      <div className="expense-mode expense-summary-unit" role="group" aria-label="Periodo">
        <button type="button" aria-pressed={byMonth} onClick={() => setUnit(true)}>Mes</button>
        <button type="button" aria-pressed={!byMonth} onClick={() => setUnit(false)}>Año</button>
      </div>

      <div className="expense-period">
        <button type="button" className="btn-ghost" aria-label="Anterior" onClick={() => setPeriod(previous)}>‹</button>
        <h4>{label(period)}</h4>
        <button type="button" className="btn-ghost" aria-label="Siguiente" onClick={() => setPeriod(shiftPeriod(period, 1))}>›</button>
      </div>

      <p className="expense-summary-total">{formatCents(total)}</p>
      <p className="expense-summary-comparison">{comparison}</p>

      <div className="expense-bars" role="group" aria-label={`Gasto por mes en ${year}`}>
        {months.map(m => (
          <button
            key={m.month}
            type="button"
            aria-pressed={m.month === period}
            aria-label={`${monthName.format(utc(m.month))}: ${formatCents(m.cents)}`}
            onClick={() => setPeriod(m.month)}
          >
            <span className="expense-bar-track">
              <span className="expense-bar" style={{ height: highest ? `${m.cents / highest * 100}%` : 0 }} />
            </span>
            <span aria-hidden="true">{monthName.format(utc(m.month)).charAt(0).toUpperCase()}</span>
          </button>
        ))}
      </div>

      {tags.some(t => t.tag !== null) && (
        <>
          <h4 className="expenses-day">Por etiqueta</h4>
          <ul className="expenses-list">
            {tags.map(t => (
              <li key={t.tag ?? ''} className="expense-balance">
                <span className="expense-balance-name">{t.tag === null ? 'Sin etiqueta' : `#${t.tag}`}</span>
                <span className="expense-balance-value">{formatCents(t.cents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {rows.length > 0 && (
        <>
          <h4 className="expenses-day">Por persona</h4>
          <ul className="expenses-list">
            {rows.map(p => (
              <li key={p.id} className="expense-balance">
                <span className="expense-balance-name">{p.name}</span>
                <span className="expense-summary-person">
                  <span>Pagó {formatCents(totals.get(p.id)!.paid)}</span>
                  <span>Le toca {formatCents(totals.get(p.id)!.share)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
