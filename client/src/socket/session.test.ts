import { describe, it, expect } from 'vitest'
import { parseRememberedRoom, toRemembered, wasReplaced, parseSavedRooms, upsertRoom, removeRoom } from './session'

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

describe('salas guardadas', () => {
  const casa = { name: 'casa', token: 'a' }
  const piso = { name: 'piso', token: 'b' }
  const two = { rooms: [casa, piso], last: 'piso' }

  it('lee la lista guardada', () => {
    expect(parseSavedRooms(JSON.stringify(two), null)).toEqual(two)
  })
  it('migra la sala única de la versión anterior', () => {
    expect(parseSavedRooms(null, JSON.stringify(casa))).toEqual({ rooms: [casa], last: 'casa' })
  })
  it('con lista guardada no resucita el dato antiguo', () => {
    expect(parseSavedRooms('{"rooms":[],"last":null}', JSON.stringify(casa))).toEqual({ rooms: [], last: null })
  })
  it('descarta entradas que no sirven', () => {
    expect(parseSavedRooms('{"rooms":[{"name":"x"},null,{"name":"casa","token":"a"}],"last":"x"}', null))
      .toEqual({ rooms: [casa], last: null })
    expect(parseSavedRooms('no-json', null)).toEqual({ rooms: [], last: null })
  })
  it('guardar añade al final o actualiza en su sitio, y marca la última', () => {
    expect(upsertRoom({ rooms: [casa], last: 'casa' }, piso)).toEqual(two)
    expect(upsertRoom(two, { name: 'casa', token: 'z' }))
      .toEqual({ rooms: [{ name: 'casa', token: 'z' }, piso], last: 'casa' })
  })
  it('quitar olvida también que era la última', () => {
    expect(removeRoom(two, 'piso')).toEqual({ rooms: [casa], last: null })
    expect(removeRoom(two, 'casa')).toEqual({ rooms: [piso], last: 'piso' })
  })
})
