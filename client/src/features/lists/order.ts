import type { ListItem } from '../../types'

// Con un servidor anterior al orden manual no hay `position`: el sort es
// estable y deja el orden en que llegaron.
export function byPosition(items: ListItem[]): ListItem[] {
  return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
}

export function moveId(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter(other => other !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)
  return rest
}

// Adelanta en el cliente lo que hará el servidor con `reorder-list-items`: los
// ids indicados se reparten los huecos que ya ocupaban.
export function applyOrder(items: ListItem[], listId: string, ids: string[]): ListItem[] {
  const own = byPosition(items.filter(i => i.list_id === listId))
  const byId = new Map(own.map(i => [i.id, i]))
  const wanted = ids.filter(id => byId.has(id))
  const moving = new Set(wanted)
  let next = 0
  const positions = new Map(
    own.map(i => moving.has(i.id) ? wanted[next++] : i.id).map((id, index) => [id, index + 1]),
  )
  return items.map(i => positions.has(i.id) ? { ...i, position: positions.get(i.id)! } : i)
}
