// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WeeklyMenu from './WeeklyMenu'
import type { Meal } from '../../types'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const lentils: Meal = { room: 'r', date: '2026-12-29', slot: 'lunch', text: 'Lentejas', updated_at: '', last_editor_name: null, last_editor_color: null }

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 29, 12)) })
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

const lists = [
  { id: 'l1', room: 'r', title: 'Tareas', position: 0, created_at: '', last_editor_name: null, last_editor_color: null, edited_at: null },
  { id: 'l2', room: 'r', title: 'La compra', position: 0, created_at: '', last_editor_name: null, last_editor_color: null, edited_at: null },
]

function mount(meals: Meal[] = [], online = true) {
  const onSetMeal = vi.fn()
  const onCopyWeek = vi.fn().mockResolvedValue({ ok: true, copied: 2, undoToken: 't' })
  const onCopied = vi.fn()
  const onAddItem = vi.fn().mockResolvedValue(true)
  const div = document.body.appendChild(document.createElement('div'))
  const root = createRoot(div)
  const render = (list: Meal[]) => act(() => root.render(
    <WeeklyMenu meals={list} slots={['lunch', 'dinner']} error={null} onClearError={() => {}} onSetMeal={onSetMeal} onSetSlots={() => {}}
      online={online} onCopyWeek={onCopyWeek} onCopied={onCopied}
      lists={lists} onAddItem={onAddItem} />))
  render(meals)
  // Celdas en orden: lunes comida, lunes cena, martes comida…
  const tuesdayLunch = () => act(() => div.querySelectorAll<HTMLButtonElement>('button.menu-cell')[2].click())
  const input = () => div.querySelector<HTMLInputElement>('.menu-cell-input')!
  const type = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const textarea = () => div.querySelector<HTMLTextAreaElement>('#menu-ingredients')!
  const writeIngredients = (value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea(), value)
    textarea().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const click = (name: string) => act(() => [...div.querySelectorAll('button')].find(b => b.textContent === name || b.getAttribute('aria-label') === name)!.click())
  return { div, root, render, onSetMeal, onCopyWeek, onCopied, onAddItem, writeIngredients, tuesdayLunch, input, type, click }
}

describe('WeeklyMenu', () => {
  it('sends one item per non-empty line, in order, to the shopping list', async () => {
    const m = mount([lentils])
    m.click('Lista de la compra')
    expect(m.div.textContent).toContain('Lentejas')
    m.writeIngredients('Lentejas\n\n  Chorizo  \n')
    await act(async () => m.click('Añadir'))
    expect(m.onAddItem.mock.calls).toEqual([['l2', 'Lentejas'], ['l2', 'Chorizo']])
    expect(m.div.querySelector('[role="dialog"]')).toBeNull()
    expect(m.div.textContent).toContain('2 ingredientes añadidos a «La compra»')
  })

  it('keeps the lines that could not be added', async () => {
    const m = mount()
    m.onAddItem.mockImplementation((_list: string, text: string) => Promise.resolve(text !== 'Sal'))
    m.click('Lista de la compra')
    m.writeIngredients('Arroz\nSal')
    await act(async () => m.click('Añadir'))
    expect(m.div.querySelector<HTMLTextAreaElement>('#menu-ingredients')!.value).toBe('Sal')
    expect(m.div.textContent).toContain('No se han podido añadir 1 de 2')
  })

  it('copies the previous week into the shown one and offers undo', async () => {
    const m = mount()
    m.click('Semana siguiente')
    await act(async () => m.click('Copiar semana anterior'))
    expect(m.onCopyWeek.mock.calls).toEqual([['2026-12-28', '2027-01-04']])
    expect(m.onCopied.mock.calls).toEqual([[2, 't']])
  })

  it('says why nothing was copied', async () => {
    const m = mount()
    m.onCopyWeek.mockResolvedValue({ ok: true, copied: 0, sourceEmpty: true })
    await act(async () => m.click('Copiar semana anterior'))
    expect(m.div.textContent).toContain('La semana anterior está vacía')
    m.click('Semana siguiente')
    expect(m.div.textContent).not.toContain('La semana anterior está vacía')
  })

  it('cannot copy without connection', () => {
    const m = mount([], false)
    const button = [...m.div.querySelectorAll('button')].find(b => b.textContent === 'Copiar semana anterior')!
    expect(button.disabled).toBe(true)
  })

  it('saves what was typed when the week changes, once', () => {
    const m = mount()
    m.tuesdayLunch()
    m.type('Arroz')
    m.click('Semana siguiente')
    expect(m.onSetMeal.mock.calls).toEqual([['2026-12-29', 'lunch', 'Arroz']])
  })

  it('saves what was typed when the module is closed or the app is hidden, once', () => {
    const m = mount()
    m.tuesdayLunch()
    m.type('Arroz')
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    act(() => m.root.unmount())
    expect(m.onSetMeal).toHaveBeenCalledTimes(1)
  })

  it('does not overwrite someone else when nothing was changed', () => {
    const m = mount([lentils])
    m.tuesdayLunch()
    m.render([{ ...lentils, text: 'de otra persona' }])
    act(() => m.input().blur())
    expect(m.onSetMeal).not.toHaveBeenCalled()
  })

  it('discards with Escape', () => {
    const m = mount([lentils])
    m.tuesdayLunch()
    m.type('otra cosa')
    act(() => { m.input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    act(() => m.root.unmount())
    expect(m.onSetMeal).not.toHaveBeenCalled()
  })

  it('offers dishes already used and saves the chosen one', () => {
    const m = mount([{ ...lentils, date: '2026-12-01' }])
    m.tuesdayLunch()
    m.click('Lentejas')
    expect(m.onSetMeal.mock.calls).toEqual([['2026-12-29', 'lunch', 'Lentejas']])
  })
})
