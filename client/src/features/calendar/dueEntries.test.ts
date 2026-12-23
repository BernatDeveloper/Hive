import { describe, it, expect } from 'vitest'
import type { List, ListItem } from '../../types'
import { dueEntries } from './dueEntries'

const list = (id: string, title: string) => ({ id, title }) as List
const item = (id: string, due_date: string | null, checked = false, list_id = 'l1') =>
  ({ id, list_id, text: `texto ${id}`, due_date, checked }) as ListItem

describe('dueEntries', () => {
  it('solo salen los ítems pendientes con fecha', () => {
    const entries = dueEntries(
      [item('a', '2026-12-24'), item('b', null), item('c', '2026-12-24', true)],
      [list('l1', 'Compra')],
    )
    expect(entries).toEqual([{ id: 'due:a', listId: 'l1', listTitle: 'Compra', text: 'texto a', date: '2026-12-24' }])
  })

  it('ignora un ítem cuya lista no está y tolera un servidor sin due_date', () => {
    const old = { id: 'o', list_id: 'l1', text: 'viejo', checked: false } as ListItem
    expect(dueEntries([item('a', '2026-12-24', false, 'otra'), old], [list('l1', 'Compra')])).toEqual([])
  })
})
