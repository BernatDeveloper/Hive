import { describe, expect, it } from 'vitest'
import { roomOf, splitByRoom } from './queueRooms'

describe('cola por sala', () => {
  const a = { event: 'create-note', payload: { room: 'a' } }
  const b = { event: 'update-room-style', payload: { name: 'b' } }

  it('reconoce la sala en `room` o en `name`', () => {
    expect(roomOf(a.payload)).toBe('a')
    expect(roomOf(b.payload)).toBe('b')
    expect(roomOf(null)).toBeNull()
  })
  it('separa lo de una sala del resto sin cambiar el orden', () => {
    const a2 = { event: 'toggle-note-pin', payload: { room: 'a' } }
    expect(splitByRoom([a, b, a2], 'a')).toEqual({ matching: [a, a2], rest: [b] })
  })
})
