// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Notes from './Notes'
import { createNoteSaver, type SaveResult } from './noteSaver'
import type { Note } from '../../types'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const base: Note = { id: '1', room: 'r', title: 't', body: '', pinned: false, position: 1, created_at: 'v0', updated_at: 'v0', last_editor_name: null, last_editor_color: null }

beforeEach(() => {
  vi.useFakeTimers()
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

function mount(send: (...args: string[]) => Promise<SaveResult>) {
  const saver = createNoteSaver(send)
  const div = document.body.appendChild(document.createElement('div'))
  const root = createRoot(div)
  const render = (notes: Note[]) => act(() => root.render(
    <Notes notes={notes} saver={saver} onCreateNote={() => {}} onDeleteNote={() => {}} onReorderNotes={() => {}} onTogglePin={() => {}} />))
  render([base])
  const open = () => act(() => div.querySelector<HTMLButtonElement>('.notes-sidebar-item-btn')!.click())
  open()
  const area = () => div.querySelector('textarea')!
  const type = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), value)
    area().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const button = (text: string) => [...div.querySelectorAll('button')].find(b => b.textContent === text)!
  return { div, root, render, open, area, type, button }
}

describe('Notes autosave', () => {
  it('saves what is pending when the module is closed', () => {
    const send = vi.fn(async (): Promise<SaveResult> => ({ status: 'timeout' }))
    const m = mount(send)
    m.type('texto importante')
    act(() => m.root.unmount())
    expect(send).toHaveBeenCalledWith('1', 't', 'texto importante', 'v0')
  })

  it('saves what is pending when the app goes to the background', () => {
    const send = vi.fn(async (): Promise<SaveResult> => ({ status: 'timeout' }))
    const m = mount(send)
    m.type('a medias')
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('lets you keep your own text after a conflict', async () => {
    const theirs = { ...base, body: 'de otra persona', updated_at: 'v5' }
    const send = vi.fn(async (): Promise<SaveResult> => ({ status: 'conflict', note: theirs }))
    const m = mount(send)
    m.type('mi texto')
    await act(async () => { await vi.advanceTimersByTimeAsync(700) })
    await act(async () => { m.button('Guardar lo mío').click() })
    expect(send).toHaveBeenLastCalledWith('1', 't', 'mi texto', 'v5')
    expect(m.area().value).toBe('mi texto')
  })
})

describe('Notes format toolbar', () => {
  it('formats a plain note and stays in the editor', () => {
    const send = vi.fn(async (): Promise<SaveResult> => ({ status: 'timeout' }))
    const m = mount(send)
    m.type('pan')
    act(() => { m.div.querySelector<HTMLButtonElement>('[aria-label="Casilla"]')!.click() })
    expect(m.area().value).toBe('- [ ] pan')
    expect(document.activeElement).toBe(m.area())
    expect(m.area().selectionStart).toBe(9)
    act(() => m.root.unmount())
    expect(send).toHaveBeenLastCalledWith('1', 't', '- [ ] pan', 'v0')
  })
})

describe('Notes list continuation', () => {
  it('adds the checkbox after a line break typed on the keyboard', () => {
    const send = vi.fn(async (): Promise<SaveResult> => ({ status: 'timeout' }))
    const m = mount(send)
    act(() => m.area().focus())
    m.type('- [ ] pan')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(m.area(), '- [ ] pan\n')
      m.area().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertLineBreak' }))
    })
    expect(m.area().value).toBe('- [ ] pan\n- [ ] ')
    expect(m.area().selectionStart).toBe(16)
  })
})
