import { describe, expect, it } from 'vitest'
import { buildInviteLink, parseInviteHash } from './inviteLink'

const hashOf = (link: string) => new URL(link).hash

describe('buildInviteLink', () => {
  it('lleva el nombre en el fragmento, no en la query', () => {
    const url = new URL(buildInviteLink('https://hive.test', 'familia'))
    expect(url.hash).toBe('#room=familia')
    expect(url.search).toBe('')
  })

  it('conserva nombres con espacios, tildes y caracteres reservados', () => {
    for (const name of ['Piso de Ana', 'café & té', 'a+b=c', '100% #1']) {
      expect(parseInviteHash(hashOf(buildInviteLink('https://hive.test', name)))).toBe(name)
    }
  })
})

describe('parseInviteHash', () => {
  it('ignora hashes que no son una invitación', () => {
    expect(parseInviteHash('')).toBeNull()
    expect(parseInviteHash('#otra=cosa')).toBeNull()
    expect(parseInviteHash('#room=')).toBeNull()
    expect(parseInviteHash('#room=%20%20')).toBeNull()
  })

  it('rechaza nombres más largos de lo que admite el servidor', () => {
    expect(parseInviteHash(`#room=${'a'.repeat(61)}`)).toBeNull()
  })
})
