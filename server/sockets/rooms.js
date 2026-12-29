import {
  BAD_CREDENTIALS, createRoom, verifyRoomAccess, hasPasswordHash, replacePasswordHash, getRoom, createSession, useSession, deleteSession, deletePushSubscription, updateRoomStyle, updateRoomTimezone, roomExists, countRooms,
  getEvents, getLists, getListItems, getNotes, getBookmarks, getExpenses, getExpensePeople, getExpenseAccounts, getRecurrences, getMeals, getMealSlots,
  getMenus, getMenuMeals, getActiveMenuId,
} from '../db/index.js'
import { hashPassword } from '../auth/password.js'
import { logger } from '../lib/logger.js'
import { createRateLimiter } from '../lib/rateLimit.js'
import { createConcurrencyLimiter } from '../lib/concurrency.js'
import { LIMITS } from '../config/limits.js'
import { ipOf } from '../http/ip.js'
import { isAuthedFor, markAuthed, unmarkAuthed, broadcast } from './helpers.js'
import { safeOn } from './handler.js'
import { emitPresence, setPresence, leavePresence, safeDeviceId } from './presence.js'
import { MAX, MIN_PASSWORD, str, parseRoomStyle } from './validate.js'

// Fuerza bruta: máx. 10 intentos de auth por IP y minuto.
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 10 })
const RATE_LIMITED = 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'

// Crear salas es raro; un script que las crea en bucle llenaría la base de datos.
const createRoomLimiter = createRateLimiter({ windowMs: 3_600_000, max: LIMITS.createRoomsPerHourPerIp })

// Acota cuántos scrypt corren a la vez (ver lib/concurrency.js).
const hashSlot = createConcurrencyLimiter({
  concurrency: LIMITS.passwordHashConcurrency,
  maxQueue: LIMITS.passwordHashQueue,
})
const SESSION_EXPIRED = 'Tu sesión en esta sala ya no es válida. Vuelve a entrar con la contraseña.'
const WRONG_CURRENT = 'La contraseña actual no es correcta'
const BUSY = 'El servidor está muy ocupado. Inténtalo de nuevo en unos segundos.'

const clientIp = socket => ipOf(socket.handshake.headers, socket.handshake.address).ip

function tooManyAttempts(socket) {
  const { allowed } = authLimiter(clientIp(socket))
  if (!allowed) {
    logger.warn(`rate-limit auth ip=${clientIp(socket)}`)
    socket.data.strike?.() // sumar a las faltas de la IP (sanciones en sockets/guard.js)
  }
  return !allowed
}

// Ejecuta una operación con scrypt en un hueco acotado. Con la cola llena
// devuelve null (el llamador responde "ocupado"); cualquier otro error sigue.
async function inHashSlot(task) {
  try {
    return await hashSlot.run(task)
  } catch (err) {
    if (err.code === 'BUSY') return null
    throw err
  }
}

// Saca de la sala a todos los sockets menos al que ha cambiado la contraseña.
// Sin esto seguirían recibiendo y escribiendo hasta reconectar.
function revokeOthers(io, name, keeper) {
  for (const other of io.of('/').sockets.values()) {
    if (other === keeper || !isAuthedFor(other, name)) continue
    unmarkAuthed(other, name)
    leavePresence(name, other.id)
    other.emit('access-revoked', { name })
  }
  emitPresence(io, name)
}

