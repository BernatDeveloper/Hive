import { db } from './connection.js'

// Crea las tablas con el esquema completo. El proyecto no está desplegado y no
// tiene datos reales, así que el esquema vive entero aquí — sin ALTER TABLE.
// `runMigrations()` (migrations.js) queda reservado para el día que haga falta
// migrar una DB con datos.
export function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS room (
      name TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      timezone TEXT NOT NULL DEFAULT 'Europe/Madrid',
      meal_slots TEXT,
      active_menu_id TEXT
    )
  `)

  // Sesiones por dispositivo (db/sessions.js). Solo el hash del token.
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_session (
      token_hash TEXT PRIMARY KEY,
      room TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      device_id TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT NOT NULL
    )
  `)
  db.exec('CREATE INDEX IF NOT EXISTS idx_room_session_device ON room_session (room, device_id)')

  db.exec(`
    CREATE TABLE IF NOT EXISTS room_style (
      room TEXT PRIMARY KEY REFERENCES room(name) ON DELETE CASCADE,
      primary_color TEXT,
      background_color TEXT,
      text_color TEXT,
      sidebar_color TEXT
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS event (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      title TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      description TEXT DEFAULT '',
      color TEXT,
      recurrence_rule TEXT,
      recurrence_id TEXT,
      reminder_offset INTEGER,
      reminder_sent INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      last_editor_name TEXT,
      last_editor_color TEXT
    )
  `)

  // Procedencia de los eventos importados de un .ics (db/imports.js).
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_import (
      event_id  TEXT PRIMARY KEY REFERENCES event(id) ON DELETE CASCADE,
      room      TEXT NOT NULL,
      source    TEXT NOT NULL,
      import_id TEXT NOT NULL
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS list (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_editor_name TEXT,
      last_editor_color TEXT,
      edited_at TEXT,
      position INTEGER,
      FOREIGN KEY (room) REFERENCES room(name) ON DELETE CASCADE
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS list_item (
      id TEXT PRIMARY KEY,
      list_id TEXT NOT NULL,
      room TEXT NOT NULL,
      text TEXT NOT NULL,
      checked INTEGER NOT NULL DEFAULT 0,
      position INTEGER,
      due_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (list_id) REFERENCES list(id) ON DELETE CASCADE
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS note (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Sin título',
      body TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      position INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_editor_name TEXT,
      last_editor_color TEXT,
      FOREIGN KEY (room) REFERENCES room(name) ON DELETE CASCADE
    )
  `)

  // Marcadores: enlaces guardados (tutoriales, productos, artículos…). El
  // título/descripción/imagen se rellenan en segundo plano desde la propia
  // página (services/linkPreview.js); `preview_status` dice en qué punto está
  // ('pending' → 'done' | 'failed'). `tags` es un array JSON de strings.
  db.exec(`
    CREATE TABLE IF NOT EXISTS bookmark (
      id             TEXT PRIMARY KEY,
      room           TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      url            TEXT NOT NULL,
      title          TEXT NOT NULL,
      description    TEXT NOT NULL DEFAULT '',
      image          TEXT,
      site_name      TEXT,
      tags           TEXT NOT NULL DEFAULT '[]',
      favorite       INTEGER NOT NULL DEFAULT 0,
      seen           INTEGER NOT NULL DEFAULT 0,
      preview_status TEXT NOT NULL DEFAULT 'pending',
      position       INTEGER,
      added_by_name  TEXT,
      added_by_color TEXT,
      created_at     TEXT NOT NULL,
      updated_at     TEXT NOT NULL,
      last_editor_name  TEXT,
      last_editor_color TEXT,
      edited_at         TEXT
    )
  `)

  // Miembros de la sala: cada dispositivo (identidad ligera, sin cuentas) que
  // ha entrado alguna vez. La presencia en vivo sigue en memoria
  // (sockets/presence.js); esto es lo que permite listar también a quien no
  // está conectado ahora mismo. PK (room, device_id) ya sirve de índice por sala.
  db.exec(`
    CREATE TABLE IF NOT EXISTS room_member (
      room         TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      device_id    TEXT NOT NULL,
      name         TEXT NOT NULL,
      color        TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (room, device_id)
    )
  `)

  // Gastos compartidos (db/expenses.js). Las personas son de la sala, no
  // dispositivos, y no se borran (se archivan) porque hay gastos que las citan.
  // Importes en céntimos enteros; una fila de expense_share por participante.
  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_person (
      id         TEXT PRIMARY KEY,
      room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      color      TEXT,
      archived   INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `)

  // Cuentas: agrupan gastos (una cena, un viaje, el piso). Sus participantes son
  // un subconjunto de las personas de la sala. `is_default` marca "General",
  // donde caen los gastos anteriores a las cuentas y los de clientes antiguos.
  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_account (
      id         TEXT PRIMARY KEY,
      room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      closed     INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_account_person (
      account_id TEXT NOT NULL REFERENCES expense_account(id) ON DELETE CASCADE,
      person_id  TEXT NOT NULL REFERENCES expense_person(id) ON DELETE CASCADE,
      PRIMARY KEY (account_id, person_id)
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS expense (
      id                TEXT PRIMARY KEY,
      room              TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      kind              TEXT NOT NULL CHECK (kind IN ('expense', 'payment')),
      description       TEXT NOT NULL DEFAULT '',
      amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
      paid_by           TEXT NOT NULL REFERENCES expense_person(id),
      date              TEXT NOT NULL,
      split_mode        TEXT NOT NULL CHECK (split_mode IN ('equal', 'exact')),
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      last_editor_name  TEXT,
      last_editor_color TEXT,
      account_id        TEXT REFERENCES expense_account(id) ON DELETE CASCADE,
      tag               TEXT,
      recurrence_id     TEXT
    )
  `)

  // Gastos que se repiten (db/recurrences.js). Las partes van en JSON: son una
  // plantilla, no cuentan en los saldos. `start_date` fija el día del mes;
  // `next_date` es el próximo que toca crear.
  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_recurrence (
      id                TEXT PRIMARY KEY,
      room              TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      account_id        TEXT NOT NULL REFERENCES expense_account(id) ON DELETE CASCADE,
      description       TEXT NOT NULL,
      amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
      paid_by           TEXT NOT NULL REFERENCES expense_person(id),
      split_mode        TEXT NOT NULL CHECK (split_mode IN ('equal', 'exact')),
      shares            TEXT NOT NULL,
      tag               TEXT,
      frequency         TEXT NOT NULL CHECK (frequency IN ('monthly', 'yearly')),
      start_date        TEXT NOT NULL,
      next_date         TEXT NOT NULL,
      paused            INTEGER NOT NULL DEFAULT 0,
      created_at        TEXT NOT NULL,
      updated_at        TEXT NOT NULL
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS expense_share (
      expense_id  TEXT NOT NULL REFERENCES expense(id) ON DELETE CASCADE,
      person_id   TEXT NOT NULL REFERENCES expense_person(id),
      share_cents INTEGER NOT NULL CHECK (share_cents > 0),
      PRIMARY KEY (expense_id, person_id)
    )
  `)

  // Menús semanales sin fecha (db/menus.js). El activo está en
  // room.active_menu_id.
  db.exec(`
    CREATE TABLE IF NOT EXISTS menu (
      id         TEXT PRIMARY KEY,
      room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      slots      TEXT NOT NULL,
      days       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `)
  db.exec('CREATE INDEX IF NOT EXISTS idx_menu_room ON menu(room)')
  db.exec(`
    CREATE TABLE IF NOT EXISTS menu_meal (
      menu_id           TEXT NOT NULL REFERENCES menu(id) ON DELETE CASCADE,
      weekday           INTEGER NOT NULL,
      slot              TEXT NOT NULL,
      text              TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      last_editor_name  TEXT,
      last_editor_color TEXT,
      PRIMARY KEY (menu_id, weekday, slot)
    )
  `)

  // Menú por fechas (db/meals.js): un texto por sala, día y hueco. La clave
  // primaria sirve de índice por sala.
  db.exec(`
    CREATE TABLE IF NOT EXISTS meal (
      room              TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      date              TEXT NOT NULL,
      slot              TEXT NOT NULL,
      text              TEXT NOT NULL,
      updated_at        TEXT NOT NULL,
      last_editor_name  TEXT,
      last_editor_color TEXT,
      PRIMARY KEY (room, date, slot)
    )
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscription (
      id         TEXT PRIMARY KEY,
      room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (room, endpoint)
    )
  `)

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_event_reminder     ON event(reminder_sent, start);
    CREATE INDEX IF NOT EXISTS idx_event_room         ON event(room);
    CREATE INDEX IF NOT EXISTS idx_event_import_src   ON event_import(room, source);
    CREATE INDEX IF NOT EXISTS idx_event_import_batch ON event_import(room, import_id);
    CREATE INDEX IF NOT EXISTS idx_list_room          ON list(room);
    CREATE INDEX IF NOT EXISTS idx_list_item_room     ON list_item(room);
    CREATE INDEX IF NOT EXISTS idx_list_item_list     ON list_item(list_id);
    CREATE INDEX IF NOT EXISTS idx_note_room          ON note(room);
    CREATE INDEX IF NOT EXISTS idx_bookmark_room      ON bookmark(room);
    CREATE INDEX IF NOT EXISTS idx_expense_room        ON expense(room);
    CREATE INDEX IF NOT EXISTS idx_expense_person_room ON expense_person(room);
    CREATE INDEX IF NOT EXISTS idx_expense_account_room ON expense_account(room);
    CREATE INDEX IF NOT EXISTS idx_expense_recurrence_room ON expense_recurrence(room);
    CREATE INDEX IF NOT EXISTS idx_push_sub_room      ON push_subscription(room);
  `)
}
