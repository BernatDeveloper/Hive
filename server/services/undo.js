import { randomUUID } from 'node:crypto'

// Ventana de "deshacer" para borrados. La fila se elimina de la DB de inmediato
// (los demás clientes la ven desaparecer), pero guardamos una copia unos
// segundos para poder re-insertarla con `undo-delete`.
const UNDO_WINDOW_MS = 12_000
const tombstones = new Map() // token → { room, timer, entry }

// `onExpire` se llama si nadie deshace (p. ej. para liberar el disco).
export function stash(room, entry, onExpire) {
  const token = randomUUID()
  const timer = setTimeout(() => {
    tombstones.delete(token)
    onExpire?.()
  }, UNDO_WINDOW_MS)
  timer.unref?.()
  tombstones.set(token, { room, timer, entry })
  return token
}

// Lo que aún se puede deshacer en una sala.
export function pendingEntries(room) {
  return [...tombstones.values()].filter(t => t.room === room).map(t => t.entry)
}

// De todas las salas.
export function allPendingEntries() {
  return [...tombstones.values()].map(t => t.entry)
}

export function pop(token, room) {
  const t = tombstones.get(token)
  if (!t || t.room !== room) return null
  clearTimeout(t.timer)
  tombstones.delete(token)
  return t.entry
}
