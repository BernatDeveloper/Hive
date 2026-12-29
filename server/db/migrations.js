import { randomUUID } from 'node:crypto'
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

// Los gastos anteriores a las cuentas pasan a una cuenta "General" por sala, con
// todas sus personas. Solo toca gastos sin cuenta, así que repetirla no hace nada.
function moveExpensesToDefaultAccount() {
  if (db.prepare('PRAGMA table_info(expense)').all().length === 0) return
  // Aquí y no en schema.js: en una DB anterior la columna aún no existe allí.
  db.exec('CREATE INDEX IF NOT EXISTS idx_expense_account ON expense(account_id)')
  const rooms = db.prepare('SELECT DISTINCT room FROM expense WHERE account_id IS NULL').all()
  db.transaction(() => {
    for (const { room } of rooms) {
      let id = db.prepare('SELECT id FROM expense_account WHERE room = ? AND is_default = 1').get(room)?.id
      if (!id) {
        id = randomUUID()
        db.prepare("INSERT INTO expense_account (id, room, name, is_default, created_at) VALUES (?, ?, 'General', 1, ?)")
          .run(id, room, new Date().toISOString())
      }
      db.prepare('INSERT OR IGNORE INTO expense_account_person (account_id, person_id) SELECT ?, id FROM expense_person WHERE room = ?')
        .run(id, room)
      db.prepare('UPDATE expense SET account_id = ? WHERE room = ? AND account_id IS NULL').run(id, room)
    }
  })()
}

// Las ediciones de series guardaban `updated_at` con datetime('now'): es UTC,
// pero sin zona, y el cliente lo leía como hora local.
function addZoneToEventTimestamps() {
  if (db.prepare('PRAGMA table_info(event)').all().length === 0) return
  db.exec("UPDATE event SET updated_at = replace(updated_at, ' ', 'T') || '.000Z' WHERE updated_at LIKE '____-__-__ __:__:__'")
}

// Filas anteriores al orden manual: conservan el que se veía. Solo toca las que
// no tienen posición, así que repetirla no hace nada.
function addPositions(table, group, order) {
  addColumnIfMissing(table, 'position', 'INTEGER')
  if (db.prepare(`PRAGMA table_info(${table})`).all().length === 0) return
  db.exec(`
    UPDATE ${table} SET position = ordered.n
    FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY ${group} ORDER BY ${order}) AS n FROM ${table}) AS ordered
    WHERE ordered.id = ${table}.id AND ${table}.position IS NULL
  `)
}

// El menú por fechas se sustituyó por los menús semanales y sus datos se
// descartan.
function dropDatedMenu() {
  db.exec('DROP TABLE IF EXISTS meal')
  if (db.prepare('PRAGMA table_info(room)').all().some(c => c.name === 'meal_slots')) {
    db.exec('ALTER TABLE room DROP COLUMN meal_slots')
  }
}

export function runMigrations() {
  allowPushInSeveralRooms()
  dropDatedMenu()
  addColumnIfMissing('room', 'active_menu_id', 'TEXT') // null = ningún menú activo
  addColumnIfMissing('note', 'pinned', 'INTEGER NOT NULL DEFAULT 0')
  // Marcadores: quién y cuándo editó por última vez el contenido (título,
  // descripción, etiquetas). Distinto de updated_at, que también se mueve con
  // la vista previa o con marcar favorito/visto.
  addColumnIfMissing('bookmark', 'last_editor_name', 'TEXT')
  addColumnIfMissing('bookmark', 'last_editor_color', 'TEXT')
  addColumnIfMissing('bookmark', 'edited_at', 'TEXT')
  // Listas: quién hizo la última modificación (de la lista o de sus ítems) y
  // cuándo. null = sin registro (listas de antes de esta columna).
  addColumnIfMissing('list_item', 'due_date', 'TEXT')
  addColumnIfMissing('list', 'last_editor_name', 'TEXT')
  addColumnIfMissing('list', 'last_editor_color', 'TEXT')
  addColumnIfMissing('list', 'edited_at', 'TEXT')
  addColumnIfMissing('expense', 'account_id', 'TEXT REFERENCES expense_account(id) ON DELETE CASCADE')
  moveExpensesToDefaultAccount()
  addColumnIfMissing('expense', 'tag', 'TEXT')
  addColumnIfMissing('expense', 'recurrence_id', 'TEXT')
  addZoneToEventTimestamps()
  addPositions('list_item', 'list_id', 'created_at, rowid')
  addPositions('list', 'room', 'created_at, rowid')
  addPositions('note', 'room', 'updated_at DESC, rowid')
  addPositions('bookmark', 'room', 'created_at DESC, rowid DESC')
}
