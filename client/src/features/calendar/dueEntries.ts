import type { List, ListItem } from '../../types'

// Ítem de lista pendiente con fecha límite, tal como se pinta en el calendario.
export interface DueEntry {
  id: string   // con prefijo: no puede chocar con el id de un evento
  listId: string
  listTitle: string
  text: string
  date: string   // YYYY-MM-DD
}

export function dueEntries(items: ListItem[], lists: List[]): DueEntry[] {
  const titles = new Map(lists.map(l => [l.id, l.title]))
  return items.flatMap(item => {
    const listTitle = titles.get(item.list_id)
    if (item.checked || !item.due_date || listTitle === undefined) return []
    return [{ id: `due:${item.id}`, listId: item.list_id, listTitle, text: item.text, date: item.due_date }]
  })
}
