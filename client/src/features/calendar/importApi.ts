import { socket } from '../../socket'
import { getIdentity } from '../identity/identity'
import type { ImportedEvent } from './icsImport'

// Importar no pasa por la cola offline: necesita respuesta del servidor.
type Result<T> = ({ ok: true } & T) | { ok: false; error: string }

const OFFLINE = 'Sin respuesta del servidor. Comprueba la conexión e inténtalo de nuevo.'

function request<T>(event: string, payload: unknown): Promise<Result<T>> {
  if (!socket.connected) return Promise.resolve({ ok: false, error: OFFLINE })
  return new Promise(resolve => {
    socket.timeout(15_000).emit(event, payload, (err: unknown, res?: Result<T>) => {
      resolve(err || !res ? { ok: false, error: OFFLINE } : res)
    })
  })
}

export function sendImportBatch(room: string, importId: string, events: ImportedEvent[]) {
  const identity = getIdentity(room)
  return request<{ added: number; skipped: number }>('import-events', {
    room, importId, events, editor_name: identity.name, editor_color: identity.color,
  })
}

export function undoImport(room: string, importId: string) {
  return request<{ removed: number }>('undo-import', { room, importId })
}
