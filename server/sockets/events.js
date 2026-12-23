import {
  createEvent, updateEvent, deleteEvent,
  createEventsBatch, getEventById,
  updateSeries, updateSeriesFuture, updateEventDetach,
  deleteSeries, deleteSeriesFuture,
  resetReminderSent, belongsToRoom, getRoom, setEventTimes,
} from '../db/index.js'
import { pendingImports, insertImported, deleteImport } from '../db/imports.js'
import { sanitizeEditorName, sanitizeEditorColor } from '../db/editor.js'
import { hasRoomFor } from '../db/index.js'
import { generateRecurrenceInstances, retimeInstance } from '../services/recurrence.js'
import { createRateLimiter } from '../lib/rateLimit.js'
import { isValidTimeZone } from '../lib/time.js'
import { LIMITS } from '../config/limits.js'
import { withinQuota } from './quota.js'
import { stash } from '../services/undo.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { str, isValidEventInput, isValidImportedEvent, isValidSeriesTime, MAX } from './validate.js'

function eventLabel(rows) {
  const title = rows[0]?.title ?? 'Evento'
  return rows.length > 1 ? `«${title}» y ${rows.length - 1} más` : `«${title}»`
}

// Cada create-event puede ser una serie de hasta 365 filas: acotado por socket.
const createEventLimiter = createRateLimiter({ windowMs: 60_000, max: LIMITS.createEventsPerMinute })

const importLimiter = createRateLimiter({ windowMs: 60_000, max: LIMITS.importBatchesPerMinute })

const SCOPES = new Set(['single', 'future', 'all'])
// 'all' por defecto = comportamiento anterior (clientes que no mandan scope).
const scopeOf = v => (SCOPES.has(v) ? v : 'all')

// Cambia la hora de las instancias (las de día completo se quedan como están) y
// rearma el aviso de las que se mueven.
function retime(rows, time) {
  const moved = rows
    .filter(r => r.start.includes('T'))
    .map(r => ({ id: r.id, before: r.start, ...retimeInstance(r.start, time, time.timezone) }))
  const written = setEventTimes(moved).map((row, i) => {
    if (row.start === moved[i].before) return row
    resetReminderSent(row.id)
    return { ...row, reminder_sent: 0 }
  })
  const byId = new Map(written.map(r => [r.id, r]))
  return rows.map(r => byId.get(r.id) ?? r)
}

