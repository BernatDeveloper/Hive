// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Menus from './Menus'
import type { Menu, MenuMeal } from '../../types'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const normal: Menu = { id: 'a', room: 'r', name: 'Normal', slots: ['lunch', 'dinner'], days: [0, 1, 2], created_at: '1', updated_at: '1' }
const summer: Menu = { ...normal, id: 'b', name: 'Verano', days: [4], created_at: '2' }
const lentils: MenuMeal = { menu_id: 'a', weekday: 1, slot: 'lunch', text: 'Lentejas', updated_at: '', last_editor_name: null, last_editor_color: null }
const lists = [
  { id: 'l1', room: 'r', title: 'Tareas', position: 0, created_at: '', last_editor_name: null, last_editor_color: null, edited_at: null },
  { id: 'l2', room: 'r', title: 'La compra', position: 0, created_at: '', last_editor_name: null, last_editor_color: null, edited_at: null },
]

// Martes.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 29, 12)) })
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = '' })

function mount({ menus = [normal, summer], meals = [lentils], activeId = 'a' as string | null } = {}) {
  const spies = {
    onSetMeal: vi.fn(), onUpdate: vi.fn(), onDelete: vi.fn(), onActivate: vi.fn(),
    onCreate: vi.fn().mockResolvedValue(normal), onDuplicate: vi.fn().mockResolvedValue(summer), onAddItem: vi.fn().mockResolvedValue(true),
  }
  const div = document.body.appendChild(document.createElement('div'))
  const root = createRoot(div)
  const render = (list: Menu[]) => act(() => root.render(
    <Menus menus={list} meals={meals} activeId={activeId} error={null} onClearError={() => {}} online lists={lists} {...spies} />))
  render(menus)
  const button = (name: string) => [...div.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === name || b.textContent === name)!
  const click = (name: string) => act(() => button(name).click())
  const clickCard = (name: string) => act(() => [...div.querySelectorAll<HTMLButtonElement>('.menu-card')].find(b => b.textContent!.startsWith(name))!.click())
  const write = (selector: string, value: string) => act(() => {
    const field = div.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return { div, render, button, click, clickCard, write, ...spies }
}

describe('Menus', () => {
  it('shows what the active menu has for today, and can hide it', () => {
    const m = mount()
    expect(m.div.querySelector('.menu-today')!.textContent).toContain('Lentejas')
    act(() => m.div.querySelector<HTMLButtonElement>('.menu-today-head')!.click())
    expect(m.div.querySelector('.menu-today')!.textContent).not.toContain('Lentejas')
  })

  it('says so when today is disabled or nothing is active', () => {
    expect(mount({ activeId: 'b' }).div.textContent).toContain('Hoy no hay menú')
    document.body.innerHTML = ''
    expect(mount({ activeId: null }).div.textContent).toContain('Ningún menú activo')
  })

  it('opens on today and saves what was being typed when changing day', () => {
    const m = mount()
    m.clickCard('Normal')
    expect(m.div.querySelector('.menu-day-title')!.textContent).toBe('Martes')
    act(() => m.div.querySelectorAll<HTMLButtonElement>('button.menu-cell')[1].click())
    m.write('.menu-cell-input', 'Tortilla')
    m.click('Lunes')
    expect(m.onSetMeal).toHaveBeenCalledWith('a', 1, 'dinner', 'Tortilla')
  })

  it('activates another menu', () => {
    const m = mount()
    m.clickCard('Verano')
    m.click('Usar este menú')
    expect(m.onActivate).toHaveBeenCalledWith('b')
  })

  it('edits, duplicates and deletes from the actions menu', () => {
    const m = mount()
    const action = (name: string) => act(() => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(b => b.textContent!.trim() === name)!.click())
    m.clickCard('Verano')
    m.click('Acciones del menú')
    action('Duplicar')
    expect(m.onDuplicate).toHaveBeenCalledWith('b')
    m.click('Acciones del menú')
    action('Eliminar')
    expect(m.onDelete).toHaveBeenCalledWith('b')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('goes back to the list if the open menu disappears', () => {
    const m = mount()
    m.clickCard('Verano')
    m.render([normal])
    expect(m.div.querySelector('.menu-list')).not.toBeNull()
  })

  it('creates a menu with the chosen days and meals', async () => {
    const m = mount({ menus: [], meals: [], activeId: null })
    m.click('+ Nuevo menú')
    m.write('.menu-field input', '  Ligero ')
    m.click('Sábado')
    m.click('Domingo')
    m.click('Cena✓')
    await act(async () => m.button('Crear menú').click())
    expect(m.onCreate).toHaveBeenCalledWith({ name: 'Ligero', days: [0, 1, 2, 3, 4], slots: ['lunch'] })
  })

  it('sends one item per non-empty line, in order, to the shopping list', async () => {
    const m = mount()
    m.clickCard('Normal')
    m.click('Lista de la compra')
    expect(m.div.querySelector('.menu-shopping-dishes')!.textContent).toContain('Lentejas')
    m.write('#menu-ingredients', 'Lentejas\n\n  Chorizo  \n')
    await act(async () => m.button('Añadir').click())
    expect(m.onAddItem.mock.calls).toEqual([['l2', 'Lentejas'], ['l2', 'Chorizo']])
    expect(m.div.textContent).toContain('2 ingredientes añadidos a «La compra»')
  })

  it('keeps the lines that could not be added', async () => {
    const m = mount()
    m.onAddItem.mockImplementation(async (_list: string, text: string) => text !== 'Chorizo')
    m.clickCard('Normal')
    m.click('Lista de la compra')
    m.write('#menu-ingredients', 'Lentejas\nChorizo')
    await act(async () => m.button('Añadir').click())
    expect(m.div.querySelector<HTMLTextAreaElement>('#menu-ingredients')!.value).toBe('Chorizo')
    expect(m.div.textContent).toContain('No se han podido añadir 1 de 2')
  })
})
