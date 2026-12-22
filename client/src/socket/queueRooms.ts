// La cola offline puede tener escrituras de varias salas (se puede cambiar de
// sala sin conexión): cada una solo se envía estando dentro de la suya.
export function roomOf(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { room, name } = payload as { room?: unknown; name?: unknown }
  if (typeof room === 'string') return room
  return typeof name === 'string' ? name : null
}

export function splitByRoom<T extends { payload: unknown }>(items: T[], room: string) {
  return {
    matching: items.filter(item => roomOf(item.payload) === room),
    rest: items.filter(item => roomOf(item.payload) !== room),
  }
}

interface NoteSave { note: { id: string; updated_at?: string } }

// Los guardados de una misma nota se funden en uno: el texto más reciente sobre
// la versión original. Enviados por separado, el servidor aceptaría el primero
// y rechazaría los demás por conflicto.
export function coalesce<T extends { event: string; payload: unknown }>(queue: T[], item: T): T[] {
  if (item.event !== 'update-note') return [...queue, item]
  const incoming = item.payload as NoteSave
  const index = queue.findIndex(q => q.event === item.event && (q.payload as NoteSave).note.id === incoming.note.id)
  if (index === -1) return [...queue, item]
  const { updated_at } = (queue[index].payload as NoteSave).note
  const merged = { ...item, payload: { ...incoming, note: { ...incoming.note, updated_at } } }
  return queue.map((q, i) => (i === index ? merged : q))
}
