import { describe, expect, it } from 'vitest'
import { qrPath } from './qrPath'

const points = (d: string) => [...d.matchAll(/M(\d+) (\d+)/g)].map(m => [Number(m[1]), Number(m[2])])

describe('qrPath', () => {
  const qr = qrPath('https://example.com/#room=Casa')

  it('leaves a 4-module quiet zone on every side', () => {
    for (const [x, y] of points(qr.d)) {
      expect(x).toBeGreaterThanOrEqual(4)
      expect(y).toBeGreaterThanOrEqual(4)
      expect(x).toBeLessThan(qr.size - 4)
      expect(y).toBeLessThan(qr.size - 4)
    }
  })

  it('draws the top-left finder pattern', () => {
    const dark = new Set(points(qr.d).map(p => p.join()))
    for (let i = 4; i < 11; i++) expect(dark.has(`${i},4`)).toBe(true)
    expect(dark.has('5,5')).toBe(false)
  })

  it('grows with longer room names', () => {
    expect(qrPath(`https://example.com/#room=${'%C3%B1'.repeat(60)}`).size).toBeGreaterThan(qr.size)
  })
})
