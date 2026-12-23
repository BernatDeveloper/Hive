import { randomBytes } from 'node:crypto'
import { db } from './connection.js'
import { hashPassword, verifyPassword } from '../auth/password.js'
import { isValidTimeZone } from '../lib/time.js'
import { isHexColor } from '../lib/color.js'

const DEFAULT_TIMEZONE = 'Europe/Madrid'

// Un único mensaje para "no existe" y "contraseña incorrecta": si no, el
// formulario de acceso serviría para averiguar qué nombres de sala existen.
export const BAD_CREDENTIALS = 'Sala o contraseña incorrectas'

// Para que tampoco el TIEMPO delate si una sala existe: con una sala real se
// ejecuta scrypt (decenas de ms) y con una inexistente se haría una respuesta
// instantánea. Se verifica contra un hash de relleno para que cueste lo mismo.
let dummyHash = null
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString('hex')))

export function roomExists(name) {
  return !!db.prepare('SELECT 1 FROM room WHERE name = ?').get(name)
}

export async function createRoom(name, password, timezone) {
  if (db.prepare('SELECT name FROM room WHERE name = ?').get(name)) {
    return { ok: false, error: 'El nombre de sala ya existe' }
  }
  const hash = await hashPassword(password)
  const tz = isValidTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE
  // ON CONFLICT: si otra conexión creó la sala mientras hasheábamos, `changes`
  // será 0 y lo tratamos como nombre ya existente (sin sobrescribir el hash).
  const info = db.prepare(
    `INSERT INTO room (name, password_hash, created_at, timezone) VALUES (?, ?, datetime('now'), ?)
     ON CONFLICT(name) DO NOTHING`
  ).run(name, hash, tz)
  if (info.changes === 0) return { ok: false, error: 'El nombre de sala ya existe' }
  return { ok: true }
}

export async function verifyRoomAccess(name, password) {
  const room = db.prepare('SELECT * FROM room WHERE name = ?').get(name)
  if (!room) {
    await verifyPassword(password, await getDummyHash())
    return { ok: false, error: BAD_CREDENTIALS }
  }
  if (!(await verifyPassword(password, room.password_hash))) {
    return { ok: false, error: BAD_CREDENTIALS }
  }
  return { ok: true, room: toPublicRoom(room), passwordHash: room.password_hash }
}

// ¿Sigue siendo `hash` el de la sala? scrypt tarda, y entre verificar una
// contraseña y usar el resultado alguien ha podido cambiarla.
export function hasPasswordHash(name, hash) {
  return !!db.prepare('SELECT 1 FROM room WHERE name = ? AND password_hash = ?').get(name, hash)
}

// Cambia la contraseña y anula todo lo que se concedió con la anterior:
// sesiones y avisos push (salvo el del dispositivo que hace el cambio). Solo si el hash sigue siendo el que se verificó
// (dos cambios a la vez no se pisan).
export function replacePasswordHash(name, oldHash, newHash, keepEndpoint = null) {
  return db.transaction(() => {
    const info = db.prepare('UPDATE room SET password_hash = ? WHERE name = ? AND password_hash = ?')
      .run(newHash, name, oldHash)
    if (info.changes === 0) return false
    db.prepare('DELETE FROM room_session WHERE room = ?').run(name)
    db.prepare('DELETE FROM push_subscription WHERE room = ? AND endpoint IS NOT ?').run(name, keepEndpoint)
    return true
  })()
}

// La sala tal como la recibe el cliente (sin el hash). null si no existe.
export function getRoom(name) {
  const room = db.prepare('SELECT * FROM room WHERE name = ?').get(name)
  return room ? toPublicRoom(room) : null
}

function toPublicRoom(room) {
  const styles = db.prepare('SELECT * FROM room_style WHERE room = ?').get(room.name)
  // Antes no se validaban al guardar: lo que no sea un color no sale de aquí.
  const color = value => (isHexColor(value) ? value : null)
  return {
    name: room.name,
    created_at: room.created_at,
    timezone: room.timezone,
    primary_color: color(styles?.primary_color),
    background_color: color(styles?.background_color),
    text_color: color(styles?.text_color),
    sidebar_color: color(styles?.sidebar_color),
  }
}

// Cambia la zona horaria de la sala (afecta al instante en que disparan los
// recordatorios push; el display del calendario sigue igual para todos).
export function updateRoomTimezone(name, timezone) {
  const tz = isValidTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE
  db.prepare('UPDATE room SET timezone = ? WHERE name = ?').run(tz, name)
  return { name, timezone: tz }
}

export function updateRoomStyle(name, styles) {
  const { primary_color, background_color, text_color, sidebar_color } = styles
  db.prepare(`
    INSERT OR REPLACE INTO room_style (room, primary_color, background_color, text_color, sidebar_color)
    VALUES (?, ?, ?, ?, ?)
  `).run(name, primary_color, background_color, text_color, sidebar_color)
  return { name, primary_color, background_color, text_color, sidebar_color }
}
