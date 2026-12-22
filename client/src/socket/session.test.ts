import { describe, it, expect } from 'vitest'
import { parseRememberedRoom, toRemembered, wasReplaced } from './session'

describe('parseRememberedRoom', () => {
  it('lee una sesión con token', () => {
    expect(parseRememberedRoom('{"name":"casa","token":"abc"}')).toEqual({ name: 'casa', token: 'abc' })
  })
  it('lee el formato antiguo con contraseña (para migrarlo)', () => {
    expect(parseRememberedRoom('{"name":"casa","password":"secreta1"}')).toEqual({ name: 'casa', password: 'secreta1' })
  })
  it('si hay token, ignora una contraseña sobrante', () => {
    expect(parseRememberedRoom('{"name":"casa","token":"abc","password":"x"}')).toEqual({ name: 'casa', token: 'abc' })
  })
  it('descarta lo que no sirve', () => {
    for (const raw of [null, '', 'no-json', 'null', '{"name":"casa"}', '{"token":"abc"}', '{"name":1,"token":"a"}']) {
      expect(parseRememberedRoom(raw)).toBeNull()
    }
  })
})

describe('toRemembered', () => {
  it('cambia la contraseña por el token que devuelve el servidor', () => {
    expect(toRemembered({ name: 'casa', password: 'secreta1' }, 'abc')).toEqual({ name: 'casa', token: 'abc' })
  })
  it('contra un servidor antiguo (sin token) conserva la contraseña', () => {
    expect(toRemembered({ name: 'casa', password: 'secreta1' }, undefined)).toEqual({ name: 'casa', password: 'secreta1' })
  })
  it('al entrar con token el servidor no manda otro: se conserva', () => {
    expect(toRemembered({ name: 'casa', token: 'abc' }, undefined)).toEqual({ name: 'casa', token: 'abc' })
  })
})

describe('wasReplaced', () => {
  const current = { name: 'sala', token: 'a' }
  it('otra pestaña guardó un token nuevo de la misma sala', () => {
    expect(wasReplaced(current, { name: 'sala', token: 'b' })).toBe(true)
  })
  it('el guardado es el mismo, de otra sala o no existe', () => {
    expect(wasReplaced(current, { name: 'sala', token: 'a' })).toBe(false)
    expect(wasReplaced(current, { name: 'otra', token: 'b' })).toBe(false)
    expect(wasReplaced(current, null)).toBe(false)
    expect(wasReplaced(null, { name: 'sala', token: 'b' })).toBe(false)
  })
})
