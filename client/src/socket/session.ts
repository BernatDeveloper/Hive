// Qué se recuerda de una sala para volver a entrar. Lo normal es el token de
// sesión; la contraseña solo queda si el dato es de una versión anterior (hasta
// la primera entrada) o si el servidor aún no sabe dar tokens (cliente y
// servidor se despliegan por separado).
export type RememberedRoom =
  | { name: string; token: string }
  | { name: string; password: string }

export function parseRememberedRoom(raw: string | null): RememberedRoom | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed?.name !== 'string') return null
    if (typeof parsed.token === 'string') return { name: parsed.name, token: parsed.token }
    if (typeof parsed.password === 'string') return { name: parsed.name, password: parsed.password }
  } catch { /* JSON corrupto */ }
  return null
}

// Tras un `access-granted`: `sent` es con lo que se entró.
export function toRemembered(sent: RememberedRoom, sessionToken: string | undefined): RememberedRoom {
  return sessionToken ? { name: sent.name, token: sessionToken } : sent
}

// Otra pestaña de este dispositivo ha guardado credenciales nuevas de la misma
// sala (p. ej. ha cambiado la contraseña): hay que entrar con esas, no salir.
export function wasReplaced(current: RememberedRoom | null, stored: RememberedRoom | null): boolean {
  if (!current || !stored || current.name !== stored.name) return false
  return JSON.stringify(current) !== JSON.stringify(stored)
}

export interface SavedRooms {
  rooms: RememberedRoom[]
  last: string | null // la que se abre sola al arrancar
}

// `legacy` es la sala única que guardaban las versiones anteriores.
export function parseSavedRooms(raw: string | null, legacy: string | null): SavedRooms {
  if (raw === null) {
    const room = parseRememberedRoom(legacy)
    return { rooms: room ? [room] : [], last: room?.name ?? null }
  }
  try {
    const parsed = JSON.parse(raw)
    const rooms = (Array.isArray(parsed?.rooms) ? parsed.rooms : [])
      .map((entry: unknown) => parseRememberedRoom(JSON.stringify(entry)))
      .filter((room: RememberedRoom | null): room is RememberedRoom => room !== null)
    const last = rooms.some((room: RememberedRoom) => room.name === parsed?.last) ? parsed.last : null
    return { rooms, last }
  } catch {
    return { rooms: [], last: null }
  }
}

export function upsertRoom(saved: SavedRooms, room: RememberedRoom): SavedRooms {
  const known = saved.rooms.some(r => r.name === room.name)
  const rooms = known ? saved.rooms.map(r => (r.name === room.name ? room : r)) : [...saved.rooms, room]
  return { rooms, last: room.name }
}

export function removeRoom(saved: SavedRooms, name: string): SavedRooms {
  return { rooms: saved.rooms.filter(r => r.name !== name), last: saved.last === name ? null : saved.last }
}
