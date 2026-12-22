import type { RememberedRoom } from '../../socket/session'

export type PushSupport = 'ok' | 'ios-needs-install' | 'unsupported'

interface Environment {
  hasApis: boolean
  ios: boolean // iPhone o iPad
  standalone: boolean // abierta como app instalada
}

// En iPhone y iPad, Web Push solo existe dentro de la app añadida a la pantalla
// de inicio (iOS 16.4+): en una pestaña las APIs ni aparecen.
export function pushSupport({ hasApis, ios, standalone }: Environment): PushSupport {
  if (hasApis) return 'ok'
  return ios && !standalone ? 'ios-needs-install' : 'unsupported'
}

// Los avisos van activados por defecto, así que solo se recuerda lo contrario:
// las salas en las que se han apagado a propósito.
const OFF = 'pushOffRooms'
// «Ahora no» vale para todo el dispositivo (no se insiste sala por sala) y se
// vuelve a preguntar pasada una semana.
const DISMISSED = 'pushPromptDismissed'
const REMIND_AGAIN_MS = 7 * 24 * 60 * 60 * 1000

function offRooms(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OFF) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch { /* localStorage no disponible */ }
}

export function setPushOff(room: string, off: boolean) {
  const rooms = offRooms().filter(r => r !== room)
  if (off) rooms.push(room)
  store(OFF, JSON.stringify(rooms))
}

// Las salas guardadas en las que activar los avisos sin entrar en ellas: las
// que tienen sesión y no se han apagado a propósito.
export function roomsToRegister(saved: RememberedRoom[]): { name: string; token: string }[] {
  const off = offRooms()
  return saved.flatMap(room => 'token' in room && !off.includes(room.name) ? [{ name: room.name, token: room.token }] : [])
}

export function dismissPushPrompt(now = Date.now()) {
  store(DISMISSED, String(now))
}

// Qué hacer al entrar en una sala. Los avisos van activados por defecto, pero
// el permiso solo lo puede dar la persona: sin él, se le pregunta.
export function pushDefault(
  room: string,
  { support, permission }: { support: PushSupport; permission: NotificationPermission },
  now = Date.now(),
): 'enable' | 'ask' | 'none' {
  if (support !== 'ok' || permission === 'denied' || offRooms().includes(room)) return 'none'
  if (permission === 'granted') return 'enable'
  return now - Number(localStorage.getItem(DISMISSED) ?? 0) < REMIND_AGAIN_MS ? 'none' : 'ask'
}
