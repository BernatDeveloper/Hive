// Order of the module cards, chosen per device and shared by all its rooms.
const KEY = 'moduleOrder'

export function mergeOrder<T extends string>(saved: string | null, all: T[]): T[] {
  let stored: unknown = null
  try { stored = JSON.parse(saved ?? 'null') } catch { /* corrupt data: default order */ }
  const known = Array.isArray(stored) ? all.filter(id => stored.includes(id)) : []
  if (Array.isArray(stored)) known.sort((a, b) => stored.indexOf(a) - stored.indexOf(b))
  return [...known, ...all.filter(id => !known.includes(id))]
}

// Visible ids take, in their new order, the slots visible ids already had.
export function moveVisible<T extends string>(order: T[], visible: T[]): T[] {
  let next = 0
  return order.map(id => visible.includes(id) ? visible[next++] : id)
}

export function loadOrder<T extends string>(all: T[]): T[] {
  try { return mergeOrder(localStorage.getItem(KEY), all) } catch { return all }
}

export function saveOrder(order: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(order)) } catch { /* only a convenience */ }
}
