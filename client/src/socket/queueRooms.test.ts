import { describe, expect, it } from 'vitest'
import { roomOf, splitByRoom, coalesce } from './queueRooms'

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

describe('coalesce', () => {
  const save = (id: string, body: string, updated_at: string) =>
    ({ event: 'update-note', payload: { room: 'a', note: { id, body, updated_at } } })

  it('keeps one queued save per note: latest text on the original version', () => {
    const queue = [save('1', 'uno', 'v0'), save('2', 'otra', 'v0')]
    expect(coalesce(queue, save('1', 'uno dos', 'v3'))).toEqual([save('1', 'uno dos', 'v0'), save('2', 'otra', 'v0')])
  })

  it('appends every other write', () => {
    const toggle = { event: 'toggle-list-item', payload: { room: 'a', id: '1' } }
    expect(coalesce([toggle], toggle)).toEqual([toggle, toggle])
  })
})
