import { createHash, randomBytes } from 'node:crypto'
import { db } from './connection.js'

// Sesiones de sala: un token aleatorio por dispositivo para no tener que
// guardar la contraseña en el navegador. No caducan: duran hasta "Salir de la
// sala" o hasta que se borra la sala (ON DELETE CASCADE).
// El token tiene 256 bits de azar, así que basta SHA-256 (no hace falta scrypt):
// en la base de datos solo queda el hash.
const hashToken = token => createHash('sha256').update(token).digest('hex')

// Devuelve el token en claro, la única vez que existe en el servidor. Si el
// dispositivo ya tenía sesión en la sala, la sustituye.
export function createSession(room, deviceId) {
  const token = randomBytes(32).toString('base64url')
  const now = new Date().toISOString()
  db.transaction(() => {
    if (deviceId) db.prepare('DELETE FROM room_session WHERE room = ? AND device_id = ?').run(room, deviceId)
    db.prepare(
      'INSERT INTO room_session (token_hash, room, device_id, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)'
    ).run(hashToken(token), room, deviceId, now, now)
  })()
  return token
}

// true si el token abre esa sala (y anota el uso).
export function useSession(room, token) {
  const info = db.prepare('UPDATE room_session SET last_used_at = ? WHERE token_hash = ? AND room = ?')
    .run(new Date().toISOString(), hashToken(token), room)
  return info.changes > 0
}

export function deleteSession(room, token) {
  db.prepare('DELETE FROM room_session WHERE token_hash = ? AND room = ?').run(hashToken(token), room)
}
