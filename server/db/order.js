import { db } from './connection.js'

// Orden manual. Los ids indicados se reparten los huecos que ya ocupaban entre
// `rows`: los que no vienen no se mueven; repetidos o ajenos se ignoran. Se
// renumera todo (tras deshacer un borrado puede haber posiciones repetidas).
// Devuelve [{ id, position }] o null si nada cambia.
export function applyManualOrder(table, rows, ids) {
  const byId = new Map(rows.map(r => [r.id, r]))
  const wanted = [...new Set(ids)].filter(id => byId.has(id))
  const moving = new Set(wanted)
  let next = 0
  const ordered = rows.map(r => moving.has(r.id) ? byId.get(wanted[next++]) : r)
  if (ordered.every((r, i) => r === rows[i])) return null
  const update = db.prepare(`UPDATE ${table} SET position = ? WHERE id = ?`)
  db.transaction(() => { ordered.forEach((r, i) => update.run(i + 1, r.id)) })()
  return ordered.map((r, i) => ({ id: r.id, position: i + 1 }))
}
