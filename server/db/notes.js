import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { nextTimestamp } from '../lib/time.js'
import { applyManualOrder } from './order.js'

import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

const toClientNote = row => ({ ...row, pinned: Boolean(row.pinned) })

const noteRows = room => db.prepare('SELECT * FROM note WHERE room = ? ORDER BY pinned DESC, position ASC, updated_at DESC').all(room)
// Las notas nuevas, y las que se fijan o desfijan, van arriba de su grupo.
const topPosition = room => db.prepare('SELECT COALESCE(MIN(position), 1) - 1 AS n FROM note WHERE room = ?').get(room).n

export function getNotes(room) {
  return noteRows(room).map(toClientNote)
}

export function reorderNotes(room, ids) {
  return applyManualOrder('note', noteRows(room), ids)
}

export function createNote(room, title, editorName, editorColor) {
  const id = randomUUID()
  const now = new Date().toISOString()
  const lastEditorName = sanitizeEditorName(editorName)
  const lastEditorColor = sanitizeEditorColor(editorColor)
  const position = topPosition(room)
  db.prepare(
    'INSERT INTO note (id, room, title, body, pinned, created_at, updated_at, last_editor_name, last_editor_color, position) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)'
  ).run(id, room, title, '', now, now, lastEditorName, lastEditorColor, position)
  return { id, room, title, body: '', pinned: false, position, created_at: now, updated_at: now, last_editor_name: lastEditorName, last_editor_color: lastEditorColor }
}

// Concurrencia optimista: si `note.expected_updated_at` viene y no coincide con
// el `updated_at` actual, es un guardado sobre una versión obsoleta → no se
// aplica y se devuelve la versión buena para reconciliar en el cliente.
// Sin `expected_updated_at` → last-write-wins (compatibilidad).
export function updateNote(note) {
  const current = db.prepare('SELECT * FROM note WHERE id = ?').get(note.id)
  if (!current) return { status: 'not-found' }
  if (note.expected_updated_at != null && note.expected_updated_at !== current.updated_at) {
    return { status: 'conflict', current: toClientNote(current) }
  }
  const now = nextTimestamp(current.updated_at)
  db.prepare('UPDATE note SET title = ?, body = ?, updated_at = ?, last_editor_name = ?, last_editor_color = ? WHERE id = ?')
    .run(note.title, note.body, now, sanitizeEditorName(note.editor_name), sanitizeEditorColor(note.editor_color), note.id)
  return { status: 'ok', note: toClientNote(db.prepare('SELECT * FROM note WHERE id = ?').get(note.id)) }
}

// Fijar/desfijar: no toca `updated_at` (no es una edición de contenido, y no
// debe disparar el control de concurrencia optimista ni reordenar por fecha).
export function setNotePinned(id, pinned) {
  const current = db.prepare('SELECT room, pinned FROM note WHERE id = ?').get(id)
  if (current && Boolean(current.pinned) !== pinned) {
    db.prepare('UPDATE note SET pinned = ?, position = ? WHERE id = ?').run(pinned ? 1 : 0, topPosition(current.room), id)
  }
  const row = db.prepare('SELECT * FROM note WHERE id = ?').get(id)
  return row ? toClientNote(row) : null
}

export function deleteNote(id) {
  const note = db.prepare('SELECT * FROM note WHERE id = ?').get(id)
  db.prepare('DELETE FROM note WHERE id = ?').run(id)
  return note
}

export function restoreNote(note) {
  db.prepare(`
    INSERT OR IGNORE INTO note (id, room, title, body, pinned, created_at, updated_at, last_editor_name, last_editor_color, position)
    VALUES (@id, @room, @title, @body, @pinned, @created_at, @updated_at, @last_editor_name, @last_editor_color, @position)
  `).run({ pinned: 0, position: null, ...note })
  return toClientNote({ ...note, pinned: note.pinned ?? 0 })
}
