import { describe, expect, test } from 'vitest'
import type { ListItem } from '../types'
import { applyOrder, byPosition, moveId } from './order'

const item = (id: string, position: number, list_id = 'l'): ListItem =>
  ({ id, list_id, room: 'r', text: id, checked: false, position, due_date: null })
const ids = (items: ListItem[]) => byPosition(items).map(i => i.id)

describe('order', () => {
  test('moveId lleva un id a otro índice sin salirse de la lista', () => {
    expect(moveId(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(moveId(['a', 'b', 'c'], 'a', 9)).toEqual(['b', 'c', 'a'])
    expect(moveId(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
  })

  test('applyOrder reparte los huecos, como el servidor', () => {
    const items = [item('a', 1), item('hecho', 2), item('c', 3), item('otra', 1, 'l2')]
    const next = applyOrder(items, ['c', 'a'], i => i.list_id === 'l')
    expect(ids(next.filter(i => i.list_id === 'l'))).toEqual(['c', 'hecho', 'a'])
    expect(next.find(i => i.id === 'otra')!.position).toBe(1)
  })
})
