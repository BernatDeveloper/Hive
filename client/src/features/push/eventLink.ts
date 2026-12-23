// Enlace de un recordatorio: `/#room=<nombre>&event=<id>` (lo genera el
// servidor, ver services/reminders.js). Puro — sin DOM ni red.
import { parseInviteHash } from '../invite/inviteLink'

export interface EventLink {
  room: string
  eventId: string
}

export function parseEventLink(url: string): EventLink | null {
  const start = url.indexOf('#')
  if (start === -1) return null
  const hash = url.slice(start)
  const room = parseInviteHash(hash)
  const eventId = new URLSearchParams(hash.slice(1)).get('event')
  return room && eventId ? { room, eventId } : null
}
