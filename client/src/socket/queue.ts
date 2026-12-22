import { socket } from './client'
import { coalesce, roomOf, splitByRoom } from './queueRooms'

// Cola de escrituras para cuando no hay conexión (o el socket reconectó pero
// aún no ha vuelto a hacer join-room). Al recibir `access-granted` se vacía en
// orden. Las lecturas / auth / undo NO pasan por aquí.
interface Pending { event: string; payload: unknown }

const queue: Pending[] = []
let authedRoom: string | null = null
const listeners = new Set<() => void>()
// Salas perdidas o abandonadas: lo que se escriba al desmontar la pantalla (un
// guardado a medias) no debe quedar en la cola.
const dropped = new Set<string>()

function notify() { for (const fn of listeners) fn() }

export function onQueueChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function pendingCount(): number { return queue.length }

function ready(payload: unknown): boolean {
  return socket.connected && authedRoom !== null && roomOf(payload) === authedRoom
}

function enqueue(event: string, payload: unknown) {
  const room = roomOf(payload)
  if (room !== null && dropped.has(room)) return
  queue.splice(0, queue.length, ...coalesce(queue, { event, payload }))
  notify()
}

// Escritura sin ack: se envía ya si hay conexión, o se encola.
export function emitWrite(event: string, payload: unknown): void {
  if (ready(payload)) { socket.emit(event, payload); return }
  enqueue(event, payload)
}

// Escritura con ack: online → promesa real (timeout 5s); offline → encola sin
// ack y resuelve con `whenQueued` para no dejar la promesa colgada.
export function emitWriteAck<T>(event: string, payload: unknown, whenQueued: T): Promise<T> {
  if (ready(payload)) {
    return new Promise<T>(resolve => {
      socket.timeout(5000).emit(event, payload, (_err: unknown, res: T) => resolve(res ?? whenQueued))
    })
  }
  enqueue(event, payload)
  return Promise.resolve(whenQueued)
}

function flush() {
  if (!socket.connected || authedRoom === null) return
  const { matching, rest } = splitByRoom(queue, authedRoom)
  if (matching.length === 0) return
  queue.splice(0, queue.length, ...rest)
  for (const item of matching) socket.emit(item.event, item.payload)
  notify()
}

// Fuera de la sala (expulsado o cambiando a otra): lo que se escriba se guarda
// hasta volver a entrar en ella.
export function holdWrites(): void { authedRoom = null }

// Sin acceso a la sala, lo pendiente no debe enviarse ni al volver a entrar.
export function clearQueue(room: string): void {
  dropped.add(room)
  queue.splice(0, queue.length, ...splitByRoom(queue, room).rest)
  notify()
}

socket.on('access-granted', (payload: { room: { name: string } }) => { authedRoom = payload.room.name; dropped.delete(authedRoom); flush() })
socket.on('disconnect', () => { authedRoom = null })
