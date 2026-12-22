import { randomUUID } from 'node:crypto'
import { db } from './connection.js'

export function savePushSubscription(room, subscription) {
  const { endpoint, keys } = subscription
  db.prepare(`
    INSERT INTO push_subscription (id, room, endpoint, p256dh, auth, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(room, endpoint) DO UPDATE SET
      p256dh = excluded.p256dh, auth = excluded.auth
  `).run(randomUUID(), room, endpoint, keys.p256dh, keys.auth, new Date().toISOString())
}

export function isSubscribedToRoom(room, endpoint) {
  return !!db.prepare('SELECT 1 FROM push_subscription WHERE room = ? AND endpoint = ?').get(room, endpoint)
}

// Sin `room` se borra de todas: suscripción caducada, o un cliente anterior a
// los avisos por sala.
export function deletePushSubscription(endpoint, room) {
  if (room) db.prepare('DELETE FROM push_subscription WHERE room = ? AND endpoint = ?').run(room, endpoint)
  else db.prepare('DELETE FROM push_subscription WHERE endpoint = ?').run(endpoint)
}

export function getRoomSubscription(room, endpoint) {
  return db.prepare('SELECT endpoint, p256dh, auth FROM push_subscription WHERE room = ? AND endpoint = ?').get(room, endpoint)
}

export function getRoomSubscriptions(room) {
  return db.prepare('SELECT endpoint, p256dh, auth FROM push_subscription WHERE room = ?').all(room)
}
