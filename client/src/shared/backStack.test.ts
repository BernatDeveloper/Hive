import { describe, it, expect } from 'vitest'
import { createBackStack, BACK_LEVEL } from './backStack'

// Historial simulado: `go` y el botón atrás avisan de forma asíncrona, como el
// navegador, y `flush` ejecuta lo pendiente.
function setup(initialDepth = 0) {
  const entries = Array.from({ length: initialDepth + 1 }, (_, i) => i)
  let index = initialDepth
  const queue: (() => void)[] = []
  const stack = createBackStack({
    depth: () => entries[index],
    push: (depth) => { entries.splice(index + 1); entries.push(depth); index++ },
    go: (delta) => { queue.push(() => { index += delta; stack.handlePop(entries[index]) }) },
  }, (task) => queue.push(task))
  const flush = () => { while (queue.length) queue.shift()!() }
  const press = (delta: number) => {
    if (index + delta < 0 || index + delta >= entries.length) return
    index += delta
    stack.handlePop(entries[index])
    flush()
  }
  return { stack, flush, back: () => press(-1), forward: () => press(1), position: () => index }
}

// Capa que se quita sola al recibir "atrás", como un panel que se cierra.
function layer(env: ReturnType<typeof setup>, level: number, log: string[], name: string) {
  const remove = env.stack.add(level, () => { log.push(name); remove() })
  env.flush()
  return remove
}

describe('backStack', () => {
  it('cada atrás cierra una capa, la de arriba primero', () => {
    const env = setup()
    const log: string[] = []
    layer(env, BACK_LEVEL.module, log, 'module')
    layer(env, BACK_LEVEL.dialog, log, 'dialog')
    env.back()
    env.back()
    expect(log).toEqual(['dialog', 'module'])
    expect(env.position()).toBe(0)
  })

  it('manda el nivel aunque la capa de abajo se registre después', () => {
    const env = setup()
    const log: string[] = []
    env.stack.add(BACK_LEVEL.dialog, () => { log.push('dialog') })
    env.stack.add(BACK_LEVEL.module, () => { log.push('module') })
    env.flush()
    env.back()
    expect(log).toEqual(['dialog'])
  })

  it('cerrar con un botón gasta la entrada del historial', () => {
    const env = setup()
    const log: string[] = []
    const remove = layer(env, BACK_LEVEL.module, log, 'module')
    remove()
    env.flush()
    expect(env.position()).toBe(0)
    expect(log).toEqual([])
  })

  it('cambiar una capa por otra en el mismo paso no mueve el historial', () => {
    const env = setup()
    const log: string[] = []
    const search = layer(env, BACK_LEVEL.dialog, log, 'search')
    search()
    env.stack.add(BACK_LEVEL.module, () => { log.push('module') })
    env.flush()
    expect(env.position()).toBe(1)
    env.back()
    expect(log).toEqual(['module'])
  })

  it('una capa que se niega a cerrar conserva su entrada', () => {
    const env = setup()
    let asked = 0
    env.stack.add(BACK_LEVEL.dialog, () => { asked++; return false })
    env.flush()
    env.back()
    env.back()
    expect(asked).toBe(2)
    expect(env.position()).toBe(1)
  })

  it('adelante no reabre nada', () => {
    const env = setup()
    const log: string[] = []
    layer(env, BACK_LEVEL.module, log, 'module')
    env.back()
    env.forward()
    expect(env.position()).toBe(0)
    expect(log).toEqual(['module'])
  })

  it('tras recargar en una entrada profunda, vuelve a cuadrar', () => {
    const env = setup(2)
    const log: string[] = []
    layer(env, BACK_LEVEL.module, log, 'module')
    expect(env.position()).toBe(1)
    env.back()
    expect(log).toEqual(['module'])
  })
})

describe('isTop', () => {
  it('solo es cierto para la capa de encima', () => {
    const stack = createBackStack({ depth: () => 0, push: () => {}, go: () => {} }, () => {})
    const dialog = () => {}
    const popover = () => {}
    stack.add(BACK_LEVEL.dialog, dialog)
    expect(stack.isTop(dialog)).toBe(true)
    const close = stack.add(BACK_LEVEL.popover, popover)
    expect(stack.isTop(dialog)).toBe(false)
    close()
    expect(stack.isTop(dialog)).toBe(true)
  })
})
