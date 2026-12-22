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
// «Ahora no» vale para todo el dispositivo: no se insiste sala por sala.
const DISMISSED = 'pushPromptDismissed'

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

export function dismissPushPrompt() {
  store(DISMISSED, '1')
}

// Qué hacer al entrar en una sala. Los avisos van activados por defecto, pero
// el permiso solo lo puede dar la persona: sin él, se le pregunta.
export function pushDefault(
  room: string,
  { support, permission }: { support: PushSupport; permission: NotificationPermission },
): 'enable' | 'ask' | 'none' {
  if (support !== 'ok' || permission === 'denied' || offRooms().includes(room)) return 'none'
  if (permission === 'granted') return 'enable'
  return localStorage.getItem(DISMISSED) ? 'none' : 'ask'
}
