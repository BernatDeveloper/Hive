import { socket } from '../../socket'
import { subscribeToPush, getCurrentSubscription } from '../../push'
import { isIOS } from '../../shared/installPrompt'
import { pushSupport, wantsPush, setPushWanted } from './pushState'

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

// Al entrar en una sala (y al reconectar): repara el registro sin preguntar
// nada. Devuelve si la sala avisa a este dispositivo.
export async function syncRoomPush(room: string): Promise<boolean> {
  if (currentPushSupport() !== 'ok' || Notification.permission !== 'granted') return false
  let sub = await getCurrentSubscription()
  if (wantsPush(room)) {
    // Con el permiso ya dado no se vuelve a preguntar.
    sub ??= await subscribeToPush().catch(() => null)
    return sub ? registerRoomPush(room, sub) : false
  }
  if (!sub) return false
  // Activados antes de que se guardara la preferencia: se adopta lo que hay.
  const subscribed = (await serverStatus(room, sub.endpoint)) === true
  if (subscribed) setPushWanted(room, true)
  return subscribed
}

export function sendTestPush(room: string): Promise<{ ok: boolean; error?: string }> {
  return getCurrentSubscription().then(sub => {
    if (!sub) return { ok: false, error: 'Este dispositivo no está registrado. Desactiva y vuelve a activar los avisos.' }
    return socket.timeout(20_000)
      .emitWithAck('test-push', { room, endpoint: sub.endpoint })
      .then((res: { ok: boolean; error?: string }) => res, () => ({ ok: false, error: 'El servidor no ha respondido.' }))
  })
}
