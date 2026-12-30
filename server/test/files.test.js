import { test, before, after, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, writeFileSync, existsSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import { db } from '../db/connection.js'
import { config } from '../config/env.js'
import { LIMITS } from '../config/limits.js'
import { sweepFiles } from '../services/fileStore.js'
import { startTestServer, connect, once, emitAck } from './helpers.js'

let server
const sockets = []
const original = { ...LIMITS, maxPerRoom: { ...LIMITS.maxPerRoom } }

before(async () => { server = await startTestServer() })
after(async () => { await server.close(); db.close() })
beforeEach(() => { Object.assign(LIMITS, original, { maxPerRoom: { ...original.maxPerRoom } }) })
afterEach(() => { for (const s of sockets.splice(0)) s.close() })

const PDF = Buffer.from('%PDF-1.7\nhola')
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')])
const zip = (...names) => Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from(names.join('\0'))])
const XLSX = zip('[Content_Types].xml', 'xl/workbook.xml')

let ips = 0
async function room() {
  const ip = `10.90.${Math.floor(++ips / 250)}.${ips % 250}`
  const name = 'files ñ/' + Math.random().toString(36).slice(2, 9)
  const s = connect(server.url, ip)
  sockets.push(s)
  await once(s, 'connect')
  s.emit('create-room', { name, password: 'test1234' })
  await once(s, 'room-created')
  s.emit('join-room', { name, password: 'test1234' })
  const granted = await once(s, 'access-granted')
  return { s, name, ip, token: granted.session_token, granted }
}

const headers = ({ name, token, ip }, extra = {}) => ({
  authorization: `Bearer ${token}`,
  'x-room': encodeURIComponent(name),
  'x-forwarded-for': ip,
  ...extra,
})

async function upload(r, filename, body, extra = {}) {
  const res = await fetch(`${server.url}/files`, {
    method: 'POST',
    headers: headers(r, { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(filename), ...extra }),
    body,
  })
  return { status: res.status, body: await res.json() }
}

const download = (r, id) => fetch(`${server.url}/files/${id}`, { headers: headers(r) })
const onDisk = () => readdirSync(config.filesDir).sort()
async function files(r) {
  r.s.emit('join-room', { name: r.name, password: 'test1234' })
  return (await once(r.s, 'access-granted')).files
}

test('subir avisa a la sala, se lista y se descarga igual, como adjunto', async () => {
  const r = await room()
  const created = once(r.s, 'file-created')
  const { status, body } = await upload(r, 'Reserva año.pdf', PDF, {
    'x-editor-name': encodeURIComponent('Ana'), 'x-editor-color': '#FF0000',
  })
  assert.equal(status, 201)
  assert.deepEqual(await created, body)
  assert.deepEqual(Object.keys(body).sort(), ['added_by_color', 'added_by_name', 'created_at', 'id', 'mime', 'name', 'room', 'size'])
  assert.equal(body.mime, 'application/pdf')
  assert.equal(body.size, PDF.length)
  assert.equal(body.added_by_name, 'Ana')
  assert.deepEqual(await files(r), [body])

  const res = await download(r, body.id)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
  assert.equal(res.headers.get('content-disposition'), "attachment; filename*=UTF-8''Reserva%20a%C3%B1o.pdf")
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PDF)
})

test('sin token válido no se sube ni se descarga, y un token no abre otra sala', async () => {
  const a = await room()
  const b = await room()
  const { body } = await upload(a, 'a.pdf', PDF)

  assert.equal((await upload({ ...a, token: 'inventado' }, 'x.pdf', PDF)).status, 401)
  assert.equal((await upload({ ...a, token: b.token }, 'x.pdf', PDF)).status, 401)
  assert.equal((await fetch(`${server.url}/files/${body.id}`)).status, 401)
  assert.equal((await download({ ...a, token: 'inventado' }, body.id)).status, 401)
  assert.equal((await download(b, body.id)).status, 404)
})

test('se admiten los formatos previstos según su contenido', async () => {
  const r = await room()
  const cases = [
    ['a.pdf', PDF], ['a.png', PNG], ['a.JPG', JPG], ['a.jpeg', JPG], ['a.webp', WEBP],
    ['a.xlsx', XLSX], ['a.csv', Buffer.from('nombre;año\nAna;1\n', 'latin1')],
  ]
  for (const [name, body] of cases) assert.equal((await upload(r, name, body)).status, 201, name)
})

test('se rechaza lo que no coincide o no está permitido, sin dejar restos', async () => {
  const r = await room()
  const before = onDisk()
  const cases = [
    ['falso.pdf', PNG], ['foto.png', Buffer.from('<svg/>')], ['a.svg', Buffer.from('<svg/>')],
    ['a.html', Buffer.from('<html>')], ['a.xlsx', zip('[Content_Types].xml', 'word/document.xml')],
    ['a.csv', Buffer.from([1, 0, 2])], ['sinextension', PDF], ['vacio.csv', Buffer.alloc(0)],
  ]
  for (const [name, body] of cases) {
    const res = await upload(r, name, body)
    assert.equal(res.status, 415, name)
    assert.equal(res.body.error, 'type-not-allowed')
  }
  assert.deepEqual(onDisk(), before)
  assert.deepEqual(await files(r), [])
})

