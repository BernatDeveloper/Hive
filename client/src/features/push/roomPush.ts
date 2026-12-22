import { socket, getStoredRooms } from '../../socket'
import { subscribeToPush, getCurrentSubscription } from '../../push'
import { isIOS } from '../../shared/installPrompt'
import { pushSupport, pushDefault, setPushOff, roomsToRegister } from './pushState'

export function currentPushSupport() {
  return pushSupport({
    hasApis: 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    ios: isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
    standalone: window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true,
  })
}

// Lo que dice el servidor; `null` si no contesta.
function serverStatus(room: string, endpoint: string): Promise<boolean | null> {
  return socket.timeout(5000)
    .emitWithAck('push-status', { room, endpoint })
    .then((res: { subscribed: boolean }) => res.subscribed, () => null)
}

// Registra el dispositivo en la sala y comprueba que el servidor lo tiene.
export async function registerRoomPush(room: string, sub: PushSubscription): Promise<boolean> {
  socket.emit('subscribe-push', { room, subscription: sub.toJSON() })
  return (await serverStatus(room, sub.endpoint)) === true
}

// El permiso vale para todo el dispositivo: se registran de una vez las demás
// salas guardadas, para que avisen aunque no se abran.
export function registerSavedRooms(sub: PushSubscription) {
  const rooms = roomsToRegister(getStoredRooms()).slice(0, 50)
  if (rooms.length) socket.emit('subscribe-push-saved', { subscription: sub.toJSON(), rooms }, () => {})
}

// Qué toca hacer en esta sala con este dispositivo (ver pushDefault).
export function roomPushDefault(room: string) {
  const support = currentPushSupport()
  return pushDefault(room, { support, permission: support === 'ok' ? Notification.permission : 'default' })
}

// Pide el permiso (tiene que llamarse desde un toque) y registra la sala.
export async function enableRoomPush(room: string): Promise<'on' | 'refused' | 'failed'> {
  try {
    const sub = await subscribeToPush()
    if (!sub) return Notification.permission === 'granted' ? 'failed' : 'refused'
    setPushOff(room, false)
    registerSavedRooms(sub)
    return await registerRoomPush(room, sub) ? 'on' : 'failed'
  } catch (err) {
    console.error('[push] enable', err)
    return 'failed'
  }
}

// Al entrar en una sala (y al reconectar): con el permiso ya dado, activa o
// repara el registro sin preguntar nada. Devuelve si la sala avisa.
export async function syncRoomPush(room: string): Promise<boolean> {
  if (roomPushDefault(room) !== 'enable') return false
  return await enableRoomPush(room) === 'on'
}

export function sendTestPush(room: string): Promise<{ ok: boolean; error?: string }> {
  return getCurrentSubscription().then(sub => {
    if (!sub) return { ok: false, error: 'Este dispositivo no está registrado. Desactiva y vuelve a activar los avisos.' }
    return socket.timeout(20_000)
      .emitWithAck('test-push', { room, endpoint: sub.endpoint })
      .then((res: { ok: boolean; error?: string }) => res, () => ({ ok: false, error: 'El servidor no ha respondido.' }))
  })
}
