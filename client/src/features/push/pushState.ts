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

// Salas en las que la persona ha pedido avisos en este dispositivo. Sirve para
// volver a registrarlo si el navegador renueva la suscripción o el servidor la
// borra por caducada.
const KEY = 'pushRooms'

function load(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function wantsPush(room: string): boolean {
  return load().includes(room)
}

export function setPushWanted(room: string, wanted: boolean) {
  const rooms = load().filter(r => r !== room)
  if (wanted) rooms.push(room)
  try {
    localStorage.setItem(KEY, JSON.stringify(rooms))
  } catch { /* localStorage no disponible */ }
}
