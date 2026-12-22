import { db } from './connection.js'

// SQLite no tiene `ADD COLUMN IF NOT EXISTS` — comprobamos con
// `PRAGMA table_info(<tabla>)` antes de cada `ALTER TABLE ADD COLUMN`. Una DB
// nueva ya nace con la columna desde createSchema() (CREATE TABLE IF NOT
// EXISTS no toca una tabla ya existente), así que esto es idempotente: en una
// DB nueva no hace nada, en una DB con datos reales de antes de la columna la
// añade una sola vez.
function addColumnIfMissing(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name)
  if (cols.length === 0) return // la tabla no existe (aún): nada que migrar
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

// Antes `endpoint` era único: un navegador solo podía recibir avisos de una
// sala. SQLite no permite quitar la restricción, así que se rehace la tabla.
function allowPushInSeveralRooms() {
  const onlyEndpoint = db.prepare('PRAGMA index_list(push_subscription)').all().some(index => {
    if (!index.unique) return false
    const columns = db.prepare(`PRAGMA index_info("${index.name}")`).all().map(c => c.name)
    return columns.length === 1 && columns[0] === 'endpoint'
  })
  if (!onlyEndpoint) return
  db.transaction(() => {
    db.exec(`
      CREATE TABLE push_subscription_new (
        id         TEXT PRIMARY KEY,
        room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
        endpoint   TEXT NOT NULL,
        p256dh     TEXT NOT NULL,
        auth       TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (room, endpoint)
      );
      INSERT INTO push_subscription_new SELECT id, room, endpoint, p256dh, auth, created_at FROM push_subscription;
      DROP TABLE push_subscription;
      ALTER TABLE push_subscription_new RENAME TO push_subscription;
      CREATE INDEX idx_push_sub_room ON push_subscription(room);
    `)
  })()
}

export function runMigrations() {
  allowPushInSeveralRooms()
  addColumnIfMissing('note', 'pinned', 'INTEGER NOT NULL DEFAULT 0')
  // Marcadores: quién y cuándo editó por última vez el contenido (título,
  // descripción, etiquetas). Distinto de updated_at, que también se mueve con
  // la vista previa o con marcar favorito/visto.
  addColumnIfMissing('bookmark', 'last_editor_name', 'TEXT')
  addColumnIfMissing('bookmark', 'last_editor_color', 'TEXT')
  addColumnIfMissing('bookmark', 'edited_at', 'TEXT')
  // Listas: quién hizo la última modificación (de la lista o de sus ítems) y
  // cuándo. null = sin registro (listas de antes de esta columna).
  addColumnIfMissing('list', 'last_editor_name', 'TEXT')
  addColumnIfMissing('list', 'last_editor_color', 'TEXT')
  addColumnIfMissing('list', 'edited_at', 'TEXT')
}