export function registerEventHandlers(io, socket) {
  safeAuthedOn(socket, 'import-events', 'event-error', { message: 'No se pudo importar' }, ({ room, importId, events, editor_name, editor_color }, ack) => {
    const fail = (error) => ack?.({ ok: false, error })
    if (!str(importId, MAX.id) || !Array.isArray(events) || events.length === 0
      || events.length > MAX.importBatch || !events.every(isValidImportedEvent)) {
      return fail('El archivo contiene datos no válidos.')
    }
    if (!importLimiter(socket.id).allowed) return fail('Estás importando demasiado rápido. Espera un minuto.')

    const pending = pendingImports(room, events)
    if (!hasRoomFor('event', room, pending.length)) {
      return fail(`Esta sala ha alcanzado su límite de eventos (${LIMITS.maxPerRoom.event.toLocaleString('es-ES')}).`)
    }
    if (pending.length > 0) {
      const editor = { name: sanitizeEditorName(editor_name), color: sanitizeEditorColor(editor_color) }
      broadcast(io, room, 'events-created', insertImported(room, importId, pending, editor))
    }
    ack?.({ ok: true, added: pending.length, skipped: events.length - pending.length })
  })

  safeAuthedOn(socket, 'undo-import', 'event-error', { message: 'No se pudo deshacer la importación' }, ({ room, importId }, ack) => {
    if (!str(importId, MAX.id)) return ack?.({ ok: false })
    const ids = deleteImport(room, importId)
    if (ids.length > 0) broadcast(io, room, 'events-deleted', { ids })
    ack?.({ ok: true, removed: ids.length })
  })

  safeAuthedOn(socket, 'create-event', 'event-error', { message: 'No se pudo crear el evento' }, ({ room, event }) => {
    if (!isValidEventInput(event)) return
    if (!createEventLimiter(socket.id).allowed) {
      return socket.emit('event-error', { message: 'Estás creando eventos demasiado rápido. Espera un momento.' })
    }
    const safeEvent = { ...event, title: event.title.trim() }

    if (safeEvent.recurrence_rule && safeEvent.recurrence_rule !== 'none') {
      // La zona de quien lo crea: es en la que eligió la fecha y la hora. Un
      // cliente anterior no la manda y se usa la de la sala.
      const timeZone = isValidTimeZone(event.timezone) ? event.timezone : getRoom(room).timezone
      const { instances } = generateRecurrenceInstances(safeEvent, safeEvent.recurrence_rule, timeZone)
      if (!withinQuota(socket, 'event-error', 'event', room, instances.length)) return
      const created = createEventsBatch(room, instances)
      broadcast(io, room, 'events-created', created)
    } else {
      if (!withinQuota(socket, 'event-error', 'event', room)) return
      const created = createEvent(room, { ...safeEvent, recurrence_rule: null, recurrence_id: null })
      broadcast(io, room, 'event-created', created)
    }
  })

  safeAuthedOn(socket, 'update-event', 'event-error', { message: 'No se pudo actualizar el evento' }, ({ room, event, scope }) => {
    if (!isValidEventInput(event) || !str(event.id, MAX.id)) return
    const time = event.series_time
    if (time != null && !isValidSeriesTime(time)) return
    const safeEvent = { ...event, title: event.title.trim() }

    if (!belongsToRoom('event', safeEvent.id, room)) return
    const before = getEventById(safeEvent.id)
    if (!before) return
    const offsetChanged = (safeEvent.reminder_offset ?? null) !== before.reminder_offset
    const resetOne = (ev) => { resetReminderSent(ev.id); return { ...ev, reminder_sent: 0 } }

    // Evento único: concurrencia optimista por expected_updated_at (si el
    // cliente lo manda). Las ramas de serie/instancia de abajo siguen en
    // last-write-wins.
    if (!before.recurrence_id) {
      const result = updateEvent(safeEvent)
      if (result.status === 'not-found') return
      if (result.status === 'conflict') {
        socket.emit('event-conflict', { current: result.current }) // solo al emisor
        return
      }
      let updated = result.event
      if (updated.start !== before.start || offsetChanged) updated = resetOne(updated)
      broadcast(io, room, 'event-updated', updated)
      return
    }

    const s = scopeOf(scope)
    if (s === 'single') {
      let updated = updateEventDetach(safeEvent)
      if (updated.start !== before.start || offsetChanged) updated = resetOne(updated)
      broadcast(io, room, 'event-updated', updated)
    } else {
      let updated = s === 'future'
        ? updateSeriesFuture(safeEvent, before.recurrence_id, before.start)
        : updateSeries({ ...safeEvent, recurrence_id: before.recurrence_id })
      if (offsetChanged) updated = updated.map(resetOne)
      if (time) updated = retime(updated, time)
      broadcast(io, room, 'series-updated', { events: updated })
    }
  })

  safeAuthedOn(socket, 'delete-event', 'event-error', { message: 'No se pudo eliminar el evento' }, ({ room, id, scope }, ack) => {
    if (!str(id, MAX.id) || !belongsToRoom('event', id, room)) return
    const ev = getEventById(id)
    if (!ev) return

    let removed
    const s = ev.recurrence_id ? scopeOf(scope) : 'single'
    if (s === 'future') {
      removed = deleteSeriesFuture(ev.recurrence_id, ev.start)
      broadcast(io, room, 'events-deleted', { ids: removed.map(r => r.id) })
    } else if (s === 'all' && ev.recurrence_id) {
      removed = deleteSeries(ev.recurrence_id)
      broadcast(io, room, 'series-deleted', { recurrence_id: ev.recurrence_id })
    } else {
      removed = deleteEvent(id)
      broadcast(io, room, 'event-deleted', id)
    }

    if (removed.length > 0) {
      ack?.({ undoToken: stash(room, { kind: 'events', rows: removed }), label: eventLabel(removed) })
    }
  })
}
