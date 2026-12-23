import { randomUUID } from 'node:crypto'
import { db } from './connection.js'
import { applyManualOrder } from './order.js'
import { sanitizeEditorName, sanitizeEditorColor } from './editor.js'

// Formas que espera el cliente (ver client/src/types.ts / contract.test.js) —
// sin esto, un `SELECT *` se cuela con created_at/updated_at de más.
const toClientItem = row => ({ id: row.id, list_id: row.list_id, room: row.room, text: row.text, checked: Boolean(row.checked), position: row.position, due_date: row.due_date ?? null })

const ITEM_ORDER = 'position ASC, created_at ASC, rowid ASC'
const itemRows = listId => db.prepare(`SELECT * FROM list_item WHERE list_id = ? ORDER BY ${ITEM_ORDER}`).all(listId)
const INSERT_ITEM = 'INSERT OR IGNORE INTO list_item (id, list_id, room, text, checked, position, created_at, updated_at, due_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'

const toClientList = row => ({
  id: row.id,
  room: row.room,
  title: row.title,
  created_at: row.created_at,
  position: row.position,
  last_editor_name: row.last_editor_name ?? null,
  last_editor_color: row.last_editor_color ?? null,
  edited_at: row.edited_at ?? null,
})

const LIST_ORDER = 'position ASC, created_at ASC, rowid ASC'
const listRows = room => db.prepare(`SELECT * FROM list WHERE room = ? ORDER BY ${LIST_ORDER}`).all(room)
// Las listas nuevas van al final.
const nextListPosition = room => db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS n FROM list WHERE room = ?').get(room).n
const getListRow = id => db.prepare('SELECT * FROM list WHERE id = ?').get(id)

// Atribución de la lista: quién hizo la ÚLTIMA modificación y cuándo. Cuenta
// cualquier cambio de la lista o de sus ítems (crearla, renombrarla, añadir,
// marcar/desmarcar, editar o borrar un ítem, vaciar completados, clonarla).
// `editor` = { name, color } (identidad de dispositivo, informativa y spoofeable).
function attributionOf(editor = {}) {
  return { name: sanitizeEditorName(editor.name), color: sanitizeEditorColor(editor.color), at: new Date().toISOString() }
}

export function getLists(room) {
  return listRows(room).map(toClientList)
}

export function getListItems(room) {
  return db.prepare(`SELECT * FROM list_item WHERE room = ? ORDER BY ${ITEM_ORDER}`)
    .all(room)
    .map(toClientItem)
}

export function createList(room, title, editor) {
  const id = randomUUID()
  const a = attributionOf(editor)
  db.prepare(
    'INSERT INTO list (id, room, title, created_at, updated_at, last_editor_name, last_editor_color, edited_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, room, title, a.at, a.at, a.name, a.color, a.at, nextListPosition(room))
  return toClientList(getListRow(id))
}

export function updateListTitle(id, title, editor) {
  const a = attributionOf(editor)
  db.prepare('UPDATE list SET title = ?, updated_at = ?, last_editor_name = ?, last_editor_color = ?, edited_at = ? WHERE id = ?')
    .run(title, a.at, a.name, a.color, a.at, id)
  const row = getListRow(id)
  return row ? toClientList(row) : null
}

// Marca la lista como modificada por `editor` (tras tocar uno de sus ítems).
// Se acota por sala: un id de lista de otra sala no se toca. null si no existe.
export function touchList(room, id, editor) {
  const a = attributionOf(editor)
  const info = db.prepare('UPDATE list SET last_editor_name = ?, last_editor_color = ?, edited_at = ? WHERE id = ? AND room = ?')
    .run(a.name, a.color, a.at, id, room)
  return info.changes > 0 ? toClientList(getListRow(id)) : null
}

// Atribución actual de la lista tal cual está guardada (para el "deshacer" de
// borrar un ítem o vaciar completados) y su restauración.
export function getListAttribution(room, id) {
  const row = db.prepare('SELECT last_editor_name, last_editor_color, edited_at FROM list WHERE id = ? AND room = ?').get(id, room)
  return row ?? null
}

export function setListAttribution(room, id, prev) {
  const info = db.prepare('UPDATE list SET last_editor_name = ?, last_editor_color = ?, edited_at = ? WHERE id = ? AND room = ?')
    .run(prev.last_editor_name ?? null, prev.last_editor_color ?? null, prev.edited_at ?? null, id, room)
  return info.changes > 0 ? toClientList(getListRow(id)) : null
}

export function deleteList(id) {
  const list = getListRow(id)
  const items = db.prepare('SELECT * FROM list_item WHERE list_id = ?').all(id)
  db.prepare('DELETE FROM list WHERE id = ?').run(id) // cascada borra los ítems
  return { list, items }
}

export function restoreList(list, items) {
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO list (id, room, title, created_at, updated_at, last_editor_name, last_editor_color, edited_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(list.id, list.room, list.title, list.created_at, list.updated_at, list.last_editor_name ?? null, list.last_editor_color ?? null, list.edited_at ?? null, list.position ?? null)
    for (const it of items) restoreListItem(it)
  })()
  return toClientList(getListRow(list.id))
}

