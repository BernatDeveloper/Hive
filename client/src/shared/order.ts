interface Ordered { id: string; position?: number }

// Con un servidor anterior al orden manual no hay `position`: el sort es
// estable y deja el orden en que llegaron.
export function byPosition<T extends Ordered>(items: T[]): T[] {
  return [...items].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
}

export function moveId(ids: string[], id: string, to: number): string[] {
  const rest = ids.filter(other => other !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)
  return rest
}

// Adelanta en el cliente lo que hará el servidor al reordenar: entre los que
// cumplen `inScope`, los ids indicados se reparten los huecos que ya ocupaban.
export function applyOrder<T extends Ordered>(items: T[], ids: string[], inScope: (item: T) => boolean = () => true): T[] {
  const own = byPosition(items.filter(inScope))
  const byId = new Map(own.map(i => [i.id, i]))
  const wanted = ids.filter(id => byId.has(id))
  const moving = new Set(wanted)
  let next = 0
  const positions = new Map(
    own.map(i => moving.has(i.id) ? wanted[next++] : i.id).map((id, index) => [id, index + 1]),
  )
  return items.map(i => positions.has(i.id) ? { ...i, position: positions.get(i.id)! } : i)
}

// Aplica las posiciones que difunde el servidor, sin tocar el resto de campos.
export function applyPositions<T extends Ordered>(items: T[], positions: { id: string; position: number }[]): T[] {
  const byId = new Map(positions.map(p => [p.id, p.position]))
  return items.map(i => byId.has(i.id) ? { ...i, position: byId.get(i.id)! } : i)
}
