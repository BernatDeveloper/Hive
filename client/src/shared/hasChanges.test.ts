import { describe, expect, it } from 'vitest'
import { hasChanges } from './hasChanges'

const initial = { title: 'Cena', color: null as string | null, tags: ['a', 'b'] }

describe('hasChanges', () => {
  it('sin cambios, aunque el array sea otro objeto', () => {
    expect(hasChanges(initial, { ...initial, tags: ['a', 'b'] })).toBe(false)
  })
  it('detecta un campo cambiado', () => {
    expect(hasChanges(initial, { ...initial, title: 'Comida' })).toBe(true)
    expect(hasChanges(initial, { ...initial, color: '#ffffff' })).toBe(true)
  })
  it('detecta etiquetas añadidas, quitadas o reordenadas', () => {
    expect(hasChanges(initial, { ...initial, tags: ['a', 'b', 'c'] })).toBe(true)
    expect(hasChanges(initial, { ...initial, tags: ['a'] })).toBe(true)
    expect(hasChanges(initial, { ...initial, tags: ['b', 'a'] })).toBe(true)
  })
})
