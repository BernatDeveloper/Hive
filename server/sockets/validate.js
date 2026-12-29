// Validación de payloads de socket en el borde de cada handler. Manual, sin
// dependencias. Un payload inválido → el handler hace `return` (o emite su
// evento de error) y no persiste nada.

import { isHexColor } from '../lib/color.js'
import { isAllowedPushEndpoint } from '../services/pushEndpoint.js'
import { isValidTimeZone } from '../lib/time.js'

// Longitud mínima de contraseña para salas NUEVAS. Las existentes con
// contraseñas más cortas siguen pudiendo hacer join (no se re-valida).
export const MIN_PASSWORD = 8

export const MAX = {
  id: 64,          // UUIDs generados en servidor (36); margen por si acaso
  roomName: 60,
  password: 200,
  token: 100,      // sesión de sala (43 caracteres)
  eventTitle: 200,
  eventDescription: 4000,
  isoDate: 40,
  listTitle: 200,
  listItemText: 1000,
  dishText: 200,
  menuName: 60,
  noteTitle: 200,
  noteBody: 100_000,
  expensePersonName: 40,
  expenseAccountName: 60,
  expenseDescription: 200,
  expenseTag: 30,
  expenseCents: 1_000_000_000, // 10 millones de euros
  expenseShares: 100,
  bookmarkUrl: 2048,
  bookmarkTitle: 200,
  bookmarkDescription: 2000,
  bookmarkTag: 60,   // antes de sanear (el saneado la recorta a 30)
  pushEndpoint: 1000,
  savedRooms: 50,
  pushKey: 500,
  timezone: 60,
  importUid: 300,
  importBatch: 200,  // eventos por mensaje al importar un .ics
}

const RECURRENCE_RULES = new Set([
  'none', 'daily', 'weekly', 'monthly', 'monthly-first', 'monthly-last', 'annual',
])

// string no vacío de longitud <= max
export function str(v, max) {
  return typeof v === 'string' && v.length > 0 && v.length <= max
}

// string opcional (null/undefined permitido) de longitud <= max
export function optStr(v, max) {
  return v == null || (typeof v === 'string' && v.length <= max)
}

export function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// "YYYY-MM-DD" con o sin parte de hora, longitud acotada
export function isDateish(v) {
  return typeof v === 'string' && v.length <= MAX.isoDate && /^\d{4}-\d{2}-\d{2}/.test(v)
}

export function isRecurrenceRule(v) {
  return v == null || RECURRENCE_RULES.has(v)
}

// Forma de un evento entrante (create/update). No valida `id` (lo hace el handler).
export function isValidEventInput(event) {
  if (!isObject(event)) return false
  if (typeof event.title !== 'string' || event.title.trim().length === 0 || event.title.length > MAX.eventTitle) return false
  if (!isDateish(event.start) || !isDateish(event.end)) return false
  if (!optStr(event.description, MAX.eventDescription)) return false
  if (!isRecurrenceRule(event.recurrence_rule)) return false
  // color y reminder_offset los sanea db/events.js; recurrence_id se ignora salvo en update
  return true
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

// Nueva hora de una serie: fin posterior al inicio y zona en la que se eligió.
export function isValidSeriesTime(time) {
  return isObject(time)
    && HHMM.test(time.start) && HHMM.test(time.end) && time.start < time.end
    && isValidTimeZone(time.timezone)
}

// Forma de una PushSubscription (subscription.toJSON())
const STYLE_KEYS = ['primary_color', 'background_color', 'text_color', 'sidebar_color']

// Colores de sala: cada uno `#rrggbb` o ausente/null (color por defecto).
// null si alguno no es válido.
export function parseRoomStyle(styles) {
  if (!isObject(styles)) return null
  const parsed = {}
  for (const key of STYLE_KEYS) {
    const value = styles[key] ?? null
    if (value !== null && !isHexColor(value)) return null
    parsed[key] = value
  }
  return parsed
}

export function isValidPushSubscription(sub) {
  return isObject(sub)
    && str(sub.endpoint, MAX.pushEndpoint)
    && isAllowedPushEndpoint(sub.endpoint)
    && isObject(sub.keys)
    && str(sub.keys.p256dh, MAX.pushKey)
    && str(sub.keys.auth, MAX.pushKey)
}

// Un evento de un .ics ya leído por el cliente (ver db/imports.js).
export function isValidImportedEvent(ev) {
  return isObject(ev)
    && str(ev.uid, MAX.importUid)
    && typeof ev.key === 'string' && ev.key.length <= MAX.isoDate
    && str(ev.title, MAX.eventTitle) && ev.title.trim().length > 0
    && isDateish(ev.start) && isDateish(ev.end)
    && optStr(ev.description, MAX.eventDescription)
}

// "YYYY-MM-DD" de un día que existe (2026-02-30 no vale).
export function isDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const date = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v)
}
