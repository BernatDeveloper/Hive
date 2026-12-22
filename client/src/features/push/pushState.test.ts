// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { pushSupport, wantsPush, setPushWanted } from './pushState'

const env = { hasApis: true, ios: false, standalone: false }

describe('pushSupport', () => {
  it('con las APIs, se puede', () => {
    expect(pushSupport(env)).toBe('ok')
    expect(pushSupport({ ...env, ios: true, standalone: true })).toBe('ok')
  })
  it('en iPhone o iPad desde el navegador hay que instalar la app', () => {
    expect(pushSupport({ ...env, hasApis: false, ios: true })).toBe('ios-needs-install')
  })
  it('sin APIs en cualquier otro caso, no se puede', () => {
    expect(pushSupport({ ...env, hasApis: false })).toBe('unsupported')
    expect(pushSupport({ hasApis: false, ios: true, standalone: true })).toBe('unsupported')
  })
})

describe('salas con avisos pedidos', () => {
  beforeEach(() => localStorage.clear())
  it('recuerda y olvida por sala', () => {
    setPushWanted('a', true)
    setPushWanted('b', true)
    setPushWanted('a', true)
    expect([wantsPush('a'), wantsPush('b'), wantsPush('c')]).toEqual([true, true, false])
    setPushWanted('a', false)
    expect([wantsPush('a'), wantsPush('b')]).toEqual([false, true])
  })
  it('aguanta un dato corrupto', () => {
    localStorage.setItem('pushRooms', '{mal')
    expect(wantsPush('a')).toBe(false)
  })
})
