import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db } from './connection.js'
import { runMigrations } from './migrations.js'

// Este fichero NO llama a createSchema(): crea a mano la tabla `note` con el
// esquema ANTERIOR (sin la columna que runMigrations() debe añadir). Los
// demás tests arrancan con createSchema() ya al día (vía initDb()), así que
// nunca ejercitan de verdad el camino de actualización de una DB existente
// — esto reproduce justo ese escenario (el bug real: una hive.db de
// antes de añadir note.pinned).
test('runMigrations añade columnas que faltan en una DB con esquema antiguo', () => {
  db.exec(`
    CREATE TABLE note (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Sin título',
      body TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_editor_name TEXT,
      last_editor_color TEXT
    )
  `)

  const colsBefore = db.prepare('PRAGMA table_info(note)').all().map(c => c.name)
  assert.ok(!colsBefore.includes('pinned'))

  runMigrations()

  const noteCols = db.prepare('PRAGMA table_info(note)').all().map(c => c.name)
  assert.ok(noteCols.includes('pinned'))

  // Una fila ya existente (insertada sin tocar la columna nueva) debe leer un
  // valor por defecto sano (0), no NULL — si no, el join-room del usuario con
  // datos reales seguiría rompiendo aguas abajo.
  db.prepare('INSERT INTO note (id, room, title, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('n1', 'r1', 'T', '', 'now', 'now')
  assert.equal(db.prepare('SELECT pinned FROM note WHERE id = ?').get('n1').pinned, 0)
})

test('runMigrations es idempotente', () => {
  assert.doesNotThrow(() => { runMigrations(); runMigrations() })
})

test('runMigrations añade la atribución de edición a una tabla bookmark anterior', () => {
  db.exec(`
    CREATE TABLE bookmark (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image TEXT,
      site_name TEXT,
      tags TEXT NOT NULL DEFAULT '[]',
      favorite INTEGER NOT NULL DEFAULT 0,
      seen INTEGER NOT NULL DEFAULT 0,
      preview_status TEXT NOT NULL DEFAULT 'pending',
      added_by_name TEXT,
      added_by_color TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `)
  db.prepare("INSERT INTO bookmark (id, room, url, title, created_at, updated_at) VALUES ('b1', 'r1', 'https://x.com', 'X', 'now', 'now')").run()

  runMigrations()

  const cols = db.prepare('PRAGMA table_info(bookmark)').all().map(c => c.name)
  for (const c of ['last_editor_name', 'last_editor_color', 'edited_at']) assert.ok(cols.includes(c), c)
  // una fila anterior a la migración lee NULL (= "nunca editado")
  const row = db.prepare('SELECT last_editor_name, edited_at FROM bookmark WHERE id = ?').get('b1')
  assert.equal(row.last_editor_name, null)
  assert.equal(row.edited_at, null)
})

test('runMigrations no falla si la tabla aún no existe', () => {
  db.exec('DROP TABLE bookmark')
  assert.doesNotThrow(() => runMigrations())
})

test('runMigrations añade la atribución de última modificación a una tabla list anterior', () => {
  db.exec(`
    CREATE TABLE list (
      id TEXT PRIMARY KEY,
      room TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `)
  db.prepare("INSERT INTO list (id, room, title, created_at, updated_at) VALUES ('l1', 'r1', 'L', 'now', 'now')").run()

  runMigrations()

  const cols = db.prepare('PRAGMA table_info(list)').all().map(c => c.name)
  for (const c of ['last_editor_name', 'last_editor_color', 'edited_at']) assert.ok(cols.includes(c), c)
  // una lista anterior a la migración lee NULL (= "sin registro de modificación")
  const row = db.prepare('SELECT last_editor_name, edited_at FROM list WHERE id = ?').get('l1')
  assert.equal(row.last_editor_name, null)
  assert.equal(row.edited_at, null)
})

test('runMigrations permite avisos de varias salas sin perder las suscripciones que había', () => {
  db.exec(`
    CREATE TABLE room (name TEXT PRIMARY KEY);
    CREATE TABLE push_subscription (
      id         TEXT PRIMARY KEY,
      room       TEXT NOT NULL REFERENCES room(name) ON DELETE CASCADE,
      endpoint   TEXT UNIQUE NOT NULL,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO room VALUES ('a'), ('b');
    INSERT INTO push_subscription VALUES ('1', 'a', 'https://push/x', 'k', 's', 'now');
  `)

  runMigrations()
  runMigrations() // idempotente

  const insert = db.prepare('INSERT INTO push_subscription VALUES (?, ?, ?, ?, ?, ?)')
  insert.run('2', 'b', 'https://push/x', 'k', 's', 'now')
  assert.throws(() => insert.run('3', 'a', 'https://push/x', 'k', 's', 'now'), /UNIQUE/)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscription').get().n, 2)
  db.prepare('DELETE FROM room WHERE name = ?').run('b')
  assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscription').get().n, 1)
})

test('runMigrations da posición a los ítems antiguos respetando su orden', () => {
  db.exec(`CREATE TABLE list_item (
    id TEXT PRIMARY KEY, list_id TEXT NOT NULL, room TEXT NOT NULL, text TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  const insert = db.prepare('INSERT INTO list_item (id, list_id, room, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
  for (const [id, list, at] of [['b', 'l1', '2026-01-02'], ['a', 'l1', '2026-01-01'], ['x', 'l2', '2026-01-03']]) {
    insert.run(id, list, 'r1', id, at, at)
  }
  runMigrations()
  runMigrations()
  const rows = db.prepare('SELECT id, position FROM list_item ORDER BY list_id, position').all()
  assert.deepEqual(rows, [{ id: 'a', position: 1 }, { id: 'b', position: 2 }, { id: 'x', position: 1 }])
})

test('numera las listas y las notas anteriores al orden manual sin cambiar el que se veía', () => {
  for (const t of ['list_item', 'list', 'note']) db.exec(`DROP TABLE IF EXISTS ${t}`)
  db.exec('CREATE TABLE list (id TEXT PRIMARY KEY, room TEXT, title TEXT, created_at TEXT, updated_at TEXT)')
  db.exec('CREATE TABLE note (id TEXT PRIMARY KEY, room TEXT, title TEXT, body TEXT, created_at TEXT, updated_at TEXT)')
  for (const [id, room, at] of [['b', 'r', '2026-02-01'], ['a', 'r', '2026-01-01'], ['x', 's', '2026-03-01']]) {
    db.prepare('INSERT INTO list VALUES (?, ?, ?, ?, ?)').run(id, room, id, at, at)
    db.prepare('INSERT INTO note VALUES (?, ?, ?, ?, ?, ?)').run(id, room, id, '', at, at)
  }
  runMigrations()
  runMigrations()
  const positions = table => db.prepare(`SELECT id, position FROM ${table} ORDER BY room, position`).all().map(r => `${r.id}${r.position}`)
  assert.deepEqual(positions('list'), ['a1', 'b2', 'x1'])
  assert.deepEqual(positions('note'), ['b1', 'a2', 'x1'])
})

test('numera los marcadores anteriores al orden manual con los más nuevos arriba', () => {
  db.exec('DROP TABLE IF EXISTS bookmark')
  db.exec('CREATE TABLE bookmark (id TEXT PRIMARY KEY, room TEXT, created_at TEXT)')
  for (const [id, at] of [['viejo', '2026-01-01'], ['nuevo', '2026-02-01']]) {
    db.prepare('INSERT INTO bookmark VALUES (?, ?, ?)').run(id, 'r', at)
  }
  runMigrations()
  runMigrations()
  assert.deepEqual(db.prepare('SELECT id FROM bookmark ORDER BY position').all().map(r => r.id), ['nuevo', 'viejo'])
})

test('añade la fecha límite a ítems anteriores, vacía', () => {
  db.exec('DROP TABLE IF EXISTS list_item')
  db.exec('CREATE TABLE list_item (id TEXT PRIMARY KEY, list_id TEXT, created_at TEXT)')
  db.prepare('INSERT INTO list_item VALUES (?, ?, ?)').run('i', 'l', '2026-01-01')
  runMigrations()
  runMigrations()
  assert.equal(db.prepare('SELECT due_date FROM list_item').get().due_date, null)
})

test('quita la tabla y los huecos del menú por fechas, sin tocar la sala', () => {
  db.exec('DROP TABLE IF EXISTS room')
  db.exec('CREATE TABLE room (name TEXT PRIMARY KEY, password_hash TEXT, meal_slots TEXT)')
  db.exec("INSERT INTO room VALUES ('vieja', 'x', '[\"lunch\"]')")
  db.exec('CREATE TABLE IF NOT EXISTS meal (room TEXT, date TEXT)')
  runMigrations()
  runMigrations()
  assert.equal(db.prepare("SELECT password_hash FROM room WHERE name = 'vieja'").get().password_hash, 'x')
  assert.equal(db.prepare('PRAGMA table_info(room)').all().some(c => c.name === 'meal_slots'), false)
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'meal'").get(), undefined)
})
