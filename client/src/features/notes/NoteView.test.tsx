// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NoteView from './NoteView'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => { document.body.innerHTML = '' })

function mount(body: string) {
  const div = document.body.appendChild(document.createElement('div'))
  const onToggle = vi.fn()
  const onEdit = vi.fn()
  act(() => createRoot(div).render(<NoteView body={body} onToggle={onToggle} onEdit={onEdit} />))
  const click = (selector: string) => act(() => div.querySelector<HTMLElement>(selector)!.click())
  return { div, onToggle, onEdit, click }
}

const enter = (el: Element) => act(() => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
})

describe('NoteView', () => {
  it('shows the formatting', () => {
    const { div } = mount('## Compra\n**pan**\n- leche\n`x`')
    expect(div.querySelector('h3')?.textContent).toBe('Compra')
    expect(div.querySelector('strong')?.textContent).toBe('pan')
    expect(div.querySelector('.notes-md-item')?.textContent).toBe('•leche')
    expect(div.querySelector('code')?.textContent).toBe('x')
  })

  it('never injects HTML', () => {
    const { div } = mount('<img src=x onerror=alert(1)> **<b>**')
    expect(div.querySelector('img')).toBeNull()
    expect(div.querySelector('b')).toBeNull()
  })

  it('toggles the line of the checkbox without editing', () => {
    const { onToggle, onEdit, click } = mount('# t\n- [ ] a')
    click('.notes-checklist-box')
    expect(onToggle).toHaveBeenCalledWith(1)
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('opens links in a new tab without editing', () => {
    const { div, onEdit, click } = mount('https://a.es')
    const link = div.querySelector('a')!
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    link.addEventListener('click', e => e.preventDefault())
    click('a')
    enter(link)
    expect(onEdit).not.toHaveBeenCalled()
  })

  it('edits on click or Enter', () => {
    const { div, onEdit, click } = mount('# t')
    click('h2')
    enter(div.querySelector('.notes-body-view')!)
    expect(onEdit).toHaveBeenCalledTimes(2)
  })
})
