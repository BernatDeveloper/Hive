import { createHash, randomUUID } from 'node:crypto'
import { db } from './connection.js'

// Eventos importados de un .ics. El rastro va en `event_import` (no en `event`,
// cuya forma se envía tal cual a los clientes):
//  - `source` identifica cada ocurrencia del archivo (UID + fecha original),
//    para que volver a importarlo no duplique;
//  - `import_id` agrupa una importación, para poder deshacerla entera.

// Mismo UID en la misma sala → misma serie, aunque llegue en bloques o en
// importaciones distintas. La sala entra en el hash porque las series se editan
// y borran solo por `recurrence_id`.
function seriesId(room, uid) {
  const h = createHash('sha256').update(`${room}\0${uid}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

const sourceOf = ({ uid, key }) => `${uid}|${key}`

// Lo que aún no está en la sala (ni repetido dentro del propio bloque). Un UID
// "<id>@hive" es de nuestra propia exportación: si el evento sigue ahí, sobra.
export function pendingImports(room, events) {
  const imported = db.prepare('SELECT 1 FROM event_import WHERE room = ? AND source = ?')
  const own = db.prepare('SELECT 1 FROM event WHERE room = ? AND id = ?')
  const seen = new Set()
  return events.filter(ev => {
    const source = sourceOf(ev)
    if (seen.has(source)) return false
    seen.add(source)
    if (ev.uid.endsWith('@hive') && own.get(room, ev.uid.slice(0, -5))) return false
    return !imported.get(room, source)
  })
}

export function insertImported(room, importId, events, editor) {
  const insert = db.prepare(`
    INSERT INTO event (id, room, title, start, end, description, recurrence_id, updated_at, last_editor_name, last_editor_color)
    VALUES (@id, @room, @title, @start, @end, @description, @recurrence_id, @updated_at, @name, @color)
  `)
  const track = db.prepare('INSERT INTO event_import (event_id, room, source, import_id) VALUES (?, ?, ?, ?)')
  const select = db.prepare('SELECT * FROM event WHERE id = ?')
  const now = new Date().toISOString()
  return db.transaction(() => events.map(ev => {
    const id = randomUUID()
    insert.run({
      id, room, title: ev.title.trim(), start: ev.start, end: ev.end,
      description: ev.description ?? '',
      recurrence_id: ev.series ? seriesId(room, ev.uid) : null,
      updated_at: now, ...editor,
    })
    track.run(id, room, sourceOf(ev), importId)
    return select.get(id)
  }))()
}

export function deleteImport(room, importId) {
  const ids = db.prepare('SELECT event_id FROM event_import WHERE room = ? AND import_id = ?')
    .all(room, importId).map(r => r.event_id)
  const remove = db.prepare('DELETE FROM event WHERE id = ?')
  db.transaction(() => { for (const id of ids) remove.run(id) })()
  return ids
}
