import { describe, it, expect } from 'vitest'
import { computeBalances, suggestTransfers } from './balances'
import { splitEqual } from './money'

const expense = (paid_by: string, amount_cents: number, ids: string[]) =>
  ({ paid_by, amount_cents, shares: splitEqual(amount_cents, ids) })
const payment = ({ from, to, cents }: { from: string; to: string; cents: number }) =>
  ({ paid_by: from, amount_cents: cents, shares: [{ person_id: to, share_cents: cents }] })

describe('computeBalances', () => {
  it('reparte lo pagado entre los participantes', () => {
    const balances = computeBalances([expense('a', 1000, ['a', 'b', 'c'])])
    expect(Object.fromEntries(balances)).toEqual({ a: 666, b: -333, c: -333 })
  })

  it('un pago reduce la deuda', () => {
    const balances = computeBalances([expense('a', 1000, ['a', 'b']), payment({ from: 'b', to: 'a', cents: 200 })])
    expect(Object.fromEntries(balances)).toEqual({ a: 300, b: -300 })
  })
})

describe('suggestTransfers', () => {
  it('sin deudas no sugiere nada', () => {
    expect(suggestTransfers(new Map([['a', 0]]))).toEqual([])
  })

  it('en salas aleatorias: suman 0, como mucho n−1 pagos y todos quedan en paz', () => {
    let seed = 42
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
    for (let run = 0; run < 200; run++) {
      const ids = Array.from({ length: 2 + random(8) }, (_, i) => `p${i}`)
      const expenses = Array.from({ length: 1 + random(12) }, () => {
        const among = ids.filter(() => random(2) === 0)
        return expense(ids[random(ids.length)], 100 + random(100_000), among.length ? among : ids)
      })
      const balances = computeBalances(expenses)
      expect([...balances.values()].reduce((a, b) => a + b, 0)).toBe(0)

      const transfers = suggestTransfers(balances)
      const owing = [...balances.values()].filter(v => v !== 0).length
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, owing - 1))
      expect(transfers.every(t => t.cents > 0 && t.from !== t.to)).toBe(true)

      const after = computeBalances([...expenses, ...transfers.map(payment)])
      expect([...after.values()].every(v => v === 0)).toBe(true)
    }
  })
})