test('cada límite responde con su código', async () => {
  const r = await room()
  LIMITS.maxFileBytes = PDF.length
  LIMITS.maxRoomFileBytes = PDF.length * 2
  const big = await upload(r, 'a.pdf', Buffer.concat([PDF, PDF]))
  assert.deepEqual([big.status, big.body.error], [413, 'file-too-large'])

  assert.equal((await upload(r, 'a.pdf', PDF)).status, 201)
  assert.equal((await upload(r, 'b.pdf', PDF)).status, 201)
  const full = await upload(r, 'c.pdf', PDF)
  assert.deepEqual([full.status, full.body.error], [409, 'room-full'])

  LIMITS.maxTotalFileBytes = 1
  const server507 = await upload(await room(), 'a.pdf', PDF)
  assert.deepEqual([server507.status, server507.body.error], [507, 'server-full'])
})

test('límite de ficheros por sala', async () => {
  const r = await room()
  LIMITS.maxPerRoom.file = 1
  assert.equal((await upload(r, 'a.pdf', PDF)).status, 201)
  assert.equal((await upload(r, 'b.pdf', PDF)).body.error, 'too-many-files')
})

test('límite de subidas por minuto y por IP', async () => {
  const r = await room()
  LIMITS.uploadsPerMinutePerIp = 1 // se lee al crear la app
  const limited = await startTestServer()
  const url = server.url
  server.url = limited.url
  try {
    assert.equal((await upload(r, 'a.pdf', PDF)).status, 201)
    const res = await upload(r, 'b.pdf', PDF)
    assert.deepEqual([res.status, res.body.error], [429, 'too-many-requests'])
  } finally {
    server.url = url
    await limited.close()
  }
})

test('sin Content-Length no se acepta', async () => {
  const r = await room()
  const status = await new Promise((resolve, reject) => {
    const req = request(`${server.url}/files`, { method: 'POST', headers: headers(r, { 'x-file-name': 'a.pdf', 'transfer-encoding': 'chunked' }) }, res => { res.resume(); resolve(res.statusCode) })
    req.on('error', reject)
    req.end(PDF)
  })
  assert.equal(status, 411)
})

test('una subida cortada no deja restos ni ocupa cupo', async () => {
  const r = await room()
  const before = onDisk()
  LIMITS.maxRoomFileBytes = 100
  const req = request(`${server.url}/files`, { method: 'POST', headers: headers(r, { 'x-file-name': 'a.pdf', 'content-length': '100' }) })
  req.on('error', () => {})
  req.write(PDF)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal((await upload(r, 'b.pdf', PDF)).body.error, 'room-full', 'la subida en curso reserva sitio')
  req.destroy()
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.deepEqual(onDisk(), before)
  assert.equal((await upload(r, 'b.pdf', PDF)).status, 201)
})

test('borrar permite deshacer; el disco se libera al caducar', async (t) => {
  const r = await room()
  const { body } = await upload(r, 'a.pdf', PDF)
  LIMITS.maxRoomFileBytes = PDF.length

  const deleted = once(r.s, 'file-deleted')
  const ack = await emitAck(r.s, 'delete-file', { room: r.name, id: body.id })
  assert.equal(await deleted, body.id)
  assert.ok(ack.undoToken)
  assert.ok(existsSync(join(config.filesDir, body.id)), 'sigue en disco mientras se puede deshacer')
  sweepFiles()
  assert.ok(existsSync(join(config.filesDir, body.id)), 'la limpieza no lo toca')
  assert.equal((await upload(r, 'b.pdf', PDF)).body.error, 'room-full', 'aún ocupa sitio')

  const restored = once(r.s, 'file-created')
  assert.equal((await emitAck(r.s, 'undo-delete', { room: r.name, token: ack.undoToken })).ok, true)
  assert.deepEqual(await restored, body)
  assert.equal((await download(r, body.id)).status, 200)

  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { stash } = await import('../services/undo.js')
  let expired = false
  stash('x', { kind: 'test' }, () => { expired = true })
  t.mock.timers.tick(12_000)
  assert.ok(expired)
})

test('no se puede borrar el fichero de otra sala', async () => {
  const a = await room()
  const b = await room()
  const { body } = await upload(a, 'a.pdf', PDF)
  b.s.emit('delete-file', { room: b.name, id: body.id })
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal((await files(a)).length, 1)
})

test('renombrar: avisa a la sala, sin cambiar la extensión ni tocar otras salas', async () => {
  const r = await room()
  const other = await room()
  const { body } = await upload(r, 'a.pdf', PDF)

  const updated = once(r.s, 'file-updated')
  other.s.emit('rename-file', { room: other.name, id: body.id, name: 'ajeno.pdf' })
  for (const name of ['b.png', '.pdf', 'sin extension', 42]) r.s.emit('rename-file', { room: r.name, id: body.id, name })
  r.s.emit('rename-file', { room: r.name, id: body.id, name: '../ruta/Factura año.PDF' })
  // Solo la última es válida.
  assert.deepEqual(await updated, { ...body, name: 'Factura año.PDF' })
  assert.deepEqual((await files(r)).map(f => f.name), ['Factura año.PDF'])
})

test('la limpieza borra huérfanos y restos de subidas', async () => {
  const r = await room()
  const { body } = await upload(r, 'a.pdf', PDF)
  writeFileSync(join(config.filesDir, 'huerfano'), 'x')
  writeFileSync(join(config.filesDir, 'viejo.part'), 'x')
  sweepFiles()
  assert.ok(onDisk().includes(body.id))
  assert.ok(!onDisk().includes('huerfano'))
  assert.ok(!onDisk().includes('viejo.part'))

  db.prepare('DELETE FROM room WHERE name = ?').run(r.name)
  sweepFiles()
  assert.ok(!onDisk().includes(body.id))
})

test('el navegador puede mandar las cabeceras desde un origen permitido', async () => {
  const res = await fetch(`${server.url}/files`, {
    method: 'OPTIONS',
    headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,x-room,x-file-name' },
  })
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  assert.match(res.headers.get('access-control-allow-headers'), /authorization/)
})