export function registerRoomHandlers(io, socket) {
  safeOn(socket, 'create-room', 'room-error', 'No se pudo crear la sala', async ({ name, password, timezone }) => {
    if (tooManyAttempts(socket)) return socket.emit('room-error', RATE_LIMITED)
    if (!str(name, MAX.roomName) || !str(password, MAX.password)) return
    if (password.length < MIN_PASSWORD) {
      return socket.emit('room-error', `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`)
    }
    // Antes de gastar cupo: un nombre ya cogido no cuenta como "sala creada".
    if (roomExists(name)) return socket.emit('room-error', 'El nombre de sala ya existe')

    const { ip, reliable } = ipOf(socket.handshake.headers, socket.handshake.address)
    // Con una IP no fiable (proxy sin declarar) el cupo sería para toda la app.
    if (reliable && !createRoomLimiter(ip).allowed) {
      socket.data.strike?.()
      return socket.emit('room-error', 'Has creado demasiadas salas. Espera un rato antes de crear otra.')
    }
    if (countRooms() >= LIMITS.maxRooms) {
      return socket.emit('room-error', 'No se pueden crear más salas en este momento.')
    }

    const result = await inHashSlot(() => createRoom(name, password, timezone))
    if (result === null) return socket.emit('room-error', BUSY)
    if (!result.ok) {
      socket.emit('room-error', result.error)
      return
    }
    markAuthed(socket, name)
    socket.emit('room-created', { name })
  })

  // Se entra con contraseña (y se recibe un token) o con el token de una vez
  // anterior. `reason: 'credentials'` distingue un rechazo definitivo del
  // límite de intentos y del "ocupado": solo entonces olvida el cliente la sala.
  safeOn(socket, 'join-room', 'access-denied', 'No se pudo acceder a la sala', async ({ name, password, token, editor_name, editor_color, device_id }) => {
    if (tooManyAttempts(socket)) return socket.emit('access-denied', RATE_LIMITED)
    if (!str(name, MAX.roomName)) return

    let room
    let sessionToken
    if (str(token, MAX.token)) {
      room = useSession(name, token) ? getRoom(name) : null
      if (!room) return socket.emit('access-denied', SESSION_EXPIRED, { reason: 'credentials' })
    } else {
      if (!str(password, MAX.password)) return
      const result = await inHashSlot(() => verifyRoomAccess(name, password))
      if (result === null) return socket.emit('access-denied', BUSY)
      if (!result.ok) return socket.emit('access-denied', result.error, { reason: 'credentials' })
      // La contraseña ha podido cambiar mientras se verificaba. De aquí a
      // `markAuthed` no hay ningún `await`.
      if (!hasPasswordHash(name, result.passwordHash)) {
        return socket.emit('access-denied', BAD_CREDENTIALS, { reason: 'credentials' })
      }
      room = result.room
      // Un segundo join del mismo socket (React en desarrollo lo manda dos
      // veces) reutiliza el token: sustituirlo dejaría al cliente con uno muerto.
      // Sin `await` entre la consulta y el alta, dos joins a la vez no se cruzan.
      socket.data.sessionTokens ??= new Map()
      const issued = socket.data.sessionTokens.get(name)
      sessionToken = issued && useSession(name, issued) ? issued : createSession(name, safeDeviceId(device_id))
      socket.data.sessionTokens.set(name, sessionToken)
    }

    markAuthed(socket, name)
    setPresence(name, socket.id, editor_name, editor_color, device_id)
    socket.emit('access-granted', {
      room,
      events: getEvents(name),
      lists: getLists(name),
      listItems: getListItems(name),
      notes: getNotes(name),
      bookmarks: getBookmarks(name),
      expenses: getExpenses(name),
      expensePeople: getExpensePeople(name),
      expenseAccounts: getExpenseAccounts(name),
      expenseRecurrences: getRecurrences(name),
      expensePersonDelete: true,
      meals: getMeals(name),
      mealSlots: getMealSlots(name),
      menus: getMenus(name),
      menuMeals: getMenuMeals(name),
      activeMenuId: getActiveMenuId(name),
      ...(sessionToken && { session_token: sessionToken }),
    })
    emitPresence(io, name) // el socket ya está en la room → cuenta correcta
  })

  // Cambiar la contraseña: hay que estar dentro Y saber la actual. Responde
  // por ack y deja fuera a todos los demás (sesiones, sockets y avisos push).
  safeOn(socket, 'change-room-password', 'room-error', 'No se pudo cambiar la contraseña', async (payload, ack) => {
    if (typeof ack !== 'function') return
    const fail = error => ack({ ok: false, error })
    const { name, currentPassword, newPassword, device_id, pushEndpoint } = payload ?? {}
    if (!str(name, MAX.roomName) || !isAuthedFor(socket, name)) return fail('No estás dentro de esta sala')
    if (tooManyAttempts(socket)) return fail(RATE_LIMITED)
    if (!str(currentPassword, MAX.password)) return fail(WRONG_CURRENT)
    if (typeof newPassword !== 'string' || newPassword.length < MIN_PASSWORD) {
      return fail(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`)
    }
    if (newPassword.length > MAX.password) return fail('La contraseña nueva es demasiado larga')
    if (newPassword === currentPassword) return fail('La contraseña nueva debe ser distinta de la actual')

    const current = await inHashSlot(() => verifyRoomAccess(name, currentPassword))
    if (current === null) return fail(BUSY)
    if (!current.ok) return fail(WRONG_CURRENT)
    const hash = await inHashSlot(() => hashPassword(newPassword))
    if (hash === null) return fail(BUSY)

    // A partir de aquí todo es síncrono: nadie se cuela entre medias.
    const keepEndpoint = str(pushEndpoint, MAX.pushEndpoint) ? pushEndpoint : null
    if (!replacePasswordHash(name, current.passwordHash, hash, keepEndpoint)) {
      return fail('La contraseña ha cambiado mientras tanto')
    }
    revokeOthers(io, name, socket)
    const sessionToken = createSession(name, safeDeviceId(device_id))
    socket.data.sessionTokens ??= new Map()
    socket.data.sessionTokens.set(name, sessionToken)
    ack({ ok: true, session_token: sessionToken })
  })

  // Salir de la sala sin cerrar la conexión: sin esto el socket seguía
  // recibiendo sus difusiones al entrar en otra. El token se borra aunque este
  // socket no haya entrado (quien salió sin conexión lo envía al volver):
  // tenerlo es la prueba de que la sesión es suya.
  safeOn(socket, 'leave-room', 'room-error', 'No se pudo salir de la sala', (payload, ack) => {
    const name = payload?.name
    if (str(name, MAX.roomName)) {
      // Los avisos de la sala se van con ella. Hay que estar dentro o tener
      // una sesión válida (quien salió sin conexión no ha entrado aún).
      const proven = isAuthedFor(socket, name) || (str(payload.token, MAX.token) && useSession(name, payload.token))
      if (proven && str(payload.pushEndpoint, MAX.pushEndpoint)) deletePushSubscription(payload.pushEndpoint, name)
      if (str(payload.token, MAX.token)) deleteSession(name, payload.token)
      if (isAuthedFor(socket, name)) {
        unmarkAuthed(socket, name)
        leavePresence(name, socket.id)
        emitPresence(io, name)
      }
    }
    if (typeof ack === 'function') ack()
  })

  // La clave de sala aquí es `name`, no `room` — no encaja en safeAuthedOn.
  safeOn(socket, 'update-room-style', 'room-error', 'No se pudo actualizar el estilo de la sala', ({ name, styles }) => {
    if (!str(name, MAX.roomName) || !isAuthedFor(socket, name)) return
    const parsed = parseRoomStyle(styles)
    if (!parsed) return
    const updatedRoom = updateRoomStyle(name, parsed)
    broadcast(io, name, 'style-updated', updatedRoom)
  })

  // Evento propio (no se mezcla con update-room-style): cambia la zona de la
  // sala, que solo afecta al instante en que disparan los recordatorios push.
  safeOn(socket, 'update-room-timezone', 'room-error', 'No se pudo actualizar la zona horaria', ({ name, timezone }) => {
    if (!str(name, MAX.roomName) || !isAuthedFor(socket, name)) return
    if (!str(timezone, MAX.timezone)) return
    const updated = updateRoomTimezone(name, timezone)
    broadcast(io, name, 'room-timezone-updated', updated)
  })
}
