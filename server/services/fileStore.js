import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { config } from '../config/env.js'
import { getFileIds } from '../db/files.js'
import { allPendingEntries } from './undo.js'
import { logger } from '../lib/logger.js'

// El nombre en disco es siempre un UUID del servidor, nunca el del usuario.
export const filePath = id => join(config.filesDir, id)
export const partPath = id => `${filePath(id)}.part`
export const ensureFilesDir = () => mkdirSync(config.filesDir, { recursive: true })
export const removeFile = path => rmSync(path, { force: true })

// Subidas en curso: id → { room, size }. Reservan cupo.
export const uploads = new Map()

export const pendingFiles = () => allPendingEntries().filter(e => e.kind === 'file').map(e => e.file)

// Borra del disco lo que ya no tiene fila: salas eliminadas, borrados cuyo
// plazo cortó un reinicio y restos de subidas.
export function sweepFiles() {
  ensureFilesDir()
  const keep = new Set([...getFileIds(), ...pendingFiles().map(f => f.id), ...[...uploads.keys()].map(id => `${id}.part`)])
  const orphans = readdirSync(config.filesDir).filter(name => !keep.has(name))
  for (const name of orphans) removeFile(filePath(name))
  if (orphans.length > 0) logger.info(`Ficheros huérfanos borrados: ${orphans.length}`)
}

export function startFileSweeper() {
  sweepFiles()
  setInterval(() => {
    try { sweepFiles() } catch (err) { logger.error('files', err) }
  }, 60 * 60 * 1000)
}
