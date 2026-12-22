// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { pushSupport, setPushOff, dismissPushPrompt, pushDefault, roomsToRegister } from './pushState'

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

describe('avisos por defecto', () => {
  beforeEach(() => localStorage.clear())
  const base = { support: 'ok' as const, permission: 'default' as const }

  it('sin permiso todavía, pregunta', () => {
    expect(pushDefault('a', base)).toBe('ask')
  })
  it('con el permiso ya dado, activa sin preguntar', () => {
    expect(pushDefault('a', { ...base, permission: 'granted' })).toBe('enable')
  })
  it('respeta la sala en la que se apagaron, hasta que se vuelvan a activar', () => {
    const granted = { ...base, permission: 'granted' as const }
    setPushOff('a', true)
    expect([pushDefault('a', granted), pushDefault('b', granted)]).toEqual(['none', 'enable'])
    setPushOff('a', false)
    expect(pushDefault('a', granted)).toBe('enable')
  })
  it('aguanta un dato corrupto', () => {
    localStorage.setItem('pushOffRooms', '{mal')
    expect(pushDefault('a', { ...base, permission: 'granted' })).toBe('enable')
  })
  it('tras «Ahora no» calla una semana en todas las salas y luego vuelve a preguntar', () => {
    const day = 24 * 60 * 60 * 1000, now = 1_000 * day
    dismissPushPrompt(now)
    expect(pushDefault('b', base, now + 7 * day - 1)).toBe('none')
    expect(pushDefault('b', base, now + 7 * day)).toBe('ask')
  })
  it('bloqueados o sin soporte, nada', () => {
    expect(pushDefault('a', { ...base, permission: 'denied' })).toBe('none')
    expect(pushDefault('a', { support: 'ios-needs-install', permission: 'default' })).toBe('none')
  })
})

describe('avisos en las salas guardadas', () => {
  beforeEach(() => localStorage.clear())
  it('registra las que tienen sesión y no se han apagado', () => {
    setPushOff('apagada', true)
    expect(roomsToRegister([
      { name: 'casa', token: 't1' },
      { name: 'apagada', token: 't2' },
      { name: 'antigua', password: 'x' },
    ])).toEqual([{ name: 'casa', token: 't1' }])
  })
})
