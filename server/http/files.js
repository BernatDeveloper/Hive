import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { useSession, insertFile, getFile, roomFileBytes, totalFileBytes, countInRoom } from '../db/index.js'
import { detectType } from '../services/fileType.js'
import { ensureFilesDir, filePath, partPath, removeFile, uploads, pendingFiles } from '../services/fileStore.js'
import { createRateLimiter } from '../lib/rateLimit.js'
import { LIMITS } from '../config/limits.js'
import { MAX, str } from '../sockets/validate.js'
import { broadcast } from '../sockets/helpers.js'
import { ipOf } from './ip.js'

// Única excepción a "los datos van por Socket.io": un fichero no cabe en un
// mensaje. Autenticación: `X-Room` (URI-encoded) + el token de sesión en
// `Authorization`, nunca en la URL.

const MAX_NAME = 200

function decode(value) {
  if (typeof value !== 'string') return ''
  try { return decodeURIComponent(value) } catch { return '' }
}

// La sala si el token la abre; si no, null.
function authorizedRoom(req) {
  const room = decode(req.headers['x-room'])
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
  return str(room, MAX.roomName) && str(token, MAX.token) && useSession(room, token) ? room : null
}

// Sin ruta ni caracteres de control, conservando la extensión si hay que recortar.
function cleanName(raw) {
  const name = decode(raw).split(/[/\\]/).pop().replace(/\p{Cc}/gu, '').trim()
  if (name.length <= MAX_NAME) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot).slice(0, 10) : ''
  return name.slice(0, MAX_NAME - ext.length) + ext
}

// Lo que ocupa (o va a ocupar) disco: filas, borrados aún deshacibles y subidas en curso.
function usage(room) {
  const extra = [...pendingFiles(), ...uploads.values()]
  const sum = list => list.reduce((total, f) => total + f.size, 0)
  const own = extra.filter(f => f.room === room)
  return {
    roomBytes: roomFileBytes(room) + sum(own),
    totalBytes: totalFileBytes() + sum(extra),
    roomFiles: countInRoom('file', room) + own.length,
  }
}

function quotaError(room, size) {
  if (size > LIMITS.maxFileBytes) return [413, 'file-too-large']
  const { roomBytes, totalBytes, roomFiles } = usage(room)
  if (roomFiles >= LIMITS.maxPerRoom.file) return [409, 'too-many-files']
  if (roomBytes + size > LIMITS.maxRoomFileBytes) return [409, 'room-full']
  if (totalBytes + size > LIMITS.maxTotalFileBytes) return [507, 'server-full']
  return null
}

// Contesta sin leer el cuerpo; se descarta para que el navegador reciba la respuesta.
function reject(req, res, status, error) {
  req.resume()
  res.status(status).json({ error })
}

function uploadAllowed(checkRate, req) {
  const { ip, reliable } = ipOf(req.headers, req.socket.remoteAddress)
  return !reliable || checkRate(ip).allowed
}

async function upload(checkRate, req, res) {
  const room = authorizedRoom(req)
  if (!room) return reject(req, res, 401, 'unauthorized')
  if (!uploadAllowed(checkRate, req)) return reject(req, res, 429, 'too-many-requests')
  // Node no deja que el cuerpo pase del Content-Length declarado.
  const size = Number(req.headers['content-length'] ?? NaN)
  if (!Number.isInteger(size)) return reject(req, res, 411, 'length-required')
  const name = cleanName(req.headers['x-file-name'])
  if (!name) return reject(req, res, 415, 'type-not-allowed')
  const refused = quotaError(room, size)
  if (refused) return reject(req, res, ...refused)

  const id = randomUUID()
  uploads.set(id, { room, size })
  try {
    ensureFilesDir()
    await pipeline(req, createWriteStream(partPath(id)))
    const mime = detectType(name, await readFile(partPath(id)))
    if (!mime) return res.status(415).json({ error: 'type-not-allowed' })
    // La sesión ha podido caer mientras se subía (cambio de contraseña).
    if (!authorizedRoom(req)) return res.status(401).json({ error: 'unauthorized' })
    await rename(partPath(id), filePath(id))
    const file = insertFile({
      id, room, name, mime, size,
      editorName: decode(req.headers['x-editor-name']),
      editorColor: req.headers['x-editor-color'],
    })
    broadcast(req.app.locals.io, room, 'file-created', file)
    res.status(201).json(file)
  } catch (err) {
    removeFile(filePath(id))
    if (err.code === 'ENOSPC') return res.status(507).json({ error: 'server-full' })
    if (req.destroyed && !req.complete) return // subida cortada por el cliente
    throw err
  } finally {
    removeFile(partPath(id))
    uploads.delete(id)
  }
}

async function download(req, res) {
  const room = authorizedRoom(req)
  if (!room) return res.status(401).json({ error: 'unauthorized' })
  const file = getFile(req.params.id)
  if (!file || file.room !== room || !existsSync(filePath(file.id))) return res.status(404).json({ error: 'not-found' })
  res.writeHead(200, {
    'Content-Type': file.mime,
    'Content-Length': file.size,
    // encodeURIComponent deja sin codificar ' ( ) *, que aquí no valen.
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
    'Cache-Control': 'private, no-store',
  })
  await pipeline(createReadStream(filePath(file.id)), res).catch(() => res.destroy())
}

export function registerFileRoutes(app) {
  const checkRate = createRateLimiter({ windowMs: 60_000, max: LIMITS.uploadsPerMinutePerIp })
  app.post('/files', (req, res) => upload(checkRate, req, res))
  app.get('/files/:id', download)
}