export function createListItem(listId, room, text) {
  const id = randomUUID()
  const now = new Date().toISOString()
  // Al final de la lista.
  const { position } = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS position FROM list_item WHERE list_id = ?').get(listId)
  db.prepare(INSERT_ITEM).run(id, listId, room, text, 0, position, now, now, null)
  return { id, list_id: listId, room, text, checked: false, position, due_date: null }
}

export function reorderListItems(listId, ids) {
  return applyManualOrder('list_item', itemRows(listId), ids) ? itemRows(listId).map(toClientItem) : null
}

export function reorderLists(room, ids) {
  return applyManualOrder('list', listRows(room), ids)
}

export function toggleListItem(id, checked) {
  const now = new Date().toISOString()
  db.prepare('UPDATE list_item SET checked = ?, updated_at = ? WHERE id = ?')
    .run(checked ? 1 : 0, now, id)
  const row = db.prepare('SELECT * FROM list_item WHERE id = ?').get(id)
  return row ? toClientItem(row) : null
}

export function updateListItemText(id, text) {
  const now = new Date().toISOString()
  db.prepare('UPDATE list_item SET text = ?, updated_at = ? WHERE id = ?').run(text, now, id)
  const row = db.prepare('SELECT * FROM list_item WHERE id = ?').get(id)
  return row ? toClientItem(row) : null
}

// Fecha límite ('YYYY-MM-DD' o null). null si no cambia nada.
export function setListItemDue(id, dueDate) {
  const info = db.prepare('UPDATE list_item SET due_date = ?, updated_at = ? WHERE id = ? AND due_date IS NOT ?')
    .run(dueDate, new Date().toISOString(), id, dueDate)
  return info.changes > 0 ? toClientItem(db.prepare('SELECT * FROM list_item WHERE id = ?').get(id)) : null
}

// Duplica una lista con todos sus ítems, sin marcar — plantilla rápida para
// listas recurrentes (p. ej. "Compra semanal"). La copia no lleva fechas límite:
// las del original ya estarían pasadas. Quien clona figura como autor
// de la última modificación de la copia.
export function cloneList(id, editor) {
  const original = getListRow(id)
  if (!original) return null
  const items = itemRows(id)
  const newId = randomUUID()
  const a = attributionOf(editor)
  const title = `${original.title} (copia)`
  const newItems = []
  db.transaction(() => {
    db.prepare('INSERT INTO list (id, room, title, created_at, updated_at, last_editor_name, last_editor_color, edited_at, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(newId, original.room, title, a.at, a.at, a.name, a.color, a.at, nextListPosition(original.room))
    for (const [index, it] of items.entries()) {
      const itemId = randomUUID()
      const position = index + 1
      db.prepare(INSERT_ITEM).run(itemId, newId, original.room, it.text, 0, position, a.at, a.at, null)
      newItems.push({ id: itemId, list_id: newId, room: original.room, text: it.text, checked: false, position, due_date: null })
    }
  })()
  return { list: toClientList(getListRow(newId)), items: newItems }
}

// Borra los ítems ya marcados de una lista ("vaciar completados"). Devuelve
// las filas completas (no la forma de cliente) porque se usan para el
// tombstone de deshacer, igual que deleteListItem.
export function clearCompletedItems(listId) {
  const items = db.prepare('SELECT * FROM list_item WHERE list_id = ? AND checked = 1').all(listId)
  if (items.length > 0) {
    db.prepare('DELETE FROM list_item WHERE list_id = ? AND checked = 1').run(listId)
  }
  return items
}

export function deleteListItem(id) {
  const item = db.prepare('SELECT * FROM list_item WHERE id = ?').get(id)
  db.prepare('DELETE FROM list_item WHERE id = ?').run(id)
  return item
}

export function restoreListItem(item) {
  db.prepare(INSERT_ITEM)
    .run(item.id, item.list_id, item.room, item.text, item.checked, item.position, item.created_at, item.updated_at, item.due_date ?? null)
}
