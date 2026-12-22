import { describe, expect, it } from 'vitest'
import { nextOccurrence } from './recurrence'

describe('nextOccurrence', () => {
  it('conserva el día y cae al último en meses cortos', () => {
    expect(nextOccurrence('2026-01-31', '2026-01-31', 'monthly')).toBe('2026-02-28')
    expect(nextOccurrence('2026-01-31', '2026-02-28', 'monthly')).toBe('2026-03-31')
    expect(nextOccurrence('2026-12-05', '2026-12-05', 'monthly')).toBe('2027-01-05')
    expect(nextOccurrence('2028-02-29', '2028-02-29', 'yearly')).toBe('2029-02-28')
  })
})
