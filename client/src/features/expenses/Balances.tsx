import { useState } from 'react'
import type { Expense, ExpensePerson } from '../../types'
import { useConnection } from '../../socket'
import { computeBalances, suggestTransfers } from './balances'
import type { Transfer } from './balances'
import { formatCents } from './money'
import type { SaveResult } from './useExpenses'

interface Props {
  expenses: Expense[]
  people: ExpensePerson[]
  onSettle: (transfer: Transfer) => Promise<SaveResult>
}

export default function Balances({ expenses, people, onSettle }: Props) {
  // Sin conexión no se salda: el pago quedaría encolado, la sugerencia seguiría
  // a la vista y sería fácil registrarlo dos veces.
  const online = useConnection() === 'connected'
  // La clave incluye el importe: si otra persona salda antes, la confirmación
  // abierta desaparece con la sugerencia.
  const [confirming, setConfirming] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  const balances = computeBalances(expenses)
  const transfers = suggestTransfers(balances)
  const nameOf = (id: string) => people.find(p => p.id === id)?.name ?? '—'
  // Las archivadas solo salen si aún tienen algo pendiente.
  const rows = people.filter(p => !p.archived || (balances.get(p.id) ?? 0) !== 0)

  async function settle(transfer: Transfer) {
    setSending(true)
    await onSettle(transfer) // un rechazo llega por `expense-error`
    setSending(false)
    setConfirming(null)
  }

  return (
    <>
      <h4 className="expenses-day">Saldo de cada persona</h4>
      <ul className="expenses-list">
        {rows.map(p => {
          const cents = balances.get(p.id) ?? 0
          return (
            <li key={p.id} className="expense-balance">
              <span className="expense-balance-name">{p.name}</span>
              <span className={`expense-balance-value${cents > 0 ? ' is-positive' : cents < 0 ? ' is-negative' : ''}`}>
                {cents > 0 ? `Le deben ${formatCents(cents)}` : cents < 0 ? `Debe ${formatCents(-cents)}` : 'En paz'}
              </span>
            </li>
          )
        })}
      </ul>

      <h4 className="expenses-day">Para quedar en paz</h4>
      {transfers.length === 0 ? (
        <p className="expense-settled">No hay nada pendiente.</p>
      ) : (
        <>
          <ul className="expenses-list">
            {transfers.map(t => {
              const key = `${t.from}:${t.to}:${t.cents}`
              return (
                <li key={key} className="expense-transfer">
                  <span className="expense-transfer-text">
                    <strong>{nameOf(t.from)}</strong> paga {formatCents(t.cents)} a <strong>{nameOf(t.to)}</strong>
                  </span>
                  {confirming === key ? (
                    <span className="expense-transfer-actions">
                      <button type="button" className="btn-primary" disabled={sending || !online} onClick={() => settle(t)}>Confirmar</button>
                      <button type="button" className="btn-ghost" disabled={sending} onClick={() => setConfirming(null)}>Cancelar</button>
                    </span>
                  ) : (
                    <button type="button" className="btn-secondary" disabled={sending || !online} onClick={() => setConfirming(key)}>
                      Marcar como pagado
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="expense-settled">
            {online ? 'La app no mueve dinero: solo apunta que el pago se ha hecho.' : 'Sin conexión: no se pueden registrar pagos.'}
          </p>
        </>
      )}
    </>
  )
}
