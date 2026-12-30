import { describe, expect, it } from 'vitest'
import { mergeOrder, moveVisible } from './moduleOrder'

const ALL = ['calendar', 'lists', 'notes']

describe('mergeOrder', () => {
  it('uses the default order when nothing is saved', () => {
    expect(mergeOrder(null, ALL)).toEqual(ALL)
  })
  it('keeps the saved order and appends new modules at the end', () => {
    expect(mergeOrder('["notes","calendar"]', ALL)).toEqual(['notes', 'calendar', 'lists'])
  })
  it('drops unknown and duplicated ids', () => {
    expect(mergeOrder('["notes","gone","notes"]', ALL)).toEqual(['notes', 'calendar', 'lists'])
  })
  it('falls back on corrupt data', () => {
    expect(mergeOrder('{', ALL)).toEqual(ALL)
    expect(mergeOrder('{"a":1}', ALL)).toEqual(ALL)
  })
})

describe('moveVisible', () => {
  it('reorders visible modules and leaves hidden ones in their slot', () => {
    expect(moveVisible(['a', 'hidden', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'hidden', 'a', 'b'])
  })
})
