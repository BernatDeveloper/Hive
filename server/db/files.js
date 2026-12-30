import { db } from './connection.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

export function insertFile({ id, room, name, mime, size, editorName, editorColor }) {
  const row = {
    id, room, name, mime, size,
    created_at: new Date().toISOString(),
    added_by_name: sanitizeEditorName(editorName),
    added_by_color: sanitizeEditorColor(editorColor),
  }
  restoreFile(row)
  return row
}

export function restoreFile(row) {
  db.prepare(`INSERT INTO file (id, room, name, mime, size, created_at, added_by_name, added_by_color)
    VALUES (@id, @room, @name, @mime, @size, @created_at, @added_by_name, @added_by_color)`).run(row)
  return row
}

export const renameFile = (id, name) => db.prepare('UPDATE file SET name = ? WHERE id = ?').run(name, id)
export const getFiles = room => db.prepare('SELECT * FROM file WHERE room = ? ORDER BY created_at DESC, rowid DESC').all(room)
export const getFile = id => db.prepare('SELECT * FROM file WHERE id = ?').get(id)
export const getFileIds = () => db.prepare('SELECT id FROM file').all().map(r => r.id)
export const deleteFile = id => db.prepare('DELETE FROM file WHERE id = ?').run(id)

export const roomFileBytes = room => db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM file WHERE room = ?').get(room).n
export const totalFileBytes = () => db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM file').get().n
