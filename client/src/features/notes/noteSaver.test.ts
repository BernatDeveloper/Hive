import { describe, expect, it } from 'vitest'
import { createNoteSaver, type SaveResult } from './noteSaver'
import type { Note } from '../../types'

const note = (updated_at: string, body: string, title = 't') => ({ id: '1', title, body, updated_at }) as Note

function setup() {
  const sent: { body: string; base: string; reply: (r: SaveResult) => void }[] = []
  const saver = createNoteSaver((_id, _title, body, base) =>
    new Promise<SaveResult>(reply => { sent.push({ body, base, reply }) }))
  return { saver, sent }
}
const tick = () => new Promise(r => setTimeout(r, 0))

describe('noteSaver', () => {
  it('keeps one save in flight and chains the next one on the new version', async () => {
    const { saver, sent } = setup()
    const first = saver.save('1', 't', 'hola', 'v0')
    saver.save('1', 't', 'hola mundo', 'v0')
    expect(sent).toHaveLength(1)

    sent[0].reply({ status: 'ok', note: note('v1', 'hola') })
    await tick()
    expect(sent[1]).toMatchObject({ body: 'hola mundo', base: 'v1' })
    sent[1].reply({ status: 'ok', note: note('v2', 'hola mundo') })

    expect((await first).status).toBe('ok')
    expect(saver.draft('1')).toBeUndefined()
  })

  it('keeps the text of a conflicting save', async () => {
    const { saver, sent } = setup()
    const result = saver.save('1', 't', 'mío', 'v0')
    sent[0].reply({ status: 'conflict', note: note('v9', 'de otra persona') })
    expect((await result).status).toBe('conflict')
    expect(saver.draft('1')).toMatchObject({ body: 'mío', base: 'v0' })
  })

  it('recognises its own queued write and saves on top of it', async () => {
    const { saver, sent } = setup()
    const queued = saver.save('1', 't', 'sin conexión', 'v0')
    sent[0].reply({ status: 'timeout' })
    await queued
    expect(saver.draft('1')).toBeDefined()

    saver.observe(note('v1', 'sin conexión')) // el envío de la cola ha llegado
    expect(saver.draft('1')).toBeUndefined()
    saver.save('1', 't', 'sin conexión, y más', 'v0')
    expect(sent[1].base).toBe('v1')
  })

  it('does not treat a change from someone else as its own', async () => {
    const { saver, sent } = setup()
    const queued = saver.save('1', 't', 'mío', 'v0')
    sent[0].reply({ status: 'timeout' })
    await queued
    saver.observe(note('v5', 'ajeno'))
    expect(saver.resolve('1', 'v0')).toBe('v0')
    expect(saver.draft('1')).toMatchObject({ body: 'mío' })
  })
})
