import { describe, it, expect } from 'vitest'
import { parseAmount, centsToInput, splitEqual, MAX_CENTS } from './money'

describe('parseAmount', () => {
  it('acepta coma o punto decimal', () => {
    expect(parseAmount('12,5')).toBe(1250)
    expect(parseAmount('12.5')).toBe(1250)
    expect(parseAmount('12,05')).toBe(1205)
    expect(parseAmount(' 7 € ')).toBe(700)
    expect(parseAmount('1.234,50')).toBe(123450)
  })

  it('no pierde céntimos por coma flotante', () => {
    expect(parseAmount('0,29')).toBe(29)
    expect(parseAmount('1,15')).toBe(115)
  })

  it('rechaza lo que no es un importe positivo o es ambiguo', () => {
    for (const bad of ['', '0', '0,00', '-3', 'abc', '1,234', '1.234', '12,', '1e3']) {
      expect(parseAmount(bad), bad).toBeNull()
    }
    expect(parseAmount(String(MAX_CENTS))).toBeNull()
  })
})

describe('splitEqual', () => {
  it('reparte los céntimos sobrantes a las primeras personas por id', () => {
    expect(splitEqual(1000, ['c', 'a', 'b'])).toEqual([
      { person_id: 'a', share_cents: 334 },
      { person_id: 'b', share_cents: 333 },
      { person_id: 'c', share_cents: 333 },
    ])
  })

  it('sin personas no reparte', () => {
    expect(splitEqual(1000, [])).toEqual([])
  })
})

it('centsToInput usa coma', () => {
  expect(centsToInput(1250)).toBe('12,50')
})
