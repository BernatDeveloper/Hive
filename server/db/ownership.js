import { db } from './connection.js'

// Autenticarse en una sala solo da permiso sobre SUS filas. Todo handler que
// reciba un id del cliente comprueba antes a qué sala pertenece.
// Lista cerrada: el nombre de tabla se interpola en el SQL.
const TABLES = new Set(['event', 'list', 'list_item', 'note', 'bookmark', 'menu', 'file'])

export function belongsToRoom(table, id, room) {
  if (!TABLES.has(table)) throw new Error(`tabla desconocida: ${table}`)
  return Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND room = ?`).get(id, room))
}
