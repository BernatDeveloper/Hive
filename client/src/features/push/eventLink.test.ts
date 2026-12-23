import { describe, expect, it } from 'vitest'
import { parseEventLink } from './eventLink'

describe('parseEventLink', () => {
  it('saca la sala y el evento del enlace de un aviso', () => {
    expect(parseEventLink('/#room=Casa+%26+piso&event=e1')).toEqual({ room: 'Casa & piso', eventId: 'e1' })
  })

  it('ignora una invitación sin evento, un enlace sin sala o sin fragmento', () => {
    expect(parseEventLink('/#room=familia')).toBeNull()
    expect(parseEventLink('/#event=e1')).toBeNull()
    expect(parseEventLink('/')).toBeNull()
    expect(parseEventLink('')).toBeNull()
  })
})
