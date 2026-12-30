import { io } from 'socket.io-client'
import { getIdentity, getDeviceId } from '../features/identity/identity'
import { getCurrentSubscription } from '../push'
import { parseSavedRooms, upsertRoom, removeRoom, toRemembered, wasReplaced } from './session'
import type { RememberedRoom, SavedRooms } from './session'

export const SERVER_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001'

export const socket = io(SERVER_URL, {
  timeout: 8000,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
})

const STORAGE_KEY = 'rememberedRooms'
const LEGACY_KEY = 'rememberedRoom' // una sola sala (versiones anteriores)

let currentRoom: RememberedRoom | null = null

// Salas guardadas en localStorage: permiten volver a entrar sin escribir la
// contraseña. Se guarda el token de sesión, no la contraseña (ver session.ts).
function loadRooms(): SavedRooms {
  try {
    return parseSavedRooms(localStorage.getItem(STORAGE_KEY), localStorage.getItem(LEGACY_KEY))
  } catch {
    return { rooms: [], last: null } // localStorage no disponible
  }
}

function saveRooms(saved: SavedRooms) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
    localStorage.removeItem(LEGACY_KEY)
  } catch { /* localStorage no disponible */ }
}

export function rememberRoom(sent: RememberedRoom, sessionToken?: string) {
  currentRoom = toRemembered(sent, sessionToken)
  saveRooms(upsertRoom(loadRooms(), currentRoom))
}

export function forgetRoom(name: string) {
  if (currentRoom?.name === name) currentRoom = null
  saveRooms(removeRoom(loadRooms(), name))
}

// La versión guardada de la sala actual manda sobre la de memoria: otra pestaña
// puede haber entrado de nuevo, lo que sustituye el token de este dispositivo.
function latestCredentials(name: string): RememberedRoom | null {
  return getStoredRoom(name) ?? (currentRoom?.name === name ? currentRoom : null)
}

// Para las rutas HTTP (ficheros), que se autentican con el token de la sala.
export function getSessionToken(name: string): string | null {
  const room = latestCredentials(name)
  return room && 'token' in room ? room.token : null
}

// "Salir de la sala": además de olvidarla aquí, el servidor debe sacar este
// socket de ella y borrar la sesión. Sin conexión, socket.io guarda el mensaje
// y lo envía al volver.
export function leaveRoom(name: string) {
  const room = latestCredentials(name)
  const token = room && 'token' in room ? room.token : undefined
  forgetRoom(name)
  // Con el endpoint, el servidor deja de avisar de esta sala a este dispositivo.
  getCurrentSubscription()
    .catch(() => null)
    .then(sub => socket.emit('leave-room', { name, token, pushEndpoint: sub?.endpoint }))
}

// "Cambiar de sala": el socket sale de ella, pero la sesión y los avisos se
// conservan para volver cuando se quiera.
export function switchRoom(name: string) {
  currentRoom = null
  socket.emit('leave-room', { name })
}

// Reintenta entrar en la sala de esta sesión (ver useRoomLost).
export function rejoinRoom() {
  if (!socket.connected || !currentRoom) return
  currentRoom = latestCredentials(currentRoom.name) ?? currentRoom
  socket.emit('join-room', buildJoinPayload(currentRoom))
}

// ¿Ha guardado otra pestaña credenciales más nuevas que las de esta?
export function hasNewerCredentials(): boolean {
  return wasReplaced(currentRoom, currentRoom && getStoredRoom(currentRoom.name))
}

export type ChangePasswordResult = { ok: true } | { ok: false; error: string }

const NO_CONNECTION = 'Sin conexión. Inténtalo cuando vuelva.'
// El servidor pudo aplicar el cambio y perderse la respuesta.
const NO_ANSWER = 'No ha llegado la respuesta. Puede que la contraseña haya cambiado: si te saca de la sala, entra con la nueva.'

// No pasa por la cola offline: un cambio de contraseña no debe aplicarse más tarde.
export async function changeRoomPassword(name: string, currentPassword: string, newPassword: string, pushEndpoint?: string): Promise<ChangePasswordResult> {
  if (!socket.connected) return { ok: false, error: NO_CONNECTION }
  let res: { ok: true; session_token: string } | { ok: false; error: string }
  try {
    res = await socket.timeout(10_000).emitWithAck('change-room-password', {
      name, currentPassword, newPassword, device_id: getDeviceId(), pushEndpoint,
    })
  } catch {
    return { ok: false, error: NO_ANSWER }
  }
  if (!res.ok) return res
  rememberRoom({ name, token: res.session_token })
  return { ok: true }
}

// Leer lo guardado NO toca `currentRoom`: el re-join automático en 'connect'
// solo debe activarse tras un join explícito de esta sesión (rememberRoom).
export function getStoredRooms(): RememberedRoom[] {
  return loadRooms().rooms
}

export function getStoredRoom(name: string): RememberedRoom | null {
  return loadRooms().rooms.find(room => room.name === name) ?? null
}

export function getLastRoom(): RememberedRoom | null {
  const { last } = loadRooms()
  return last ? getStoredRoom(last) : null
}

// Payload de join-room: credenciales (token o contraseña) + identidad de
// dispositivo (nombre/color para la presencia y la atribución, device_id para
// recordarlo como miembro de la sala). La identidad se lee fresca en cada
// llamada — nunca se cachea, para no reemitir un nombre desactualizado si el
// usuario se renombró.
export function buildJoinPayload(room: RememberedRoom) {
  const identity = getIdentity(room.name)
  return { ...room, editor_name: identity.name, editor_color: identity.color, device_id: getDeviceId() }
}

// Al reconectar (reinicio del servidor, corte de red), el socket es nuevo
// para el servidor: sin autorización de escritura, sin pertenencia a la room
// y sin identidad de presencia. Re-emitir join-room recupera las tres de golpe.
socket.on('connect', rejoinRoom)

// Si aún se guardaba la contraseña y una reconexión ya trae token (el servidor
// se ha actualizado con la app abierta), se cambia en el momento.
socket.on('access-granted', (payload: { room: { name: string }; session_token?: string }) => {
  if (payload.session_token && currentRoom && 'password' in currentRoom && currentRoom.name === payload.room.name) {
    rememberRoom(currentRoom, payload.session_token)
  }
})
