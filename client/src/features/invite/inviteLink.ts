// Enlace de invitación a una sala: `<origen>/#room=<nombre>`. Solo lleva el
// nombre, nunca la contraseña. Va en el fragmento (#) a propósito: el navegador
// no lo envía al servidor, así que el nombre de la sala no acaba en sus logs.
// Puro — sin DOM ni red.

// Mismo tope que MAX.roomName en el servidor (sockets/validate.js).
const MAX_ROOM_NAME = 60

export function buildInviteLink(origin: string, room: string): string {
  return `${origin}/#room=${encodeURIComponent(room)}`
}

// `hash` = location.hash. null si no es una invitación aprovechable.
export function parseInviteHash(hash: string): string | null {
  const name = (new URLSearchParams(hash.replace(/^#/, '')).get('room') ?? '').trim()
  return name && name.length <= MAX_ROOM_NAME ? name : null
}
