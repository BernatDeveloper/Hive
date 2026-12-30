import { extname } from 'node:path'
import { getFile, deleteFile, renameFile } from '../db/index.js'
import { stash } from '../services/undo.js'
import { filePath, removeFile } from '../services/fileStore.js'
import { cleanName } from '../services/fileName.js'
import { broadcast } from './helpers.js'
import { safeAuthedOn } from './handler.js'
import { MAX, str } from './validate.js'

// La subida y la descarga van por HTTP (http/files.js).
export function registerFileHandlers(io, socket) {
  // La extensión no cambia: decide el tipo, comprobado al subir.
  safeAuthedOn(socket, 'rename-file', 'file-error', { message: 'No se pudo cambiar el nombre' }, ({ room, id, name }) => {
    if (!str(id, MAX.id) || typeof name !== 'string') return
    const file = getFile(id)
    if (!file || file.room !== room) return
    const next = cleanName(name)
    const ext = extname(next)
    if (ext.toLowerCase() !== extname(file.name).toLowerCase() || !next.slice(0, -ext.length).trim() || next === file.name) return
    renameFile(id, next)
    broadcast(io, room, 'file-updated', { ...file, name: next })
  })

  safeAuthedOn(socket, 'delete-file', 'file-error', { message: 'No se pudo eliminar el fichero' }, ({ room, id }, ack) => {
    if (!str(id, MAX.id)) return
    const file = getFile(id)
    if (!file || file.room !== room) return
    deleteFile(id)
    broadcast(io, room, 'file-deleted', id)
    // El contenido sigue en disco hasta que ya no se pueda deshacer.
    const undoToken = stash(room, { kind: 'file', file }, () => removeFile(filePath(id)))
    ack?.({ undoToken, label: `Fichero «${file.name}»` })
  })
}
