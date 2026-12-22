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
